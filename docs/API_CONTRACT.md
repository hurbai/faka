# Faka API Contract

All JSON APIs return:
```json
{
  "success": true,
  "data": {},
  "error": ""
}
```
When `success` is `false`, HTTP status is 4xx/5xx and `error` contains a concise Chinese user-facing message.
All monetary values are integer **fen (分)** (`int64`, e.g. `1990` = ¥19.90).

---

## 1. Public Storefront APIs (`/api/v1/...`)

### `GET /api/v1/site/config`
Returns public site settings, theme configuration, announcement, and enabled payment channels.
```json
{
  "site_name": "Faka",
  "site_subtitle": "轻量、高安全自动发卡平台",
  "announcement": "全天 24 小时自动发卡，支付成功后自动展示卡密。",
  "contact_info": "support@example.com",
  "theme": "faka-warm",
  "allow_buyer_dark_toggle": true,
  "payment_channels": [
    { "code": "alipay_f2f", "provider": "alipay_f2f", "name": "支付宝当面付", "mode": "qrcode" },
    { "code": "epay_alipay", "provider": "epay", "name": "易支付 · 支付宝", "mode": "redirect" },
    { "code": "mock", "provider": "mock", "name": "测试模拟支付", "mode": "mock" }
  ]
}
```

### `GET /api/v1/categories`
Returns active categories ordered by `sort_order`.
```json
[
  { "id": 1, "name": "效率工具", "slug": "tools", "description": "...", "sort_order": 1, "product_count": 2 }
]
```

### `GET /api/v1/products?category_id=&q=`
Returns active products with their active SKUs and real-time available stock count per SKU.
```json
[
  {
    "id": 1,
    "category_id": 1,
    "category_name": "效率工具",
    "name": "云端笔记专业版",
    "slug": "cloud-notes-pro",
    "summary": "多端同步激活码，下单即发。",
    "description_md": "## 使用说明\n...",
    "cover_tone": "oat",
    "badge": "热销",
    "skus": [
      {
        "id": 1,
        "product_id": 1,
        "name": "月卡 30 天",
        "price_fen": 1500,
        "original_price_fen": 2500,
        "max_per_order": 5,
        "stock": 12
      }
    ]
  }
]
```

### `GET /api/v1/products/:slug`
Returns single active product with its active SKUs and stock.

### `POST /api/v1/orders` (IP rate-limited)
Creates a pending order and initiates payment.
Request:
```json
{
  "sku_id": 1,
  "quantity": 1,
  "buyer_email": "buyer@example.com",
  "query_password": "mypassword123",
  "pay_channel": "alipay_f2f"
}
```
Response:
```json
{
  "order_no": "FK20261224A1B2C3D4E5F6G7H8",
  "delivery_token": "<short-lived HMAC-signed token valid 30m for this order_no>",
  "status": "pending",
  "product_name": "云端笔记专业版",
  "sku_name": "月卡 30 天",
  "quantity": 1,
  "unit_price_fen": 1500,
  "total_amount_fen": 1500,
  "pay_channel": "alipay_f2f",
  "pay_mode": "qrcode",
  "qr_code": "https://qr.alipay.com/...",
  "pay_url": "",
  "expires_at": "2026-12-24T21:15:00+08:00"
}
```

### `GET /api/v1/orders/:order_no/status?token=<delivery_token>`
Polls order status (triggers active `QueryPayment` compensation if pending and supported).
When `status == "delivered"` AND `token` is valid for `order_no`, returns decrypted `cards`:
```json
{
  "order_no": "FK20261224...",
  "status": "delivered",
  "product_name": "...",
  "sku_name": "...",
  "quantity": 1,
  "total_amount_fen": 1500,
  "pay_channel": "mock",
  "paid_at": "...",
  "delivered_at": "...",
  "expires_at": "...",
  "cards": ["CARD-XXXX-YYYY-ZZZZ"]
}
```
Without valid `token`, `cards` is NEVER returned.

### `POST /api/v1/orders/query` (IP rate-limited)
Two-factor order lookup: requires (`order_no` + `query_password`) OR (`buyer_email` + `query_password`).
Request:
```json
{
  "order_no": "FK20261224...",
  "buyer_email": "",
  "query_password": "mypassword123"
}
```
Response: array of matching orders (with decrypted `cards` for `delivered` orders).

### `POST /api/v1/payments/mock/pay`
Only enabled when `FAKA_ENABLE_MOCK_PAY=true` AND `mock` payment config is enabled. Returns 403 when `FAKA_ENABLE_MOCK_PAY` is not `true`.
Request:
```json
{
  "order_no": "FK20261224...",
  "token": "<delivery_token>"
}
```

### Payment Callbacks (server-to-server & return)
- `POST /api/v1/payments/notify/alipay_f2f` — Alipay F2F async notify (`application/x-www-form-urlencoded`), returns plain text `success` or `failure`.
- `GET|POST /api/v1/payments/notify/epay` — Epay async notify, returns plain text `success` or `fail`.
- `GET /api/v1/payments/return/epay` — Epay sync return, verifies signature and redirects to `/order/<order_no>` (with short-lived token if verified).

---

## 2. Admin APIs (`/api/v1/admin/...`)

Authentication:
- Session cookie: `faka_admin_session` (`HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` when HTTPS).
- CSRF cookie: `faka_csrf_token` (readable by JS); every mutating admin request (`POST`, `PUT`, `PATCH`, `DELETE`) MUST send header `X-CSRF-Token` matching the cookie.

### Auth
- `POST /api/v1/admin/login` (IP rate-limited + account lockout after 5 failures for 15 min)
  - Req: `{ "username": "admin", "password": "..." }`
  - Res: `{ "username": "admin", "must_change_password": true }`
- `POST /api/v1/admin/logout`
- `GET /api/v1/admin/me`
  - Res: `{ "username": "admin", "must_change_password": true }`
- `POST /api/v1/admin/password`
  - Req: `{ "old_password": "...", "new_password": "..." }`

### Dashboard
- `GET /api/v1/admin/dashboard`
  - Res:
    ```json
    {
      "today_revenue_fen": 4500,
      "today_orders": 3,
      "total_revenue_fen": 120000,
      "total_orders": 48,
      "available_cards": 120,
      "low_stock_skus": [
        { "sku_id": 2, "product_name": "...", "sku_name": "...", "stock": 2, "threshold": 5 }
      ],
      "recent_orders": [...]
    }
    ```

### Categories
- `GET /api/v1/admin/categories`
- `POST /api/v1/admin/categories`
- `PUT /api/v1/admin/categories/:id`
- `DELETE /api/v1/admin/categories/:id`

### Products & SKUs
- `GET /api/v1/admin/products` (includes all products + their SKUs + stock counts)
- `POST /api/v1/admin/products`
- `PUT /api/v1/admin/products/:id`
- `DELETE /api/v1/admin/products/:id`
- `POST /api/v1/admin/products/:id/skus`
- `PUT /api/v1/admin/skus/:id`
- `DELETE /api/v1/admin/skus/:id`

### Card Keys (SKU-scoped)
- `GET /api/v1/admin/cards?sku_id=&status=&page=1&page_size=20`
  - Returns masked card preview by default (`****` + last 4 chars), `id`, `sku_id`, `sku_name`, `product_name`, `status`, `order_no`, `batch_note`, `sold_at`, `created_at`.
- `POST /api/v1/admin/cards/import`
  - Req: `{ "sku_id": 1, "raw_text": "KEY1\nKEY2\n", "batch_note": "首批入库" }`
  - Deduplicates, strips blank lines, encrypts each with AES-256-GCM.
  - Res: `{ "imported": 2, "duplicates": 0, "skipped_empty": 1 }`
- `POST /api/v1/admin/cards/:id/reveal` (writes `card_view` audit log)
  - Res: `{ "id": 1, "plaintext": "KEY1" }`
- `POST /api/v1/admin/cards/:id/void` (marks `available` card as `void`, writes `card_void` audit log)
- `DELETE /api/v1/admin/cards/purge?sku_id=&status=void` (deletes `void` or `sold` cards, writes `card_purge` audit log)

### Orders
- `GET /api/v1/admin/orders?status=&q=&page=1&page_size=20`
- `POST /api/v1/admin/orders/:order_no/deliver` (manual order fulfillment, writes `order_manual_deliver` audit log)
- `POST /api/v1/admin/orders/:order_no/close` (closes pending order)

### Theme Appearance
- `GET /api/v1/admin/theme`
  - Res: `{ "theme": "faka-warm", "default_color_mode": "light", "allow_buyer_dark_toggle": true, "available_themes": [...] }`
- `PUT /api/v1/admin/theme`
  - Req: `{ "theme": "faka-minimal", "default_color_mode": "dark", "allow_buyer_dark_toggle": true }`

### Payment Configuration
- `GET /api/v1/admin/payments`
  - Returns `alipay_f2f`, `epay`, `mock` configs with secrets masked (`has_secret: true`, value `""`).
  - Also returns `mock_env_enabled: boolean` (whether `FAKA_ENABLE_MOCK_PAY=true`).
- `PUT /api/v1/admin/payments/:provider`
  - Saves non-secret config + merges non-empty secret fields and encrypts secrets with AES-256-GCM. Empty secret field = keep existing stored secret.

### Audit Logs
- `GET /api/v1/admin/audit-logs?action=&page=1&page_size=30`

### System Settings & Backup
- `GET /api/v1/admin/settings`
- `PUT /api/v1/admin/settings`
- `GET /api/v1/admin/backup` (downloads consistent SQLite backup using `VACUUM INTO` temp file, writes `backup_download` audit log)
