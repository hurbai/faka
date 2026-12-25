-- Faka Auto-Delivery Platform SQLite Schema
-- Pragmas enabled on connection:
--   PRAGMA journal_mode = WAL;
--   PRAGMA foreign_keys = ON;
--   PRAGMA busy_timeout = 5000;
--   PRAGMA synchronous = NORMAL;

CREATE TABLE IF NOT EXISTS admins (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    must_change_password INTEGER NOT NULL DEFAULT 1,
    failed_attempts INTEGER NOT NULL DEFAULT 0,
    locked_until DATETIME,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    description TEXT NOT NULL DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    category_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    summary TEXT NOT NULL DEFAULT '',
    description_md TEXT NOT NULL DEFAULT '',
    cover_tone TEXT NOT NULL DEFAULT 'oat', -- oat | clay | sage | heather
    cover_image TEXT NOT NULL DEFAULT '',
    badge TEXT NOT NULL DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS skus (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    price_fen INTEGER NOT NULL CHECK (price_fen > 0),
    original_price_fen INTEGER NOT NULL DEFAULT 0,
    max_per_order INTEGER NOT NULL DEFAULT 10 CHECK (max_per_order > 0),
    low_stock_threshold INTEGER NOT NULL DEFAULT 5,
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS card_keys (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sku_id INTEGER NOT NULL,
    ciphertext TEXT NOT NULL,       -- AES-256-GCM base64(nonce || ciphertext || tag)
    key_hash TEXT NOT NULL,         -- HMAC-SHA256(sku_id + ":" + plaintext) for dedup without storing plaintext
    status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'locked', 'sold', 'void')),
    order_no TEXT,
    batch_note TEXT NOT NULL DEFAULT '',
    sold_at DATETIME,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (sku_id) REFERENCES skus(id) ON DELETE CASCADE,
    UNIQUE (sku_id, key_hash)
);

CREATE INDEX IF NOT EXISTS idx_card_keys_sku_status ON card_keys(sku_id, status);
CREATE INDEX IF NOT EXISTS idx_card_keys_order_no ON card_keys(order_no);

CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_no TEXT NOT NULL UNIQUE,  -- FK + YYYYMMDD + 16 crypto-random uppercase hex/alnum
    product_id INTEGER NOT NULL,
    sku_id INTEGER NOT NULL,
    product_name TEXT NOT NULL,
    sku_name TEXT NOT NULL,
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    unit_price_fen INTEGER NOT NULL CHECK (unit_price_fen > 0),
    fee_amount_fen INTEGER NOT NULL DEFAULT 0,
    total_amount_fen INTEGER NOT NULL CHECK (total_amount_fen > 0),
    buyer_email TEXT NOT NULL,
    query_pwd_hash TEXT NOT NULL,   -- salted hash (scrypt/argon2/bcrypt) of buyer query password
    query_pwd_ciphertext TEXT NOT NULL DEFAULT '', -- AES-256-GCM encrypted query password for admin support
    pay_channel TEXT NOT NULL,      -- alipay_f2f | epay_alipay | epay_wxpay | epay_qqpay | mock
    pay_provider TEXT NOT NULL,     -- alipay_f2f | epay | mock
    trade_no TEXT NOT NULL DEFAULT '',
    pay_url TEXT NOT NULL DEFAULT '',
    qr_code TEXT NOT NULL DEFAULT '',
    crypto_amount TEXT NOT NULL DEFAULT '',
    crypto_currency TEXT NOT NULL DEFAULT '',
    crypto_network TEXT NOT NULL DEFAULT '',
    crypto_address TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'delivered', 'expired', 'closed', 'refunded')),
    client_ip TEXT NOT NULL DEFAULT '',
    expires_at DATETIME NOT NULL,
    paid_at DATETIME,
    delivered_at DATETIME,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE RESTRICT,
    FOREIGN KEY (sku_id) REFERENCES skus(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_orders_email ON orders(buyer_email);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders(created_at DESC);

CREATE TABLE IF NOT EXISTS payment_configs (
    provider TEXT PRIMARY KEY,      -- alipay_f2f | epay | mock
    display_name TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 0,
    config_json TEXT NOT NULL DEFAULT '{}',      -- non-secret public fields
    secrets_ciphertext TEXT NOT NULL DEFAULT '', -- AES-256-GCM encrypted JSON of secret fields
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS site_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor TEXT NOT NULL,            -- admin username or 'system' / 'payment-callback'
    action TEXT NOT NULL,           -- login_success, login_failed, card_import, card_view, card_void, card_purge, order_manual_deliver, payment_config_update, payment_verify_failed, theme_update, settings_update, backup_download, password_change
    target TEXT NOT NULL DEFAULT '',
    detail TEXT NOT NULL DEFAULT '', -- NEVER contains plaintext card keys, private keys, or passwords
    ip TEXT NOT NULL DEFAULT '',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at DESC);
