import { describe, expect, it, vi } from "vitest";
import {
  CozeniError,
  clearCustomerCookie,
  createCustomerClient,
  createManagementClient,
  customerCookie,
  enterRedirectResponse,
  enterRedirectUrl,
  trustedSiteUrl,
} from "../src/index.js";

const apiOrigin = "http://localhost:8787";
const ok = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status });
describe("管理API", () => {
  it("認証・冪等キー・キャッシュを設定し本文なしPUTを送る", async () => {
    const fetch = vi.fn().mockImplementation(async () => ok({ id: "p" }));
    const client = createManagementClient({
      apiOrigin,
      apiKey: "secret",
      fetch,
    });
    await client.products.create(
      {
        name: "本",
        price_jpy: 3000,
        access_url: "https://site.example/members",
      },
      { idempotencyKey: "saved-key" },
    );
    const call = fetch.mock.calls[0];
    if (!call) throw new Error("リクエストが記録されていません。");
    const [url, init] = call;
    expect(url).toBe(`${apiOrigin}/external/v1/products`);
    expect(new Headers(init.headers).get("Authorization")).toBe(
      "Bearer secret",
    );
    expect(new Headers(init.headers).get("Idempotency-Key")).toBe("saved-key");
    expect(init).toMatchObject({
      cache: "no-store",
      // 3xxを追わず、下のテストのとおり明示的なエラーにする。
      redirect: "manual",
      credentials: "omit",
    });
    await client.checkoutLinks.ensure("p");
    expect(fetch.mock.calls[1]?.[1].body).toBeUndefined();
  });
  it("必須冪等キーを送信前に拒否する", async () => {
    const fetch = vi.fn();
    const client = createManagementClient({
      apiOrigin,
      apiKey: "secret",
      fetch,
    });
    await expect(
      client.products.create(
        { name: "本", price_jpy: 3000, access_url: "https://site.example" },
        { idempotencyKey: "" },
      ),
    ).rejects.toThrow(CozeniError);
    expect(fetch).not.toHaveBeenCalled();
  });
  it("エラーに秘密・応答生本文を保持しない", async () => {
    const fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: "rate_limited",
            message: "leaked secret",
            request_id: "req_1",
          },
        }),
        { status: 429, headers: { "Retry-After": "10" } },
      ),
    );
    const client = createManagementClient({
      apiOrigin,
      apiKey: "secret",
      fetch,
    });
    try {
      await client.account.get();
      throw new Error("到達不可");
    } catch (error) {
      expect(error).toMatchObject({
        status: 429,
        code: "rate_limited",
        requestId: "req_1",
        retryAfterSeconds: 10,
      });
      expect(String(error)).not.toContain("secret");
    }
  });
  it.each([301, 302, 303, 307, 308])(
    "APIキー付き要求が%sを受けたら追わずにunexpected_redirectで止める",
    async (status) => {
      const fetch = vi.fn().mockResolvedValue(
        new Response(null, {
          status,
          headers: { Location: "https://attacker.example/steal" },
        }),
      );
      const client = createManagementClient({
        apiOrigin,
        apiKey: "secret",
        fetch,
      });
      await expect(client.account.get()).rejects.toMatchObject({
        code: "unexpected_redirect",
        status,
      });
      expect(fetch).toHaveBeenCalledTimes(1);
    },
  );
  it("ブラウザ互換のopaqueredirect応答もunexpected_redirectにする", async () => {
    const opaque = new Response(null, { status: 200 });
    Object.defineProperty(opaque, "type", { value: "opaqueredirect" });
    Object.defineProperty(opaque, "status", { value: 0 });
    const client = createManagementClient({
      apiOrigin,
      apiKey: "secret",
      fetch: vi.fn().mockResolvedValue(opaque),
    });
    await expect(client.account.get()).rejects.toMatchObject({
      code: "unexpected_redirect",
    });
  });
  it("terms_consent_requiredをinvalid_responseへ潰さず区別する", async () => {
    const fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: "terms_consent_required",
            message: "規約改定後に未同意です。",
            request_id: "req_terms",
          },
        }),
        { status: 403 },
      ),
    );
    const client = createManagementClient({
      apiOrigin,
      apiKey: "secret",
      fetch,
    });
    await expect(client.account.get()).rejects.toMatchObject({
      status: 403,
      code: "terms_consent_required",
      requestId: "req_terms",
    });
  });
});
describe("商品画像（putImage / deleteImage）", () => {
  const client = (fetch: typeof globalThis.fetch) =>
    createManagementClient({ apiOrigin, apiKey: "secret", fetch });
  const png = () =>
    new Blob([new Uint8Array([0x89, 0x50])], { type: "image/png" });

  it("putImageはmultipartのfile欄にBlobを入れ、Content-Typeを付けずにPUTする", async () => {
    const fetch = vi.fn().mockImplementation(async () => ok({ id: "p" }));
    const file = png();
    await client(fetch).products.putImage("p 1", file);
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toBe(`${apiOrigin}/external/v1/products/p%201/image`);
    expect(init.method).toBe("PUT");
    expect(init.body).toBeInstanceOf(FormData);
    expect(init.body.getAll("file")).toHaveLength(1);
    // 渡した画像のバイト列がそのまま送られる。
    expect(new Uint8Array(await init.body.get("file").arrayBuffer())).toEqual(
      new Uint8Array(await file.arrayBuffer()),
    );
    // boundaryはfetchが付けるため、手で設定しない。
    expect(new Headers(init.headers).has("Content-Type")).toBe(false);
    expect(new Headers(init.headers).get("Authorization")).toBe(
      "Bearer secret",
    );
  });
  it("Fileも受け付ける（Blobの派生）", async () => {
    const fetch = vi.fn().mockImplementation(async () => ok({ id: "p" }));
    await client(fetch).products.putImage(
      "p",
      new File([new Uint8Array([1])], "a.png"),
    );
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it("Blob以外のfileはinvalid_inputにして、APIを呼ばない", async () => {
    const fetch = vi.fn();
    for (const file of [
      "image",
      undefined,
      null,
      Buffer.from([1, 2]),
      new Uint8Array([1, 2]),
    ])
      await expect(
        // 型の外から渡される値を想定し、あえてBlob以外を渡す。
        client(fetch).products.putImage("p", file as unknown as Blob),
      ).rejects.toMatchObject({ code: "invalid_input" });
    expect(fetch).not.toHaveBeenCalled();
  });
  it("不正なproductIdはinvalid_inputにして、APIを呼ばない", async () => {
    const fetch = vi.fn();
    for (const id of ["", "..", "a".repeat(201)]) {
      await expect(
        client(fetch).products.putImage(id, png()),
      ).rejects.toMatchObject({
        code: "invalid_input",
      });
      await expect(
        client(fetch).products.deleteImage(id),
      ).rejects.toMatchObject({
        code: "invalid_input",
      });
    }
    expect(fetch).not.toHaveBeenCalled();
  });
  it("deleteImageは本文もContent-Typeも送らずDELETEする", async () => {
    const fetch = vi.fn().mockImplementation(async () => ok({ id: "p" }));
    await client(fetch).products.deleteImage("p");
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toBe(`${apiOrigin}/external/v1/products/p/image`);
    expect(init.method).toBe("DELETE");
    expect(init.body).toBeUndefined();
    expect(new Headers(init.headers).has("Content-Type")).toBe(false);
  });
  it("JSON送信は従来どおりContent-Typeにapplication/jsonを付ける", async () => {
    const fetch = vi.fn().mockImplementation(async () => ok({ id: "p" }));
    await client(fetch).products.update("p", { description: null });
    const [, init] = fetch.mock.calls[0] ?? [];
    expect(new Headers(init.headers).get("Content-Type")).toBe(
      "application/json",
    );
    expect(init.body).toBe(JSON.stringify({ description: null }));
  });
  it("success_urlとstatusをそのまま送り、解除はnullで送る", async () => {
    const fetch = vi.fn().mockImplementation(async () => ok({ id: "p" }));
    const c = client(fetch);
    await c.products.update("p", { success_url: null, status: "archived" });
    await c.products.update("p", {
      success_url: "https://app.example/thanks",
      status: "active",
    });
    await c.products.create(
      {
        name: "n",
        price_jpy: 100,
        access_url: "https://app.example/a",
        success_url: "https://app.example/thanks",
      },
      { idempotencyKey: "key-1" },
    );
    const bodies = fetch.mock.calls.map(([, init]) => JSON.parse(init.body));
    expect(bodies[0]).toEqual({ success_url: null, status: "archived" });
    expect(bodies[1]).toEqual({
      success_url: "https://app.example/thanks",
      status: "active",
    });
    expect(bodies[2].success_url).toBe("https://app.example/thanks");
  });
  it("image_too_largeとunsupported_image_typeをinvalid_responseへ潰さない", async () => {
    for (const [status, code] of [
      [413, "image_too_large"],
      [415, "unsupported_image_type"],
    ] as const) {
      const fetch = vi
        .fn()
        .mockResolvedValue(
          ok({ error: { code, message: "x", request_id: "req_img" } }, status),
        );
      await expect(
        client(fetch).products.putImage("p", png()),
      ).rejects.toMatchObject({
        status,
        code,
        requestId: "req_img",
      });
    }
  });
});

describe("購入者API", () => {
  it("購入者Cookieだけを転送しAPIキーを要求しない", async () => {
    const fetch = vi.fn().mockResolvedValue(ok({ entitled: true }));
    const result = await createCustomerClient({
      apiOrigin,
      fetch,
    }).checkEntitlement({
      productId: "p",
      cookieHeader: "auth=secret; cozeni_customer=jwt.value.test; other=x",
    });
    expect(result).toEqual({ entitled: true });
    expect(new Headers(fetch.mock.calls[0]?.[1].headers).get("Cookie")).toBe(
      "cozeni_customer=jwt.value.test",
    );
    expect(
      new Headers(fetch.mock.calls[0]?.[1].headers).has("Authorization"),
    ).toBe(false);
  });
  it.each([
    [200, { entitled: false, reason: "no_grant" }],
    [200, { entitled: false, reason: "revoked" }],
    [401, { entitled: false, reason: "no_session" }],
    [503, { entitled: false, reason: "unavailable" }],
  ])("拒否契約を維持する %s", async (status, body) => {
    const client = createCustomerClient({
      apiOrigin,
      fetch: vi.fn().mockResolvedValue(ok(body, status as number)),
    });
    expect(
      await client.checkEntitlement({
        productId: "p",
        cookieHeader: "cozeni_customer=a.b.c",
      }),
    ).toEqual(body);
  });
  it.each([
    ok({ entitled: true }, 503),
    ok({ entitled: "true" }),
    new Response("壊れたJSON"),
    ok({ entitled: true }, 302),
  ])("契約外の応答を許可しない", async (response) => {
    expect(
      await createCustomerClient({
        apiOrigin,
        fetch: vi.fn().mockResolvedValue(response),
      }).checkEntitlement({
        productId: "p",
        cookieHeader: "cozeni_customer=a.b.c",
      }),
    ).toEqual({ entitled: false, reason: "unavailable" });
  });
  it("通信障害と期限超過で拒否する", async () => {
    const client = createCustomerClient({
      apiOrigin,
      fetch: vi.fn().mockRejectedValue(new Error("secret")),
    });
    expect(
      await client.checkEntitlement({
        productId: "p",
        cookieHeader: "cozeni_customer=a.b.c",
      }),
    ).toEqual({ entitled: false, reason: "unavailable" });
  });
  it("Cookie無しでも権利確認APIを呼ぶ（未認証がこのAPIの主要な入口のため）", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(ok({ entitled: false, reason: "no_session" }, 401));
    const client = createCustomerClient({ apiOrigin, fetch });
    expect(await client.checkEntitlement({ productId: "p" })).toEqual({
      entitled: false,
      reason: "no_session",
    });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(new Headers(fetch.mock.calls[0]?.[1]?.headers).has("Cookie")).toBe(
      false,
    );
  });
  it("不正Cookieと重複Cookieは送信せず、Cookie無しとしてAPIを呼ぶ", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(ok({ entitled: false, reason: "no_session" }, 401));
    const client = createCustomerClient({ apiOrigin, fetch });
    expect(
      await client.checkEntitlement({
        productId: "p",
        cookieHeader: "cozeni_customer=a; cozeni_customer=b",
      }),
    ).toEqual({ entitled: false, reason: "no_session" });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(new Headers(fetch.mock.calls[0]?.[1]?.headers).has("Cookie")).toBe(
      false,
    );
  });
  it("productId未指定・上限超過（200文字）は呼び出し前にno_grantとして拒否する", async () => {
    const fetch = vi.fn();
    const client = createCustomerClient({ apiOrigin, fetch });
    for (const productId of ["", "p".repeat(201)]) {
      expect(await client.checkEntitlement({ productId })).toEqual({
        entitled: false,
        reason: "no_grant",
      });
    }
    // API障害（unavailable）と混同されないよう、契約上の入力違反はAPIを呼ばずに
    // 判定する。200文字ちょうどは呼び出しを許可する。
    expect(fetch).not.toHaveBeenCalled();
    await client.checkEntitlement({
      productId: "p".repeat(200),
      cookieHeader: "cozeni_customer=a.b.c",
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it("enter_urlは構造検証（https必須・pathname固定・product_id一致・fragment無し）を通ったものだけ採用する", async () => {
    const productId = "prd_0123456789abcdef0123456789abcdef";
    const validUrl = `https://checkout.example/enter?product_id=${productId}`;
    const cases: [unknown, string | undefined][] = [
      [validUrl, validUrl],
      // httpはloopbackだけ許可する。
      [
        `http://127.0.0.1:8787/enter?product_id=${productId}`,
        `http://127.0.0.1:8787/enter?product_id=${productId}`,
      ],
      [`http://checkout.example/enter?product_id=${productId}`, undefined],
      ["javascript:alert(1)", undefined],
      [
        `https://user:pass@checkout.example/enter?product_id=${productId}`,
        undefined,
      ],
      ["not a url", undefined],
      // pathnameが/enter固定でない。
      [`https://checkout.example/other?product_id=${productId}`, undefined],
      // クエリがproduct_id以外を含む、または複数ある。
      [`https://checkout.example/enter?product_id=${productId}&x=1`, undefined],
      // product_idが同じ値でも重複していれば拒否する。
      [
        `https://checkout.example/enter?product_id=${productId}&product_id=${productId}`,
        undefined,
      ],
      // fragmentを含む。
      [`https://checkout.example/enter?product_id=${productId}#top`, undefined],
      // product_idが問い合わせたproductIdと一致しない。
      ["https://checkout.example/enter?product_id=prd_other", undefined],
      [undefined, undefined],
      [42, undefined],
    ];
    for (const [enterUrlInput, expected] of cases) {
      const body: Record<string, unknown> = {
        entitled: false,
        reason: "no_grant",
      };
      if (enterUrlInput !== undefined) body.enter_url = enterUrlInput;
      const client = createCustomerClient({
        apiOrigin,
        fetch: vi.fn().mockResolvedValue(ok(body)),
      });
      const result = await client.checkEntitlement({
        productId,
        cookieHeader: "cozeni_customer=a.b.c",
      });
      expect(result).toEqual(
        expected
          ? { entitled: false, reason: "no_grant", enterUrl: expected }
          : { entitled: false, reason: "no_grant" },
      );
    }
  });
  it("unavailableにはenter_urlが付かない契約を維持する", async () => {
    const client = createCustomerClient({
      apiOrigin,
      fetch: vi.fn().mockResolvedValue(
        ok(
          {
            entitled: false,
            reason: "unavailable",
            enter_url: "https://checkout.example/enter?product_id=prd_x",
          },
          503,
        ),
      ),
    });
    // 503はunavailable固定契約のため、余分なenter_urlが混入しても無視する。
    expect(
      await client.checkEntitlement({
        productId: "p",
        cookieHeader: "cozeni_customer=a.b.c",
      }),
    ).toEqual({ entitled: false, reason: "unavailable" });
  });
  it("コードの自動再送をしない", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(
        ok(
          { error: { code: "invalid_code", message: "失敗", request_id: "r" } },
          400,
        ),
      );
    await expect(
      createCustomerClient({ apiOrigin, fetch }).exchangeHandoff("expired"),
    ).rejects.toMatchObject({ code: "invalid_code" });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
describe("購入者ポータルへのリンク（createPortalLink）", () => {
  const creatorId = "cre_0123456789abcdef0123456789abcdef";
  const code = "a1".repeat(32);
  const portalUrl = `http://localhost:5173/portal/${creatorId}?cozeni_portal_code=${code}`;
  const errorBody = (errorCode: string) => ({
    error: { code: errorCode, message: "x", request_id: "req_1" },
  });
  it("購入者Cookieだけを本文なしのPOSTで転送し、URLを返す", async () => {
    const fetch = vi.fn().mockResolvedValue(ok({ url: portalUrl }));
    const result = await createCustomerClient({
      apiOrigin,
      fetch,
    }).createPortalLink({
      cookieHeader: "auth=secret; cozeni_customer=jwt.value.test; other=x",
    });
    expect(result).toEqual({ url: portalUrl });
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toBe(`${apiOrigin}/external/v1/customer/portal-link`);
    expect(init.method).toBe("POST");
    expect(init.body).toBeUndefined();
    const headers = new Headers(init.headers);
    expect(headers.get("Cookie")).toBe("cozeni_customer=jwt.value.test");
    expect(headers.has("Authorization")).toBe(false);
    expect(headers.has("Content-Type")).toBe(false);
  });
  it("401はno_sessionとして投げる（invalid_responseに潰さない）", async () => {
    const client = createCustomerClient({
      apiOrigin,
      fetch: vi.fn().mockResolvedValue(ok(errorBody("no_session"), 401)),
    });
    await expect(
      client.createPortalLink({ cookieHeader: "cozeni_customer=a.b.c" }),
    ).rejects.toMatchObject({ code: "no_session", status: 401 });
  });
  it.each([403, 500, 503])(
    "401以外（%s）の本文がno_sessionでもno_sessionにしない（状態と理由を組で確かめる）",
    async (status) => {
      const client = createCustomerClient({
        apiOrigin,
        fetch: vi.fn().mockResolvedValue(ok(errorBody("no_session"), status)),
      });
      await expect(
        client.createPortalLink({ cookieHeader: "cozeni_customer=a.b.c" }),
      ).rejects.toMatchObject({ code: "invalid_response", status });
    },
  );
  it("503はunavailableとして投げる", async () => {
    const client = createCustomerClient({
      apiOrigin,
      fetch: vi.fn().mockResolvedValue(ok(errorBody("unavailable"), 503)),
    });
    await expect(
      client.createPortalLink({ cookieHeader: "cozeni_customer=a.b.c" }),
    ).rejects.toMatchObject({ code: "unavailable", status: 503 });
  });
  it("通信失敗はnetwork_errorとして投げ、例外の本文を保持しない", async () => {
    const client = createCustomerClient({
      apiOrigin,
      fetch: vi.fn().mockRejectedValue(new Error(`leaked ${code}`)),
    });
    const error = await client
      .createPortalLink({ cookieHeader: "cozeni_customer=a.b.c" })
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(CozeniError);
    expect(error).toMatchObject({ code: "network_error" });
    expect(String(error)).not.toContain(code);
  });
  it.each([
    undefined,
    "",
    "other=x",
    "cozeni_customer=",
    "cozeni_customer=a; cozeni_customer=b",
    "cozeni_customer=不正な値",
  ])(
    "Cookieが無い・不正なら(%s)APIを呼ばずにno_sessionを投げる",
    async (cookieHeader) => {
      const fetch = vi.fn();
      await expect(
        createCustomerClient({ apiOrigin, fetch }).createPortalLink({
          cookieHeader,
        }),
      ).rejects.toMatchObject({ code: "no_session" });
      expect(fetch).not.toHaveBeenCalled();
    },
  );
  it("URLは構造検証（http(s)の絶対URL・/portal/{creator}・コード1個だけ）を通ったものだけ返す", async () => {
    const path = `/portal/${creatorId}`;
    const cases: [unknown, boolean][] = [
      [portalUrl, true],
      [`https://checkout.example${path}?cozeni_portal_code=${code}`, true],
      // httpはloopbackだけ許可する。
      [`http://checkout.example${path}?cozeni_portal_code=${code}`, false],
      ["javascript:alert(1)", false],
      ["/portal/cre_x?cozeni_portal_code=abc", false],
      [
        `https://user:pass@checkout.example/portal/${creatorId}?cozeni_portal_code=${code}`,
        false,
      ],
      [`https://checkout.example/enter?cozeni_portal_code=${code}`, false],
      [
        `https://checkout.example/portal/cre_x/extra?cozeni_portal_code=${code}`,
        false,
      ],
      [
        `https://checkout.example/portal/prd_x?cozeni_portal_code=${code}`,
        false,
      ],
      [`https://checkout.example${path}`, false],
      [`https://checkout.example${path}?cozeni_portal_code=`, false],
      [
        `https://checkout.example${path}?cozeni_portal_code=${code}&next=https://evil.example`,
        false,
      ],
      [
        `https://checkout.example${path}?cozeni_portal_code=${code}&cozeni_portal_code=${code}`,
        false,
      ],
      [`https://checkout.example${path}?cozeni_portal_code=${code}#top`, false],
      [42, false],
      [undefined, false],
    ];
    for (const [url, accepted] of cases) {
      const body: Record<string, unknown> = {};
      if (url !== undefined) body.url = url;
      const client = createCustomerClient({
        apiOrigin,
        fetch: vi.fn().mockResolvedValue(ok(body)),
      });
      const result = client.createPortalLink({
        cookieHeader: "cozeni_customer=a.b.c",
      });
      if (accepted) await expect(result).resolves.toEqual({ url });
      else
        await expect(result, String(url)).rejects.toMatchObject({
          code: "invalid_response",
        });
    }
  });
  it("creatorIdを渡したら、URLの販売者が一致するときだけ返す", async () => {
    const client = createCustomerClient({
      apiOrigin,
      fetch: vi.fn().mockResolvedValue(ok({ url: portalUrl })),
    });
    await expect(
      client.createPortalLink({
        cookieHeader: "cozeni_customer=a.b.c",
        creatorId,
      }),
    ).resolves.toEqual({ url: portalUrl });
    await expect(
      client.createPortalLink({
        cookieHeader: "cozeni_customer=a.b.c",
        creatorId: "cre_other",
      }),
    ).rejects.toMatchObject({ code: "invalid_response" });
  });
  it.each([
    ["production", "https://checkout.cozeni.net"],
    ["sandbox", "https://checkout-sandbox.cozeni.net"],
  ] as const)(
    "既知の環境(%s)では購入者面のオリジン以外のURLを返さない",
    async (environment, checkout) => {
      const url = (origin: string) =>
        `${origin}/portal/${creatorId}?cozeni_portal_code=${code}`;
      const client = (value: string) =>
        createCustomerClient({
          environment,
          fetch: vi.fn().mockResolvedValue(ok({ url: value })),
        }).createPortalLink({ cookieHeader: "cozeni_customer=a.b.c" });
      await expect(client(url(checkout))).resolves.toEqual({
        url: url(checkout),
      });
      for (const other of [
        "https://evil.example",
        environment === "production"
          ? "https://checkout-sandbox.cozeni.net"
          : "https://checkout.cozeni.net",
      ])
        await expect(client(url(other))).rejects.toMatchObject({
          code: "invalid_response",
        });
    },
  );
  it("200以外の成功応答や壊れた本文はinvalid_responseにする", async () => {
    for (const response of [
      ok({ url: portalUrl }, 201),
      new Response("壊れたJSON"),
      ok([portalUrl]),
    ]) {
      await expect(
        createCustomerClient({
          apiOrigin,
          fetch: vi.fn().mockResolvedValue(response),
        }).createPortalLink({ cookieHeader: "cozeni_customer=a.b.c" }),
      ).rejects.toMatchObject({ code: "invalid_response" });
    }
  });
});
describe("機能フラグ（購入画面の作成・購入者の照会）", () => {
  const email = "hanako@example.com";
  const flag = {
    product_id: "prd_feature",
    benefit_id: "ben_1",
    granted_at: "2026-10-23T03:00:00.000Z",
    metadata: { daily_messages: 100, plan: "pro", beta: true },
  };
  const state = { customer_id: "cus_1", feature_flags: [flag] };
  const empty = { customer_id: null, feature_flags: [] };
  const checkoutUrl = "https://checkout.example/checkout/a?checkout=chk_1";
  const checkoutBody = (url: unknown = checkoutUrl) => ({
    checkout_id: "chk_1",
    url,
    expires_at: "2026-10-26T03:30:00.000Z",
  });
  const managementClient = (fetch: typeof globalThis.fetch) =>
    createManagementClient({ apiOrigin, apiKey: "secret", fetch });
  const failureBody = (code: string) => ({
    error: { code, message: "失敗", request_id: "req_1" },
  });

  it("createCheckoutは固定の経路へ本文でPOSTし、201をcamelCaseで返す", async () => {
    const fetch = vi.fn().mockResolvedValue(ok(checkoutBody(), 201));
    const result = await managementClient(fetch).createCheckout({
      productId: "prd_1",
      email,
    });
    expect(result).toEqual({
      checkoutId: "chk_1",
      url: checkoutUrl,
      expiresAt: "2026-10-26T03:30:00.000Z",
    });
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toBe(`${apiOrigin}/external/v1/checkout/sessions`);
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({ product_id: "prd_1", email });
    expect(new Headers(init.headers).get("Authorization")).toBe(
      "Bearer secret",
    );
    expect(init).toMatchObject({
      cache: "no-store",
      redirect: "manual",
      credentials: "omit",
    });
  });
  it("createCheckoutは409 already_purchasedをCozeniErrorで返す", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(ok(failureBody("already_purchased"), 409));
    const error = await managementClient(fetch)
      .createCheckout({ productId: "prd_1", email })
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(CozeniError);
    expect(error).toMatchObject({
      code: "already_purchased",
      status: 409,
      requestId: "req_1",
    });
    expect(String(error)).not.toContain(email);
  });
  it.each([
    [409, "creator_not_ready"],
    [422, "sandbox_recipient_not_allowed"],
  ])(
    "追加のエラーコード %s %s を未知コードに丸めない",
    async (status, code) => {
      const fetch = vi.fn().mockResolvedValue(ok(failureBody(code), status));
      await expect(
        managementClient(fetch).createCheckout({ productId: "prd_1", email }),
      ).rejects.toMatchObject({ code, status });
    },
  );
  it("createCheckoutは422 sandbox_recipient_not_allowedをそのcodeで投げる", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(ok(failureBody("sandbox_recipient_not_allowed"), 422));
    await expect(
      managementClient(fetch).createCheckout({
        productId: "prd_1",
        email: "a@example.com",
      }),
    ).rejects.toMatchObject({
      code: "sandbox_recipient_not_allowed",
      status: 422,
    });
  });
  it.each([
    { productId: "", email },
    { productId: "prd_1", email: "" },
    { productId: "prd_1", email: " " },
    { productId: "prd_1", email: `${"a".repeat(250)}@example.com` },
  ])("createCheckoutは不正な入力を送信前に拒否する %#", async (input) => {
    const fetch = vi.fn();
    await expect(managementClient(fetch).createCheckout(input)).rejects.toThrow(
      CozeniError,
    );
    expect(fetch).not.toHaveBeenCalled();
  });
  it("createCheckoutは契約外の応答をinvalid_responseにする", async () => {
    const fetch = vi.fn().mockResolvedValue(ok({ checkout_id: "chk_1" }, 201));
    await expect(
      managementClient(fetch).createCheckout({ productId: "prd_1", email }),
    ).rejects.toMatchObject({ code: "invalid_response" });
  });
  it("createCheckoutは201以外の成功応答をinvalid_responseにする", async () => {
    const fetch = vi.fn().mockResolvedValue(ok(checkoutBody(), 200));
    await expect(
      managementClient(fetch).createCheckout({ productId: "prd_1", email }),
    ).rejects.toMatchObject({ code: "invalid_response", status: 200 });
  });
  it("createCheckoutはcheckout以外のURL（別オリジン・別パス・クエリ違い）をinvalid_responseにする", async () => {
    const accepted = [
      checkoutUrl,
      "http://localhost:5173/checkout/a_B-9?checkout=chk_1",
    ];
    const rejected: unknown[] = [
      // httpはloopbackだけ許可する。
      "http://checkout.example/checkout/a?checkout=chk_1",
      "javascript:alert(1)",
      "/checkout/a?checkout=chk_1",
      "https://user:pass@checkout.example/checkout/a?checkout=chk_1",
      // 別パス
      "https://checkout.example/enter?checkout=chk_1",
      "https://checkout.example/checkout?checkout=chk_1",
      "https://checkout.example/checkout/a/b?checkout=chk_1",
      "https://checkout.example/checkout/a.b?checkout=chk_1",
      `https://checkout.example/checkout/${"a".repeat(201)}?checkout=chk_1`,
      // クエリ違い
      "https://checkout.example/checkout/a",
      "https://checkout.example/checkout/a?checkout=chk_other",
      "https://checkout.example/checkout/a?checkout=",
      "https://checkout.example/checkout/a?other=chk_1",
      "https://checkout.example/checkout/a?checkout=chk_1&next=https://evil.example",
      "https://checkout.example/checkout/a?checkout=chk_1&checkout=chk_1",
      "https://checkout.example/checkout/a?checkout=chk_1#top",
      42,
    ];
    for (const url of accepted) {
      const fetch = vi.fn().mockResolvedValue(ok(checkoutBody(url), 201));
      await expect(
        managementClient(fetch).createCheckout({ productId: "prd_1", email }),
        String(url),
      ).resolves.toMatchObject({ url });
    }
    for (const url of rejected) {
      const fetch = vi.fn().mockResolvedValue(ok(checkoutBody(url), 201));
      await expect(
        managementClient(fetch).createCheckout({ productId: "prd_1", email }),
        String(url),
      ).rejects.toMatchObject({ code: "invalid_response", status: 201 });
    }
  });
  it.each([
    ["production", "https://checkout.cozeni.net"],
    ["sandbox", "https://checkout-sandbox.cozeni.net"],
  ] as const)(
    "createCheckoutは既知の環境(%s)では購入者面のオリジン以外のURLを返さない",
    async (environment, checkout) => {
      const url = (origin: string) => `${origin}/checkout/a?checkout=chk_1`;
      const call = (value: string) =>
        createManagementClient({
          environment,
          apiKey: "secret",
          fetch: vi.fn().mockResolvedValue(ok(checkoutBody(value), 201)),
        }).createCheckout({ productId: "prd_1", email });
      await expect(call(url(checkout))).resolves.toMatchObject({
        url: url(checkout),
      });
      for (const other of [
        "https://evil.example",
        environment === "production"
          ? "https://checkout-sandbox.cozeni.net"
          : "https://checkout.cozeni.net",
      ])
        await expect(call(url(other))).rejects.toMatchObject({
          code: "invalid_response",
        });
    },
  );

  it("getCustomerStateはメールを本文で送り、URLに載せない", async () => {
    const fetch = vi.fn().mockResolvedValue(ok(state));
    const result = await managementClient(fetch).getCustomerState({ email });
    expect(result).toEqual({
      customerId: "cus_1",
      featureFlags: [
        {
          productId: "prd_feature",
          benefitId: "ben_1",
          grantedAt: "2026-10-23T03:00:00.000Z",
          metadata: { daily_messages: 100, plan: "pro", beta: true },
        },
      ],
    });
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toBe(`${apiOrigin}/external/v1/customers/state`);
    expect(String(url)).not.toContain("hanako");
    expect(String(url)).not.toContain(encodeURIComponent(email));
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({ email });
    expect(new Headers(init.headers).get("Authorization")).toBe(
      "Bearer secret",
    );
    expect(init).toMatchObject({
      cache: "no-store",
      redirect: "manual",
      credentials: "omit",
    });
  });
  it("購入者・権利が無い200（customer_id: null）をそのまま返す", async () => {
    const fetch = vi.fn().mockResolvedValue(ok(empty));
    expect(await managementClient(fetch).getCustomerState({ email })).toEqual({
      customerId: null,
      featureFlags: [],
    });
  });
  it("getCustomerStateは429でretryAfterSecondsを返し、自動再送しない", async () => {
    const fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(failureBody("rate_limited")), {
        status: 429,
        headers: { "Retry-After": "7" },
      }),
    );
    const error = await managementClient(fetch)
      .getCustomerState({ email })
      .catch((caught: unknown) => caught);
    expect(error).toMatchObject({
      code: "rate_limited",
      status: 429,
      retryAfterSeconds: 7,
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it.each([
    ok({ customer_id: "cus_1" }),
    ok({ customer_id: 1, feature_flags: [] }),
    ok({ customer_id: "cus_1", feature_flags: [{ product_id: "p" }] }),
    ok({
      customer_id: "cus_1",
      feature_flags: [{ ...flag, metadata: { url: { nested: true } } }],
    }),
    // JSON.parse は own プロパティとして "__proto__" を作る。受け取る側で
    // プロトタイプを差し替えさせないよう、契約外として弾く。
    new Response(
      `{"customer_id":"cus_1","feature_flags":[${JSON.stringify(flag).replace(
        /"metadata":\{/,
        '"metadata":{"__proto__":"x",',
      )}]}`,
      { status: 200, headers: { "Content-Type": "application/json" } },
    ),
    ok({ ...state }, 202),
  ])(
    "getCustomerStateは契約外の応答をinvalid_responseにする %#",
    async (response) => {
      const fetch = vi.fn().mockResolvedValue(response);
      await expect(
        managementClient(fetch).getCustomerState({ email }),
      ).rejects.toMatchObject({ code: "invalid_response" });
    },
  );
  it("getCustomerStateは空のメールを送信前に拒否する", async () => {
    const fetch = vi.fn();
    await expect(
      managementClient(fetch).getCustomerState({ email: "" }),
    ).rejects.toThrow(CozeniError);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("hasFeatureFlagは該当商品があれば付与済みと設定値を返す", async () => {
    const fetch = vi.fn().mockResolvedValue(ok(state));
    expect(
      await managementClient(fetch).hasFeatureFlag({
        email,
        productId: "prd_feature",
      }),
    ).toEqual({
      granted: true,
      metadata: { daily_messages: 100, plan: "pro", beta: true },
    });
  });
  it.each([
    ["別の商品だけが付与されている", state, "prd_other"],
    ["購入者・権利が無い", empty, "prd_feature"],
  ])(
    "hasFeatureFlagは%s場合、granted: falseと空の設定値を返す",
    async (_label, body, productId) => {
      const fetch = vi.fn().mockResolvedValue(ok(body));
      expect(
        await managementClient(fetch).hasFeatureFlag({ email, productId }),
      ).toEqual({ granted: false, metadata: {} });
    },
  );
  it.each([
    { email, productId: "" },
    { email, productId: undefined },
    { email, productId: "p".repeat(201) },
  ])(
    "hasFeatureFlagは不正なproductIdを通信前にinvalid_inputにする %#",
    async (input) => {
      const fetch = vi.fn().mockResolvedValue(ok(state));
      await expect(
        managementClient(fetch).hasFeatureFlag(
          input as { email: string; productId: string },
        ),
      ).rejects.toMatchObject({ code: "invalid_input" });
      expect(fetch).not.toHaveBeenCalled();
    },
  );
  it("hasFeatureFlagは照会の失敗を握りつぶさず投げる", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(ok(failureBody("unavailable"), 503));
    await expect(
      managementClient(fetch).hasFeatureFlag({
        email,
        productId: "prd_feature",
      }),
    ).rejects.toMatchObject({ code: "unavailable", status: 503 });
  });
});
describe("接続する環境", () => {
  const checked = async (
    options: Parameters<typeof createCustomerClient>[0],
  ) => {
    const fetch = vi.fn().mockResolvedValue(ok({ entitled: true }));
    await createCustomerClient({ ...options, fetch }).checkEntitlement({
      productId: "p",
    });
    return String(fetch.mock.calls[0]?.[0]);
  };
  it("environmentで接続先を選び、どちらも無ければ本番", async () => {
    expect(await checked({ environment: "sandbox" })).toMatch(
      /^https:\/\/api-sandbox\.cozeni\.net\/external\/v1\//,
    );
    expect(await checked({ environment: "production" })).toMatch(
      /^https:\/\/api\.cozeni\.net\/external\/v1\//,
    );
    expect(await checked({})).toMatch(/^https:\/\/api\.cozeni\.net\//);
  });
  it("apiOriginがその環境のオリジンと一致すれば使う", async () => {
    expect(
      await checked({
        environment: "sandbox",
        apiOrigin: "https://api-sandbox.cozeni.net",
      }),
    ).toMatch(/^https:\/\/api-sandbox\.cozeni\.net\//);
  });
  it("不明な環境や、環境と食い違うapiOriginは作成時に拒否する", () => {
    expect(() =>
      createCustomerClient({
        environment: "staging" as "sandbox",
      }),
    ).toThrow(CozeniError);
    expect(() =>
      createCustomerClient({
        environment: "sandbox",
        apiOrigin: "https://api.cozeni.net",
      }),
    ).toThrow(CozeniError);
    expect(() =>
      createManagementClient({
        environment: "sandbox",
        apiOrigin,
        apiKey: "cozeni_sk_test",
      }),
    ).toThrow(CozeniError);
  });
});

describe("enter_urlへのリダイレクト判定（フレームワーク非依存ヘルパー）", () => {
  const productId = "prd_x";
  const enterUrl = `https://checkout.example/enter?product_id=${productId}`;
  const denied = {
    entitled: false as const,
    reason: "no_grant" as const,
    enterUrl,
  };
  it("enter_urlがある拒否だけをリダイレクト対象にする", () => {
    expect(enterRedirectUrl(denied, productId)?.href).toBe(enterUrl);
    const response = enterRedirectResponse(denied, productId);
    expect(response?.status).toBe(303);
    expect(response?.headers.get("Location")).toBe(enterUrl);
    expect(response?.headers.get("Cache-Control")).toBe("private, no-store");
    expect(response?.headers.get("Referrer-Policy")).toBe("no-referrer");
  });
  it("手で組み立てたEntitlementでも構造検証を再実行する（productId不一致は却下）", () => {
    expect(enterRedirectUrl(denied, "prd_other")).toBeUndefined();
    expect(enterRedirectResponse(denied, "prd_other")).toBeUndefined();
  });
  it("手で組み立てたEntitlementの不正なenterUrl（javascript:等）はredirect()やLocationに届かない", () => {
    const malicious = {
      entitled: false as const,
      reason: "no_grant" as const,
      enterUrl: "javascript:alert(document.cookie)",
    };
    expect(enterRedirectUrl(malicious, productId)).toBeUndefined();
    expect(enterRedirectResponse(malicious, productId)).toBeUndefined();
  });
  it("許可済みはリダイレクト対象にしない", () => {
    expect(enterRedirectUrl({ entitled: true }, productId)).toBeUndefined();
    expect(
      enterRedirectResponse({ entitled: true }, productId),
    ).toBeUndefined();
  });
  it("unavailableはenter_urlを持てないためリダイレクト対象にしない", () => {
    const unavailable = {
      entitled: false as const,
      reason: "unavailable" as const,
    };
    expect(enterRedirectUrl(unavailable, productId)).toBeUndefined();
    expect(enterRedirectResponse(unavailable, productId)).toBeUndefined();
  });
  it("enter_urlが無い拒否はリダイレクト対象にしない", () => {
    const noUrl = { entitled: false as const, reason: "no_session" as const };
    expect(enterRedirectUrl(noUrl, productId)).toBeUndefined();
    expect(enterRedirectResponse(noUrl, productId)).toBeUndefined();
  });
});
describe("自サイト境界", () => {
  it("信頼済みorigin以外への遷移を拒否する", () => {
    expect(trustedSiteUrl("https://site.example", "/members").href).toBe(
      "https://site.example/members",
    );
    expect(() =>
      trustedSiteUrl("https://site.example", "//evil.example"),
    ).toThrow();
    expect(() =>
      createCustomerClient({ apiOrigin: "https://user:password@api.example" }),
    ).toThrow();
    expect(() =>
      createCustomerClient({ apiOrigin: "http://api.example" }),
    ).toThrow();
  });
  it("Cookieは自サイトでHttpOnly・Lax、HTTPSでSecureになる", () => {
    expect(customerCookie("a.b.c", "https://site.example")).toBe(
      "cozeni_customer=a.b.c; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800; Secure",
    );
    expect(clearCustomerCookie("https://site.example")).toContain(
      "Max-Age=0; Secure",
    );
    expect(customerCookie("a.b.c", "http://127.0.0.1:3000")).not.toContain(
      "Secure",
    );
  });
});

describe("通信と入力の追加境界", () => {
  it("タイムアウトで要求を中断し、認可を許可しない", async () => {
    const fetch = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener(
            "abort",
            () => reject(new Error("中断された要求")),
            { once: true },
          );
        }),
    );
    const client = createCustomerClient({ apiOrigin, fetch, timeoutMs: 5 });
    expect(
      await client.checkEntitlement({
        productId: "p",
        cookieHeader: "cozeni_customer=a.b.c",
      }),
    ).toEqual({ entitled: false, reason: "unavailable" });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it("ハンドオフではキーもCookieも送らない", async () => {
    const fetch = vi.fn().mockResolvedValue(ok({ token: "a.b.c" }));
    expect(
      await createCustomerClient({ apiOrigin, fetch }).exchangeHandoff("once"),
    ).toEqual({ token: "a.b.c" });
    const headers = new Headers(fetch.mock.calls[0]?.[1].headers);
    expect(headers.has("authorization")).toBe(false);
    expect(headers.has("cookie")).toBe(false);
  });
  it("認証先のpath/query混入と相対パスのIDを拒否する", () => {
    expect(() =>
      createCustomerClient({ apiOrigin: "https://api.example/path" }),
    ).toThrow(CozeniError);
    expect(() =>
      createCustomerClient({ apiOrigin: "https://api.example/?secret=1" }),
    ).toThrow(CozeniError);
    const fetch = vi.fn();
    expect(() =>
      createManagementClient({
        apiOrigin,
        apiKey: "secret",
        fetch,
      }).products.get(".."),
    ).toThrow(CozeniError);
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("エラーrequest_idの秘密混入防止", () => {
  it.each([
    "cozeni_sk_not_for_logs",
    "0000000000000000000000000000000000000000000000000000000000000000",
  ])("要求IDに秘密らしい値 %s が混入しても保持しない", async (secret) => {
    const fetch = vi.fn().mockResolvedValue(
      ok(
        {
          error: {
            code: "invalid_code",
            message: secret,
            request_id: secret,
          },
        },
        400,
      ),
    );
    const client = createCustomerClient({ apiOrigin, fetch });
    try {
      await client.exchangeHandoff("once");
      throw new Error("成功してはいけません。");
    } catch (error) {
      expect(error).toBeInstanceOf(CozeniError);
      expect(error).toMatchObject({
        code: "invalid_code",
        requestId: undefined,
      });
      expect(String(error)).not.toContain(secret);
      expect(JSON.stringify(error)).not.toContain(secret);
    }
  });
});
