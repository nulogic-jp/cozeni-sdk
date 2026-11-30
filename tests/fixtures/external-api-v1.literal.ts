// 外部契約JSONから生成。再生成手順は同ディレクトリのREADME.mdを参照。
export const fixture = {
  account: {
    creator_id: "cre_example",
    email: "seller@example.com",
    api_key_id: "key_example",
    scopes: [
      "products:read",
      "products:write",
      "checkout_links:read",
      "checkout_links:write",
    ],
    environment: "development",
    api_version: "v1",
    sales: {
      can_sell: false,
      blockers: [
        {
          code: "review_rejected",
          action_url: "https://cozeni.net/settings/onboarding",
          rejection: {
            reason_code: "tokushoho_missing_contact",
            note: "特定商取引法の連絡先を確認できませんでした",
          },
        },
        {
          code: "stripe_onboarding_incomplete",
          action_url: "https://cozeni.net/settings/onboarding",
        },
      ],
      warnings: [],
    },
  },
  create_product: {
    name: "配色ハンドブック",
    price_jpy: 3000,
    access_url: "https://creator.example/members",
    description: "## 内容\n\n- 全40ページのPDF\n- 配色の実例120点",
  },
  product: {
    id: "prd_0123456789abcdef0123456789abcdef",
    name: "配色ハンドブック",
    price_jpy: 3000,
    currency: "jpy",
    recurring_interval: null,
    trial_interval: null,
    trial_interval_count: null,
    access_url: "https://creator.example/members",
    access_type: "page",
    metadata: {},
    description: "## 内容\n\n- 全40ページのPDF\n- 配色の実例120点",
    success_url: "https://creator.example/thanks",
    images: [
      {
        id: "fil_0123456789abcdef0123456789abcdef",
        url: "https://api.cozeni.net/v1/product-images/fil_0123456789abcdef0123456789abcdef",
        content_type: "image/png",
        size_bytes: 482133,
      },
    ],
    status: "active",
    created_at: "2026-09-16T00:00:00.000Z",
    updated_at: "2026-09-16T00:00:00.000Z",
  },
  create_feature_product: {
    name: "AIチャット Pro プラン",
    price_jpy: 980,
    access_type: "feature",
    metadata: { daily_messages: 100, plan: "pro", beta: true },
  },
  feature_product: {
    id: "prd_fedcba9876543210fedcba9876543210",
    name: "AIチャット Pro プラン",
    price_jpy: 980,
    currency: "jpy",
    recurring_interval: null,
    trial_interval: null,
    trial_interval_count: null,
    access_url: null,
    access_type: "feature",
    metadata: { daily_messages: 100, plan: "pro", beta: true },
    description: null,
    success_url: null,
    images: [],
    status: "active",
    created_at: "2026-09-16T00:00:00.000Z",
    updated_at: "2026-09-16T00:00:00.000Z",
  },
  customer_state_input: {
    email: "hanako@example.com",
  },
  customer_state: {
    customer_id: "cus_0123456789abcdef0123456789abcdef",
    feature_flags: [
      {
        product_id: "prd_fedcba9876543210fedcba9876543210",
        benefit_id: "ben_0123456789abcdef0123456789abcdef",
        granted_at: "2026-10-23T03:00:00.000Z",
        metadata: { daily_messages: 100, plan: "pro", beta: true },
      },
    ],
  },
  customer_state_empty: {
    customer_id: null,
    feature_flags: [],
  },
  checkout_session_input: {
    product_id: "prd_0123456789abcdef0123456789abcdef",
    email: "hanako@example.com",
  },
  checkout_session: {
    checkout_id: "chk_0123456789abcdef0123456789abcdef",
    url: "https://checkout.example/checkout/example?checkout=chk_0123456789abcdef0123456789abcdef",
    expires_at: "2026-10-26T03:30:00.000Z",
  },
  checkout_link: {
    id: "lnk_example",
    product_id: "prd_0123456789abcdef0123456789abcdef",
    url: "https://checkout.example/checkout/example",
    disabled: false,
  },
  error: {
    error: {
      code: "insufficient_scope",
      message: "この操作に必要な権限がありません。",
      request_id: "req_example",
    },
  },
  entitlements: [
    {
      status: 200,
      body: {
        entitled: true,
      },
    },
    {
      status: 200,
      body: {
        entitled: false,
        reason: "no_grant",
        enter_url:
          "https://checkout.example/enter?product_id=prd_0123456789abcdef0123456789abcdef",
      },
    },
    {
      status: 200,
      body: {
        entitled: false,
        reason: "no_grant",
      },
    },
    {
      status: 200,
      body: {
        entitled: false,
        reason: "revoked",
        enter_url:
          "https://checkout.example/enter?product_id=prd_0123456789abcdef0123456789abcdef",
      },
    },
    {
      status: 401,
      body: {
        entitled: false,
        reason: "no_session",
        enter_url:
          "https://checkout.example/enter?product_id=prd_0123456789abcdef0123456789abcdef",
      },
    },
    {
      status: 401,
      body: {
        entitled: false,
        reason: "no_session",
      },
    },
    {
      status: 503,
      body: {
        entitled: false,
        reason: "unavailable",
      },
    },
  ],
  handoff_input: {
    code: "0000000000000000000000000000000000000000000000000000000000000000",
  },
  handoff_output: {
    token: "fixture-only-not-a-valid-jwt",
  },
  entitlement_input: {
    product_id: "prd_0123456789abcdef0123456789abcdef",
  },
  portal_link: {
    url: "https://checkout.example/portal/cre_example?cozeni_portal_code=0000000000000000000000000000000000000000000000000000000000000000",
  },
  portal_link_errors: [
    {
      status: 401,
      body: {
        error: {
          code: "no_session",
          message: "購入者のセッションがないか、無効です。",
          request_id: "req_example",
        },
      },
    },
    {
      status: 503,
      body: {
        error: {
          code: "unavailable",
          message: "一時的に利用できません。",
          request_id: "req_example",
        },
      },
    },
  ],
  cli_device_code_input: {
    cli_version: "0.4.0",
    client_name: "Claude Code",
  },
  cli_device_code: {
    device_code: "fixture-only-not-a-valid-device-code-000000",
    user_code: "BCDF-GHJK",
    verification_uri: "https://cozeni.net/device",
    verification_uri_complete: "https://cozeni.net/device?code=BCDF-GHJK",
    expires_in: 600,
    interval: 5,
  },
  cli_token_input: {
    device_code: "fixture-only-not-a-valid-device-code-000000",
  },
  cli_token: {
    api_key: "fixture-only-not-a-valid-key",
    key_id: "key_example",
    creator_id: "cre_example",
    environment: "production",
    expires_at: "2026-10-25T00:00:00.000Z",
  },
  cli_token_errors: [
    {
      error: {
        code: "authorization_pending",
        message: "fixture",
        request_id: "req_example",
      },
    },
    {
      error: {
        code: "slow_down",
        message: "fixture",
        request_id: "req_example",
      },
    },
    {
      error: {
        code: "access_denied",
        message: "fixture",
        request_id: "req_example",
      },
    },
    {
      error: {
        code: "expired_token",
        message: "fixture",
        request_id: "req_example",
      },
    },
  ],
  test_purchase_completed: {
    status: "completed",
    handoff_code:
      "fixture-only-not-a-valid-handoff-code-0000000000000000000000000000",
    expires_in: 60,
    access_type: "page",
    metadata: {},
  },
  test_purchase_completed_feature: {
    status: "completed",
    handoff_code: null,
    expires_in: 60,
    access_type: "feature",
    metadata: { daily_messages: 100, plan: "pro" },
  },
  test_purchase_pending: { status: "pending" },
  test_purchase_refund: { status: "refunded", refund_count: 1 },
  test_purchase_not_ready: {
    error: {
      code: "creator_not_ready",
      message: "fixture",
      request_id: "req_example",
      blockers: [
        {
          code: "stripe_not_connected",
          action_url: "https://sandbox.cozeni.net/settings/onboarding",
        },
      ],
    },
  },
} as const;
