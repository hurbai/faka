package repository

import (
	"context"
	"database/sql"
	"fmt"
	"os"
	"path/filepath"

	_ "modernc.org/sqlite"
)

const schemaSQL = `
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
    delivery_note TEXT NOT NULL DEFAULT '',
    delivery_type TEXT NOT NULL DEFAULT 'auto',
    manual_note_prompt TEXT NOT NULL DEFAULT '',
    manual_paid_note TEXT NOT NULL DEFAULT '',
    stock_display_mode TEXT NOT NULL DEFAULT 'exact',
    seo_keywords TEXT NOT NULL DEFAULT '',
    seo_description TEXT NOT NULL DEFAULT '',
    cover_tone TEXT NOT NULL DEFAULT 'oat',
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
    ciphertext TEXT NOT NULL,
    key_hash TEXT NOT NULL,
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
    order_no TEXT NOT NULL UNIQUE,
    product_id INTEGER NOT NULL,
    sku_id INTEGER NOT NULL,
    product_name TEXT NOT NULL,
    sku_name TEXT NOT NULL,
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    unit_price_fen INTEGER NOT NULL CHECK (unit_price_fen > 0),
    fee_amount_fen INTEGER NOT NULL DEFAULT 0,
    total_amount_fen INTEGER NOT NULL CHECK (total_amount_fen > 0),
    buyer_email TEXT NOT NULL,
    query_pwd_hash TEXT NOT NULL,
    query_pwd_ciphertext TEXT NOT NULL DEFAULT '',
    pay_channel TEXT NOT NULL,
    pay_provider TEXT NOT NULL,
    trade_no TEXT NOT NULL DEFAULT '',
    pay_url TEXT NOT NULL DEFAULT '',
    qr_code TEXT NOT NULL DEFAULT '',
    crypto_amount TEXT NOT NULL DEFAULT '',
    crypto_currency TEXT NOT NULL DEFAULT '',
    crypto_network TEXT NOT NULL DEFAULT '',
    crypto_address TEXT NOT NULL DEFAULT '',
    delivery_type TEXT NOT NULL DEFAULT 'auto',
    buyer_note_ciphertext TEXT NOT NULL DEFAULT '',
    delivery_content_ciphertext TEXT NOT NULL DEFAULT '',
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
CREATE INDEX IF NOT EXISTS idx_orders_provider_trade_no ON orders(pay_provider, trade_no);

CREATE TABLE IF NOT EXISTS payment_configs (
    provider TEXT PRIMARY KEY,
    display_name TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 0,
    config_json TEXT NOT NULL DEFAULT '{}',
    secrets_ciphertext TEXT NOT NULL DEFAULT '',
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS site_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor TEXT NOT NULL,
    action TEXT NOT NULL,
    target TEXT NOT NULL DEFAULT '',
    detail TEXT NOT NULL DEFAULT '',
    ip TEXT NOT NULL DEFAULT '',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at DESC);
`

// OpenDB opens the SQLite database with WAL mode, strict foreign keys, busy timeout,
// single open connection for write safety, and runs schema auto-migration.
func OpenDB(dbPath string) (*sql.DB, error) {
	if dbPath != ":memory:" {
		dir := filepath.Dir(dbPath)
		if dir != "" && dir != "." {
			if err := os.MkdirAll(dir, 0o755); err != nil {
				return nil, fmt.Errorf("create db dir: %w", err)
			}
		}
	}

	db, err := sql.Open("sqlite", dbPath)
	if err != nil {
		return nil, fmt.Errorf("open sqlite: %w", err)
	}

	// SQLite write safety with WAL: keep a single connection so PRAGMAs and BEGIN IMMEDIATE serialize cleanly.
	db.SetMaxOpenConns(1)
	db.SetMaxIdleConns(1)

	pragmas := []string{
		"PRAGMA journal_mode = WAL;",
		"PRAGMA foreign_keys = ON;",
		"PRAGMA busy_timeout = 5000;",
		"PRAGMA synchronous = NORMAL;",
	}
	for _, p := range pragmas {
		if _, err := db.Exec(p); err != nil {
			_ = db.Close()
			return nil, fmt.Errorf("exec pragma %q: %w", p, err)
		}
	}

	if _, err := db.Exec(schemaSQL); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("auto-migrate schema: %w", err)
	}

	if err := migrateAddColumnIfMissing(db, "orders", "query_pwd_ciphertext", "TEXT NOT NULL DEFAULT ''"); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("migrate orders.query_pwd_ciphertext: %w", err)
	}

	if err := migrateAddColumnIfMissing(db, "products", "cover_image", "TEXT NOT NULL DEFAULT ''"); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("migrate products.cover_image: %w", err)
	}

	if err := migrateAddColumnIfMissing(db, "products", "delivery_note", "TEXT NOT NULL DEFAULT ''"); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("migrate products.delivery_note: %w", err)
	}

	if err := migrateAddColumnIfMissing(db, "products", "stock_display_mode", "TEXT NOT NULL DEFAULT 'exact'"); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("migrate products.stock_display_mode: %w", err)
	}

	if err := migrateAddColumnIfMissing(db, "products", "delivery_type", "TEXT NOT NULL DEFAULT 'auto'"); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("migrate products.delivery_type: %w", err)
	}

	if err := migrateAddColumnIfMissing(db, "products", "manual_note_prompt", "TEXT NOT NULL DEFAULT ''"); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("migrate products.manual_note_prompt: %w", err)
	}

	if err := migrateAddColumnIfMissing(db, "products", "manual_paid_note", "TEXT NOT NULL DEFAULT ''"); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("migrate products.manual_paid_note: %w", err)
	}

	for _, col := range []string{"seo_keywords", "seo_description"} {
		if err := migrateAddColumnIfMissing(db, "products", col, "TEXT NOT NULL DEFAULT ''"); err != nil {
			_ = db.Close()
			return nil, fmt.Errorf("migrate products.%s: %w", col, err)
		}
	}

	if err := migrateAddColumnIfMissing(db, "orders", "delivery_type", "TEXT NOT NULL DEFAULT 'auto'"); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("migrate orders.delivery_type: %w", err)
	}

	if err := migrateAddColumnIfMissing(db, "orders", "buyer_note_ciphertext", "TEXT NOT NULL DEFAULT ''"); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("migrate orders.buyer_note_ciphertext: %w", err)
	}

	if err := migrateAddColumnIfMissing(db, "orders", "delivery_content_ciphertext", "TEXT NOT NULL DEFAULT ''"); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("migrate orders.delivery_content_ciphertext: %w", err)
	}

	for _, col := range []string{"crypto_amount", "crypto_currency", "crypto_network", "crypto_address"} {
		if err := migrateAddColumnIfMissing(db, "orders", col, "TEXT NOT NULL DEFAULT ''"); err != nil {
			_ = db.Close()
			return nil, fmt.Errorf("migrate orders.%s: %w", col, err)
		}
	}

	if err := migrateAddColumnIfMissing(db, "orders", "fee_amount_fen", "INTEGER NOT NULL DEFAULT 0"); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("migrate orders.fee_amount_fen: %w", err)
	}

	return db, nil
}

func migrateAddColumnIfMissing(db *sql.DB, table, column, colDef string) error {
	rows, err := db.Query(fmt.Sprintf("PRAGMA table_info(%s)", table))
	if err != nil {
		return err
	}
	defer rows.Close()

	for rows.Next() {
		var cid int
		var name, ctype string
		var notnull, pk int
		var dflt sql.NullString
		if err := rows.Scan(&cid, &name, &ctype, &notnull, &dflt, &pk); err != nil {
			return err
		}
		if name == column {
			return nil
		}
	}
	if err := rows.Err(); err != nil {
		return err
	}
	_, err = db.Exec(fmt.Sprintf("ALTER TABLE %s ADD COLUMN %s %s", table, column, colDef))
	return err
}

// Backup writes a consistent snapshot of the SQLite database to destPath using VACUUM INTO.
func (r *Repository) Backup(ctx context.Context, destPath string) error {
	_, err := r.db.ExecContext(ctx, "VACUUM INTO ?", destPath)
	return err
}
