# Security & Payment Specification

## 1. Encryption (AES-256-GCM)
- Key source: `FAKA_CARD_KEY` env var (hex 64 chars, base64 32 bytes, or passphrase derived via SHA-256). If unset in dev mode, generate/log a loud warning and derive a deterministic dev-only fallback or persist in `.dev-key`? Better: if unset, require it in production (`FAKA_ENV=production` fails fast), and in non-production derive from a fixed dev warning key with a startup warning so local dev works out of the box.
- Ciphertext format: `base64.StdEncoding(nonce[12] || gcm.Seal(plaintext))`.
- Card deduplication hash: `HMAC-SHA256(key, fmt.Sprintf("%d:%s", skuID, plaintext))` hex-encoded.
- Used for:
  1. `card_keys.ciphertext` (every digital card key)
  2. `payment_configs.secrets_ciphertext` (Alipay private key, Alipay public key if desired or private key, Epay merchant key)
- **Zero plaintext leakage**: Never log plaintext card keys, private keys, merchant keys, or passwords in stdout, error messages, or `audit_logs`.

## 2. Anti-Scraping & Anti-Brute-Force
- Order number: `FK` + `YYYYMMDD` + 16 crypto/rand uppercase alphanumeric chars (e.g. `FK202612249A3F...`). Never expose integer order IDs in public endpoints.
- Query password: stored as `bcrypt.GenerateFromPassword` (cost 10).
- Delivery token: `HMAC-SHA256(sessionSecret, orderNo + "|" + expUnix)` base64url encoded, valid for 30 minutes, returned once at `POST /api/v1/orders`.
- IP Sliding Window Rate Limiter:
  - `POST /api/v1/orders`: 10 req / min / IP
  - `POST /api/v1/orders/query`: 15 req / min / IP
  - `POST /api/v1/admin/login`: 10 req / 5 min / IP + account lockout (5 consecutive failures -> 15 min lock)

## 3. Atomic Card Delivery & Idempotency
- On payment confirmation (callback, active query, mock pay, or manual admin delivery):
  - Open SQLite transaction with `BEGIN IMMEDIATE` (acquires reserved write lock immediately, preventing concurrent oversell).
  - Re-read order row `WHERE order_no = ?`.
  - If `status == 'delivered'`, commit and return idempotently (no duplicate cards).
  - Verify `paidAmountFen == order.TotalAmountFen` (strict `int64` fen equality).
  - Select `LIMIT order.Quantity` rows from `card_keys WHERE sku_id = ? AND status = 'available' ORDER BY id ASC`.
  - If `len(rows) < order.Quantity`: mark order `paid` (pending manual restock/deliver) and fire `LowStock` + `OrderPaid` events, return error or paid status cleanly without partial delivery.
  - Update selected `card_keys SET status = 'sold', order_no = ?, sold_at = CURRENT_TIMESTAMP WHERE id IN (...) AND status = 'available'`. Verify `RowsAffected() == order.Quantity`.
  - Update `orders SET status = 'delivered', trade_no = ?, paid_at = COALESCE(paid_at, CURRENT_TIMESTAMP), delivered_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE order_no = ?`.
  - Commit and emit `OrderPaid`, `CardDelivered`, and (if remaining stock <= `low_stock_threshold`) `LowStock` via `events.Notifier`.

## 4. Payment Providers (`internal/payment`)
Interface:
```go
type PaymentProvider interface {
    Name() string
    CreatePayment(ctx context.Context, req CreatePaymentRequest) (*CreatePaymentResult, error)
    VerifyNotify(ctx context.Context, r *http.Request) (*NotifyResult, error)
    QueryPayment(ctx context.Context, orderNo string) (*QueryResult, error)
}
```
1. **Alipay F2F (`alipay_f2f`)**:
   - Endpoint: `https://openapi.alipay.com/gateway.do` (sandbox: `https://openapi-sandbox.dl.alipaydev.com/gateway.do`).
   - Method: `alipay.trade.precreate` (and `alipay.trade.query` for `QueryPayment`).
   - Signing: RSA2 (`SHA256withRSA`, PKCS#1 v1.5) using Go `crypto/rsa` + `crypto/sha256`. Support both PKCS#1 and PKCS#8 private keys, and PEM or raw base64 keys.
   - Notify verification: Exclude `sign` and `sign_type`, sort remaining non-empty params ASCII-ascending, join `k=v&...`, verify RSA2 signature against Alipay public key. Strictly check `app_id`, `trade_status == "TRADE_SUCCESS"`, `out_trade_no`, and `total_amount` converted to fen (`int64`).
2. **Epay (`epay`)**:
   - Supports `submit.php` redirect URL generation and optional `mapi.php` API.
   - Signing: Exclude `sign`, `sign_type`, and empty values; sort keys ASCII-ascending; join `k=v&...` + `merchant_key`; lowercase `MD5`.
   - Notify/Return verification: Constant-time compare signature, strictly verify `pid == config.PID`, `trade_status == "TRADE_SUCCESS"`, `out_trade_no`, and `money` converted to fen (`int64`).
3. **MockPay (`mock`)**:
   - Strictly gated by `FAKA_ENABLE_MOCK_PAY=true` env var AND `mock` enabled in DB.

## 5. Security Headers & XSS
- Middleware injects: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`.
- Frontend renders Markdown with `marked` + `DOMPurify.sanitize(...)`.
