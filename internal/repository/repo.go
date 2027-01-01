package repository

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"
)

var (
	ErrNotFound          = errors.New("record not found")
	ErrAmountMismatch    = errors.New("paid amount does not match order total")
	ErrOrderNotPayable   = errors.New("order is not in a payable state")
	ErrInsufficientStock = errors.New("insufficient available card stock")
	ErrDuplicateTradeNo  = errors.New("payment trade_no already used by another order")
)

type Repository struct {
	db *sql.DB
}

func New(db *sql.DB) *Repository {
	return &Repository{db: db}
}

func (r *Repository) DB() *sql.DB {
	return r.db
}

// ---------- Admins ----------

func (r *Repository) GetAdminByUsername(ctx context.Context, username string) (*Admin, error) {
	var a Admin
	var mustChange int
	var lockedUntil sql.NullTime
	err := r.db.QueryRowContext(ctx,
		`SELECT id, username, password_hash, must_change_password, failed_attempts, locked_until, created_at, updated_at
		 FROM admins WHERE username = ?`, username,
	).Scan(&a.ID, &a.Username, &a.PasswordHash, &mustChange, &a.FailedAttempts, &lockedUntil, &a.CreatedAt, &a.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	a.MustChangePassword = mustChange == 1
	if lockedUntil.Valid {
		t := lockedUntil.Time
		a.LockedUntil = &t
	}
	return &a, nil
}

func (r *Repository) UpdateAdminLoginFailure(ctx context.Context, id int64, failedAttempts int, lockedUntil *time.Time) error {
	var lu any
	if lockedUntil != nil {
		lu = *lockedUntil
	}
	_, err := r.db.ExecContext(ctx,
		`UPDATE admins SET failed_attempts = ?, locked_until = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
		failedAttempts, lu, id,
	)
	return err
}

func (r *Repository) ResetAdminLoginFailures(ctx context.Context, id int64) error {
	_, err := r.db.ExecContext(ctx,
		`UPDATE admins SET failed_attempts = 0, locked_until = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, id,
	)
	return err
}

func (r *Repository) UpdateAdminPassword(ctx context.Context, username, newHash string) error {
	_, err := r.db.ExecContext(ctx,
		`UPDATE admins SET password_hash = ?, must_change_password = 0, updated_at = CURRENT_TIMESTAMP WHERE username = ?`,
		newHash, username,
	)
	return err
}

// ---------- Site Settings ----------

func (r *Repository) GetAllSettings(ctx context.Context) (map[string]string, error) {
	rows, err := r.db.QueryContext(ctx, `SELECT key, value FROM site_settings`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	res := make(map[string]string)
	for rows.Next() {
		var k, v string
		if err := rows.Scan(&k, &v); err != nil {
			return nil, err
		}
		res[k] = v
	}
	return res, rows.Err()
}

func (r *Repository) SetSettings(ctx context.Context, kv map[string]string) error {
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	stmt, err := tx.PrepareContext(ctx,
		`INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)
		 ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP`)
	if err != nil {
		return err
	}
	defer stmt.Close()

	for k, v := range kv {
		if _, err := stmt.ExecContext(ctx, k, v); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// ---------- Categories ----------

func (r *Repository) ListCategories(ctx context.Context, activeOnly bool) ([]Category, error) {
	query := `
		SELECT c.id, c.name, c.slug, c.description, c.sort_order, c.is_active,
		       (SELECT COUNT(1) FROM products p WHERE p.category_id = c.id AND (? = 0 OR p.is_active = 1)) AS product_count,
		       c.created_at, c.updated_at
		FROM categories c`
	activeFlag := 0
	if activeOnly {
		query += ` WHERE c.is_active = 1`
		activeFlag = 1
	}
	query += ` ORDER BY c.sort_order ASC, c.id ASC`

	rows, err := r.db.QueryContext(ctx, query, activeFlag)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	list := make([]Category, 0)
	for rows.Next() {
		var c Category
		var isActive int
		if err := rows.Scan(&c.ID, &c.Name, &c.Slug, &c.Description, &c.SortOrder, &isActive, &c.ProductCount, &c.CreatedAt, &c.UpdatedAt); err != nil {
			return nil, err
		}
		c.IsActive = isActive == 1
		list = append(list, c)
	}
	return list, rows.Err()
}

func (r *Repository) CreateCategory(ctx context.Context, c *Category) error {
	res, err := r.db.ExecContext(ctx,
		`INSERT INTO categories (name, slug, description, sort_order, is_active) VALUES (?, ?, ?, ?, ?)`,
		c.Name, c.Slug, c.Description, c.SortOrder, boolToInt(c.IsActive),
	)
	if err != nil {
		return err
	}
	c.ID, _ = res.LastInsertId()
	return nil
}

func (r *Repository) UpdateCategory(ctx context.Context, c *Category) error {
	res, err := r.db.ExecContext(ctx,
		`UPDATE categories SET name = ?, slug = ?, description = ?, sort_order = ?, is_active = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
		c.Name, c.Slug, c.Description, c.SortOrder, boolToInt(c.IsActive), c.ID,
	)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

func (r *Repository) DeleteCategory(ctx context.Context, id int64) error {
	res, err := r.db.ExecContext(ctx, `DELETE FROM categories WHERE id = ?`, id)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

// ---------- Products & SKUs ----------

func (r *Repository) ListProducts(ctx context.Context, activeOnly bool, categoryID int64, search string) ([]Product, error) {
	var where []string
	var args []any
	if activeOnly {
		where = append(where, "p.is_active = 1 AND c.is_active = 1")
	}
	if categoryID > 0 {
		where = append(where, "p.category_id = ?")
		args = append(args, categoryID)
	}
	if s := strings.TrimSpace(search); s != "" {
		like := "%" + s + "%"
		where = append(where, "(p.name LIKE ? OR p.summary LIKE ?)")
		args = append(args, like, like)
	}

	query := `
		SELECT p.id, p.category_id, c.name, p.name, p.slug, p.summary, p.description_md, p.delivery_note,
		       p.delivery_type, p.manual_note_prompt, p.manual_paid_note, p.stock_display_mode, p.seo_keywords, p.seo_description,
		       p.cover_tone, p.cover_image, p.badge, p.sort_order, p.is_active, p.created_at, p.updated_at
		FROM products p
		JOIN categories c ON c.id = p.category_id`
	if len(where) > 0 {
		query += " WHERE " + strings.Join(where, " AND ")
	}
	query += " ORDER BY p.sort_order ASC, p.id ASC"

	rows, err := r.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	products := make([]Product, 0)
	prodIdx := make(map[int64]int)
	for rows.Next() {
		var p Product
		var isActive int
		if err := rows.Scan(&p.ID, &p.CategoryID, &p.CategoryName, &p.Name, &p.Slug, &p.Summary, &p.DescriptionMD, &p.DeliveryNote,
			&p.DeliveryType, &p.ManualNotePrompt, &p.ManualPaidNote, &p.StockDisplayMode, &p.SEOKeywords, &p.SEODescription,
			&p.CoverTone, &p.CoverImage, &p.Badge, &p.SortOrder, &isActive, &p.CreatedAt, &p.UpdatedAt); err != nil {
			return nil, err
		}
		p.DeliveryType = NormalizeDeliveryType(p.DeliveryType)
		p.StockDisplayMode = NormalizeStockDisplayMode(p.StockDisplayMode)
		if activeOnly {
			// Strictly hide post-payment instructions from public catalog APIs & SSR
			p.DeliveryNote = ""
			p.ManualPaidNote = ""
		}
		p.IsActive = isActive == 1
		p.SKUs = make([]SKU, 0)
		prodIdx[p.ID] = len(products)
		products = append(products, p)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if len(products) == 0 {
		return products, nil
	}

	skuQuery := `
		SELECT s.id, s.product_id, s.name, s.price_fen, s.original_price_fen, s.max_per_order,
		       s.low_stock_threshold, s.sort_order, s.is_active,
		       (SELECT COUNT(1) FROM card_keys ck WHERE ck.sku_id = s.id AND ck.status = 'available') AS stock,
		       s.created_at, s.updated_at
		FROM skus s`
	if activeOnly {
		skuQuery += " WHERE s.is_active = 1"
	}
	skuQuery += " ORDER BY s.sort_order ASC, s.id ASC"

	sRows, err := r.db.QueryContext(ctx, skuQuery)
	if err != nil {
		return nil, err
	}
	defer sRows.Close()

	prodRealTotalStock := make(map[int64]int)
	for sRows.Next() {
		var s SKU
		var isActive int
		if err := sRows.Scan(&s.ID, &s.ProductID, &s.Name, &s.PriceFen, &s.OriginalPriceFen, &s.MaxPerOrder,
			&s.LowStockThreshold, &s.SortOrder, &isActive, &s.Stock, &s.CreatedAt, &s.UpdatedAt); err != nil {
			return nil, err
		}
		s.IsActive = isActive == 1
		if idx, ok := prodIdx[s.ProductID]; ok {
			if products[idx].DeliveryType == "manual" && s.IsActive {
				s.StockLevel = "high"
				prodRealTotalStock[s.ProductID] += 100
				if activeOnly {
					s.Stock = maskPublicSKUStock(s.MaxPerOrder)
				}
			} else {
				s.StockLevel = computeStockLevel(s.Stock)
				if s.Stock > 0 {
					prodRealTotalStock[s.ProductID] += s.Stock
				}
				if activeOnly && products[idx].StockDisplayMode != "exact" && s.Stock > 0 {
					s.Stock = maskPublicSKUStock(s.MaxPerOrder)
				}
			}
			products[idx].SKUs = append(products[idx].SKUs, s)
		}
	}
	for i := range products {
		products[i].StockLevel = computeStockLevel(prodRealTotalStock[products[i].ID])
	}
	return products, sRows.Err()
}

func (r *Repository) GetProductBySlug(ctx context.Context, slug string, activeOnly bool) (*Product, error) {
	query := `
		SELECT p.id, p.category_id, c.name, p.name, p.slug, p.summary, p.description_md, p.delivery_note,
		       p.delivery_type, p.manual_note_prompt, p.manual_paid_note, p.stock_display_mode, p.seo_keywords, p.seo_description,
		       p.cover_tone, p.cover_image, p.badge, p.sort_order, p.is_active, p.created_at, p.updated_at
		FROM products p
		JOIN categories c ON c.id = p.category_id
		WHERE p.slug = ?`
	if activeOnly {
		query += " AND p.is_active = 1 AND c.is_active = 1"
	}

	var p Product
	var isActive int
	err := r.db.QueryRowContext(ctx, query, slug).Scan(
		&p.ID, &p.CategoryID, &p.CategoryName, &p.Name, &p.Slug, &p.Summary, &p.DescriptionMD, &p.DeliveryNote,
		&p.DeliveryType, &p.ManualNotePrompt, &p.ManualPaidNote, &p.StockDisplayMode, &p.SEOKeywords, &p.SEODescription,
		&p.CoverTone, &p.CoverImage, &p.Badge, &p.SortOrder, &isActive, &p.CreatedAt, &p.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	p.DeliveryType = NormalizeDeliveryType(p.DeliveryType)
	p.StockDisplayMode = NormalizeStockDisplayMode(p.StockDisplayMode)
	if activeOnly {
		// Strictly hide post-payment instructions from public product detail API & SSR
		p.DeliveryNote = ""
		p.ManualPaidNote = ""
	}
	p.IsActive = isActive == 1
	p.SKUs = make([]SKU, 0)

	skuQuery := `
		SELECT s.id, s.product_id, s.name, s.price_fen, s.original_price_fen, s.max_per_order,
		       s.low_stock_threshold, s.sort_order, s.is_active,
		       (SELECT COUNT(1) FROM card_keys ck WHERE ck.sku_id = s.id AND ck.status = 'available') AS stock,
		       s.created_at, s.updated_at
		FROM skus s
		WHERE s.product_id = ?`
	if activeOnly {
		skuQuery += " AND s.is_active = 1"
	}
	skuQuery += " ORDER BY s.sort_order ASC, s.id ASC"

	rows, err := r.db.QueryContext(ctx, skuQuery, p.ID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	realTotalStock := 0
	for rows.Next() {
		var s SKU
		var active int
		if err := rows.Scan(&s.ID, &s.ProductID, &s.Name, &s.PriceFen, &s.OriginalPriceFen, &s.MaxPerOrder,
			&s.LowStockThreshold, &s.SortOrder, &active, &s.Stock, &s.CreatedAt, &s.UpdatedAt); err != nil {
			return nil, err
		}
		s.IsActive = active == 1
		if p.DeliveryType == "manual" && s.IsActive {
			s.StockLevel = "high"
			realTotalStock += 100
			if activeOnly {
				s.Stock = maskPublicSKUStock(s.MaxPerOrder)
			}
		} else {
			s.StockLevel = computeStockLevel(s.Stock)
			if s.Stock > 0 {
				realTotalStock += s.Stock
			}
			if activeOnly && p.StockDisplayMode != "exact" && s.Stock > 0 {
				s.Stock = maskPublicSKUStock(s.MaxPerOrder)
			}
		}
		p.SKUs = append(p.SKUs, s)
	}
	p.StockLevel = computeStockLevel(realTotalStock)
	return &p, rows.Err()
}

func computeStockLevel(stock int) string {
	if stock <= 0 {
		return "out"
	}
	if stock > 10 {
		return "high"
	}
	return "low"
}

// NormalizeDeliveryType returns a valid product/order delivery type ("auto" | "manual").
func NormalizeDeliveryType(mode string) string {
	if strings.EqualFold(strings.TrimSpace(mode), "manual") {
		return "manual"
	}
	return "auto"
}

// NormalizeStockDisplayMode returns a valid stock display mode ("exact" | "status" | "hidden").
func NormalizeStockDisplayMode(mode string) string {
	switch strings.ToLower(strings.TrimSpace(mode)) {
	case "status", "hidden":
		return strings.ToLower(strings.TrimSpace(mode))
	default:
		return "exact"
	}
}

func maskPublicSKUStock(maxPerOrder int) int {
	if maxPerOrder > 0 {
		return maxPerOrder
	}
	return 10
}

func (r *Repository) GetSKUWithProduct(ctx context.Context, skuID int64) (*SKU, *Product, error) {
	var s SKU
	var p Product
	var sActive, pActive, cActive int
	err := r.db.QueryRowContext(ctx, `
		SELECT s.id, s.product_id, s.name, s.price_fen, s.original_price_fen, s.max_per_order,
		       s.low_stock_threshold, s.sort_order, s.is_active,
		       (SELECT COUNT(1) FROM card_keys ck WHERE ck.sku_id = s.id AND ck.status = 'available') AS stock,
		       p.id, p.category_id, p.name, p.slug, p.delivery_type, p.is_active, c.is_active
		FROM skus s
		JOIN products p ON p.id = s.product_id
		JOIN categories c ON c.id = p.category_id
		WHERE s.id = ?`, skuID,
	).Scan(&s.ID, &s.ProductID, &s.Name, &s.PriceFen, &s.OriginalPriceFen, &s.MaxPerOrder,
		&s.LowStockThreshold, &s.SortOrder, &sActive, &s.Stock,
		&p.ID, &p.CategoryID, &p.Name, &p.Slug, &p.DeliveryType, &pActive, &cActive)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil, ErrNotFound
	}
	if err != nil {
		return nil, nil, err
	}
	s.IsActive = sActive == 1
	p.DeliveryType = NormalizeDeliveryType(p.DeliveryType)
	p.IsActive = pActive == 1
	p.CategoryActive = cActive == 1
	return &s, &p, nil
}

func (r *Repository) GetProductDeliveryNote(ctx context.Context, productID int64) (string, error) {
	var note string
	err := r.db.QueryRowContext(ctx, `SELECT delivery_note FROM products WHERE id = ?`, productID).Scan(&note)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	if err != nil {
		return "", err
	}
	return strings.TrimSpace(note), nil
}

func (r *Repository) GetProductManualPaidNote(ctx context.Context, productID int64) (string, error) {
	var note string
	err := r.db.QueryRowContext(ctx, `SELECT manual_paid_note FROM products WHERE id = ?`, productID).Scan(&note)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	if err != nil {
		return "", err
	}
	return strings.TrimSpace(note), nil
}

func (r *Repository) CreateProduct(ctx context.Context, p *Product) error {
	p.DeliveryType = NormalizeDeliveryType(p.DeliveryType)
	p.StockDisplayMode = NormalizeStockDisplayMode(p.StockDisplayMode)
	res, err := r.db.ExecContext(ctx,
		`INSERT INTO products (category_id, name, slug, summary, description_md, delivery_note, delivery_type, manual_note_prompt, manual_paid_note, stock_display_mode, seo_keywords, seo_description, cover_tone, cover_image, badge, sort_order, is_active)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		p.CategoryID, p.Name, p.Slug, p.Summary, p.DescriptionMD, p.DeliveryNote, p.DeliveryType, p.ManualNotePrompt, p.ManualPaidNote, p.StockDisplayMode, p.SEOKeywords, p.SEODescription, p.CoverTone, p.CoverImage, p.Badge, p.SortOrder, boolToInt(p.IsActive),
	)
	if err != nil {
		return err
	}
	p.ID, _ = res.LastInsertId()
	return nil
}

func (r *Repository) UpdateProduct(ctx context.Context, p *Product) error {
	p.DeliveryType = NormalizeDeliveryType(p.DeliveryType)
	p.StockDisplayMode = NormalizeStockDisplayMode(p.StockDisplayMode)
	res, err := r.db.ExecContext(ctx,
		`UPDATE products SET category_id = ?, name = ?, slug = ?, summary = ?, description_md = ?, delivery_note = ?,
		 delivery_type = ?, manual_note_prompt = ?, manual_paid_note = ?, stock_display_mode = ?, seo_keywords = ?, seo_description = ?,
		 cover_tone = ?, cover_image = ?, badge = ?, sort_order = ?, is_active = ?, updated_at = CURRENT_TIMESTAMP
		 WHERE id = ?`,
		p.CategoryID, p.Name, p.Slug, p.Summary, p.DescriptionMD, p.DeliveryNote,
		p.DeliveryType, p.ManualNotePrompt, p.ManualPaidNote, p.StockDisplayMode, p.SEOKeywords, p.SEODescription,
		p.CoverTone, p.CoverImage, p.Badge, p.SortOrder, boolToInt(p.IsActive), p.ID,
	)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

func (r *Repository) DeleteProduct(ctx context.Context, id int64) error {
	res, err := r.db.ExecContext(ctx, `DELETE FROM products WHERE id = ?`, id)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

func (r *Repository) CreateSKU(ctx context.Context, s *SKU) error {
	res, err := r.db.ExecContext(ctx,
		`INSERT INTO skus (product_id, name, price_fen, original_price_fen, max_per_order, low_stock_threshold, sort_order, is_active)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		s.ProductID, s.Name, s.PriceFen, s.OriginalPriceFen, s.MaxPerOrder, s.LowStockThreshold, s.SortOrder, boolToInt(s.IsActive),
	)
	if err != nil {
		return err
	}
	s.ID, _ = res.LastInsertId()
	return nil
}

func (r *Repository) UpdateSKU(ctx context.Context, s *SKU) error {
	res, err := r.db.ExecContext(ctx,
		`UPDATE skus SET name = ?, price_fen = ?, original_price_fen = ?, max_per_order = ?,
		 low_stock_threshold = ?, sort_order = ?, is_active = ?, updated_at = CURRENT_TIMESTAMP
		 WHERE id = ?`,
		s.Name, s.PriceFen, s.OriginalPriceFen, s.MaxPerOrder, s.LowStockThreshold, s.SortOrder, boolToInt(s.IsActive), s.ID,
	)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

func (r *Repository) DeleteSKU(ctx context.Context, id int64) error {
	res, err := r.db.ExecContext(ctx, `DELETE FROM skus WHERE id = ?`, id)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

// ---------- Card Keys ----------

func (r *Repository) ImportCards(ctx context.Context, skuID int64, items []struct{ Ciphertext, KeyHash string }, batchNote string) (imported int, dupIndices []int, err error) {
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return 0, nil, err
	}
	defer func() { _ = tx.Rollback() }()

	stmt, err := tx.PrepareContext(ctx,
		`INSERT OR IGNORE INTO card_keys (sku_id, ciphertext, key_hash, status, batch_note) VALUES (?, ?, ?, 'available', ?)`)
	if err != nil {
		return 0, nil, err
	}
	defer stmt.Close()

	for idx, item := range items {
		res, err := stmt.ExecContext(ctx, skuID, item.Ciphertext, item.KeyHash, batchNote)
		if err != nil {
			return 0, nil, err
		}
		n, _ := res.RowsAffected()
		if n > 0 {
			imported++
		} else {
			dupIndices = append(dupIndices, idx)
		}
	}
	if err := tx.Commit(); err != nil {
		return 0, nil, err
	}
	return imported, dupIndices, nil
}

func (r *Repository) ListCards(ctx context.Context, skuID int64, status, q string, page, pageSize int) ([]CardKey, int, error) {
	var where []string
	var args []any
	if skuID > 0 {
		where = append(where, "ck.sku_id = ?")
		args = append(args, skuID)
	}
	if status != "" {
		where = append(where, "ck.status = ?")
		args = append(args, status)
	}
	if trimmed := strings.TrimSpace(q); trimmed != "" {
		like := "%" + trimmed + "%"
		idStr := strings.TrimPrefix(trimmed, "#")
		if id, err := strconv.ParseInt(idStr, 10, 64); err == nil && id > 0 {
			where = append(where, "(COALESCE(ck.order_no, '') LIKE ? OR ck.batch_note LIKE ? OR p.name LIKE ? OR s.name LIKE ? OR ck.id = ?)")
			args = append(args, like, like, like, like, id)
		} else {
			where = append(where, "(COALESCE(ck.order_no, '') LIKE ? OR ck.batch_note LIKE ? OR p.name LIKE ? OR s.name LIKE ?)")
			args = append(args, like, like, like, like)
		}
	}
	whereClause := ""
	if len(where) > 0 {
		whereClause = " WHERE " + strings.Join(where, " AND ")
	}

	const fromJoins = `
		FROM card_keys ck
		JOIN skus s ON s.id = ck.sku_id
		JOIN products p ON p.id = s.product_id`

	var total int
	if err := r.db.QueryRowContext(ctx, "SELECT COUNT(1)"+fromJoins+whereClause, args...).Scan(&total); err != nil {
		return nil, 0, err
	}

	offset := (page - 1) * pageSize
	query := `
		SELECT ck.id, ck.sku_id, s.name, p.name, ck.ciphertext, ck.status, COALESCE(ck.order_no, ''),
		       ck.batch_note, ck.sold_at, ck.created_at` + fromJoins + whereClause + `
		ORDER BY ck.id DESC LIMIT ? OFFSET ?`
	args = append(args, pageSize, offset)

	rows, err := r.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	list := make([]CardKey, 0)
	for rows.Next() {
		var ck CardKey
		var soldAt sql.NullTime
		if err := rows.Scan(&ck.ID, &ck.SKUID, &ck.SKUName, &ck.ProductName, &ck.Ciphertext,
			&ck.Status, &ck.OrderNo, &ck.BatchNote, &soldAt, &ck.CreatedAt); err != nil {
			return nil, 0, err
		}
		if soldAt.Valid {
			t := soldAt.Time
			ck.SoldAt = &t
		}
		list = append(list, ck)
	}
	return list, total, rows.Err()
}

// ListAllCardsForFilter returns all cards matching skuID and status ordered by ID desc,
// used for in-memory decrypted card-key substring search without storing plaintext in SQLite.
func (r *Repository) ListAllCardsForFilter(ctx context.Context, skuID int64, status string) ([]CardKey, error) {
	var where []string
	var args []any
	if skuID > 0 {
		where = append(where, "ck.sku_id = ?")
		args = append(args, skuID)
	}
	if status != "" {
		where = append(where, "ck.status = ?")
		args = append(args, status)
	}
	whereClause := ""
	if len(where) > 0 {
		whereClause = " WHERE " + strings.Join(where, " AND ")
	}

	query := `
		SELECT ck.id, ck.sku_id, s.name, p.name, ck.ciphertext, ck.status, COALESCE(ck.order_no, ''),
		       ck.batch_note, ck.sold_at, ck.created_at
		FROM card_keys ck
		JOIN skus s ON s.id = ck.sku_id
		JOIN products p ON p.id = s.product_id` + whereClause + `
		ORDER BY ck.id DESC`

	rows, err := r.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	list := make([]CardKey, 0)
	for rows.Next() {
		var ck CardKey
		var soldAt sql.NullTime
		if err := rows.Scan(&ck.ID, &ck.SKUID, &ck.SKUName, &ck.ProductName, &ck.Ciphertext,
			&ck.Status, &ck.OrderNo, &ck.BatchNote, &soldAt, &ck.CreatedAt); err != nil {
			return nil, err
		}
		if soldAt.Valid {
			t := soldAt.Time
			ck.SoldAt = &t
		}
		list = append(list, ck)
	}
	return list, rows.Err()
}

func (r *Repository) GetCardByID(ctx context.Context, id int64) (*CardKey, error) {
	var ck CardKey
	var soldAt sql.NullTime
	err := r.db.QueryRowContext(ctx,
		`SELECT id, sku_id, ciphertext, status, COALESCE(order_no, ''), batch_note, sold_at, created_at
		 FROM card_keys WHERE id = ?`, id,
	).Scan(&ck.ID, &ck.SKUID, &ck.Ciphertext, &ck.Status, &ck.OrderNo, &ck.BatchNote, &soldAt, &ck.CreatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	if soldAt.Valid {
		t := soldAt.Time
		ck.SoldAt = &t
	}
	return &ck, nil
}

func (r *Repository) GetCardsByOrderNo(ctx context.Context, orderNo string) ([]CardKey, error) {
	rows, err := r.db.QueryContext(ctx,
		`SELECT id, sku_id, ciphertext, status, COALESCE(order_no, ''), batch_note, sold_at, created_at
		 FROM card_keys WHERE order_no = ? AND status = 'sold' ORDER BY id ASC`, orderNo,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	list := make([]CardKey, 0)
	for rows.Next() {
		var ck CardKey
		var soldAt sql.NullTime
		if err := rows.Scan(&ck.ID, &ck.SKUID, &ck.Ciphertext, &ck.Status, &ck.OrderNo, &ck.BatchNote, &soldAt, &ck.CreatedAt); err != nil {
			return nil, err
		}
		if soldAt.Valid {
			t := soldAt.Time
			ck.SoldAt = &t
		}
		list = append(list, ck)
	}
	return list, rows.Err()
}

func (r *Repository) VoidCard(ctx context.Context, id int64) error {
	res, err := r.db.ExecContext(ctx,
		`UPDATE card_keys SET status = 'void' WHERE id = ? AND status = 'available'`, id,
	)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

func (r *Repository) PurgeCards(ctx context.Context, skuID int64, status string) (int64, error) {
	if status != "void" && status != "sold" {
		return 0, errors.New("only void or sold cards can be purged")
	}
	query := `DELETE FROM card_keys WHERE status = ?`
	args := []any{status}
	if skuID > 0 {
		query += ` AND sku_id = ?`
		args = append(args, skuID)
	}
	res, err := r.db.ExecContext(ctx, query, args...)
	if err != nil {
		return 0, err
	}
	return res.RowsAffected()
}

// ---------- Orders ----------

func (r *Repository) CreateOrder(ctx context.Context, o *Order) error {
	o.DeliveryType = NormalizeDeliveryType(o.DeliveryType)
	res, err := r.db.ExecContext(ctx, `
		INSERT INTO orders (
			order_no, product_id, sku_id, product_name, sku_name,
			quantity, unit_price_fen, fee_amount_fen, total_amount_fen,
			buyer_email, query_pwd_hash, query_pwd_ciphertext, pay_channel, pay_provider,
			trade_no, pay_url, qr_code,
			crypto_amount, crypto_currency, crypto_network, crypto_address,
			delivery_type, buyer_note_ciphertext, delivery_content_ciphertext,
			status, client_ip, expires_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		o.OrderNo, o.ProductID, o.SKUID, o.ProductName, o.SKUName,
		o.Quantity, o.UnitPriceFen, o.FeeAmountFen, o.TotalAmountFen,
		o.BuyerEmail, o.QueryPwdHash, o.QueryPwdCiphertext, o.PayChannel, o.PayProvider,
		o.TradeNo, o.PayURL, o.QRCode,
		o.CryptoAmount, o.CryptoCurrency, o.CryptoNetwork, o.CryptoAddress,
		o.DeliveryType, o.BuyerNoteCiphertext, o.DeliveryContentCiphertext,
		o.Status, o.ClientIP, o.ExpiresAt,
	)
	if err != nil {
		return err
	}
	o.ID, _ = res.LastInsertId()
	return nil
}

func (r *Repository) UpdateOrderPaymentInfo(ctx context.Context, orderNo, tradeNo, payURL, qrCode string) error {
	_, err := r.db.ExecContext(ctx,
		`UPDATE orders SET trade_no = CASE WHEN ? != '' THEN ? ELSE trade_no END,
		 pay_url = ?, qr_code = ?, updated_at = CURRENT_TIMESTAMP
		 WHERE order_no = ?`,
		tradeNo, tradeNo, payURL, qrCode, orderNo,
	)
	return err
}

func (r *Repository) GetOrderByNo(ctx context.Context, orderNo string) (*Order, error) {
	row := r.db.QueryRowContext(ctx, `
		SELECT id, order_no, product_id, sku_id, product_name, sku_name,
		       quantity, unit_price_fen, fee_amount_fen, total_amount_fen,
		       buyer_email, query_pwd_hash, query_pwd_ciphertext, pay_channel, pay_provider,
		       trade_no, pay_url, qr_code, crypto_amount, crypto_currency, crypto_network, crypto_address,
		       delivery_type, buyer_note_ciphertext, delivery_content_ciphertext, status, client_ip,
		       expires_at, paid_at, delivered_at, created_at, updated_at
		FROM orders WHERE order_no = ?`, orderNo)
	return scanOrder(row)
}

func (r *Repository) ListOrdersByEmail(ctx context.Context, email string) ([]Order, error) {
	rows, err := r.db.QueryContext(ctx, `
		SELECT id, order_no, product_id, sku_id, product_name, sku_name,
		       quantity, unit_price_fen, fee_amount_fen, total_amount_fen,
		       buyer_email, query_pwd_hash, query_pwd_ciphertext, pay_channel, pay_provider,
		       trade_no, pay_url, qr_code, crypto_amount, crypto_currency, crypto_network, crypto_address,
		       delivery_type, buyer_note_ciphertext, delivery_content_ciphertext, status, client_ip,
		       expires_at, paid_at, delivered_at, created_at, updated_at
		FROM orders WHERE LOWER(buyer_email) = LOWER(?) ORDER BY created_at DESC LIMIT 50`, email)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	list := make([]Order, 0)
	for rows.Next() {
		o, err := scanOrder(rows)
		if err != nil {
			return nil, err
		}
		list = append(list, *o)
	}
	return list, rows.Err()
}

func (r *Repository) ListOrdersAdmin(ctx context.Context, status, q string, page, pageSize int) ([]Order, int, error) {
	var where []string
	var args []any
	if status != "" {
		where = append(where, "status = ?")
		args = append(args, status)
	}
	if s := strings.TrimSpace(q); s != "" {
		like := "%" + s + "%"
		where = append(where, "(order_no LIKE ? OR buyer_email LIKE ? OR trade_no LIKE ? OR product_name LIKE ?)")
		args = append(args, like, like, like, like)
	}
	whereClause := ""
	if len(where) > 0 {
		whereClause = " WHERE " + strings.Join(where, " AND ")
	}

	var total int
	if err := r.db.QueryRowContext(ctx, "SELECT COUNT(1) FROM orders"+whereClause, args...).Scan(&total); err != nil {
		return nil, 0, err
	}

	offset := (page - 1) * pageSize
	query := `
		SELECT id, order_no, product_id, sku_id, product_name, sku_name,
		       quantity, unit_price_fen, fee_amount_fen, total_amount_fen,
		       buyer_email, query_pwd_hash, query_pwd_ciphertext, pay_channel, pay_provider,
		       trade_no, pay_url, qr_code, crypto_amount, crypto_currency, crypto_network, crypto_address,
		       delivery_type, buyer_note_ciphertext, delivery_content_ciphertext, status, client_ip,
		       expires_at, paid_at, delivered_at, created_at, updated_at
		FROM orders` + whereClause + ` ORDER BY created_at DESC LIMIT ? OFFSET ?`
	args = append(args, pageSize, offset)

	rows, err := r.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	list := make([]Order, 0)
	for rows.Next() {
		o, err := scanOrder(rows)
		if err != nil {
			return nil, 0, err
		}
		list = append(list, *o)
	}
	return list, total, rows.Err()
}

func (r *Repository) ClosePendingOrder(ctx context.Context, orderNo string) error {
	res, err := r.db.ExecContext(ctx,
		`UPDATE orders SET status = 'closed', updated_at = CURRENT_TIMESTAMP WHERE order_no = ? AND status = 'pending'`, orderNo,
	)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrOrderNotPayable
	}
	return nil
}

func (r *Repository) ExpireStaleOrders(ctx context.Context) (int64, error) {
	res, err := r.db.ExecContext(ctx,
		`UPDATE orders SET status = 'expired', updated_at = CURRENT_TIMESTAMP
		 WHERE status = 'pending' AND expires_at < ?`, time.Now(),
	)
	if err != nil {
		return 0, err
	}
	return res.RowsAffected()
}

// ListPendingCryptoOrders returns all non-expired pending orders using usdt or binance_pay.
func (r *Repository) ListPendingCryptoOrders(ctx context.Context) ([]Order, error) {
	rows, err := r.db.QueryContext(ctx, `
		SELECT id, order_no, product_id, sku_id, product_name, sku_name,
		       quantity, unit_price_fen, fee_amount_fen, total_amount_fen,
		       buyer_email, query_pwd_hash, query_pwd_ciphertext, pay_channel, pay_provider,
		       trade_no, pay_url, qr_code, crypto_amount, crypto_currency, crypto_network, crypto_address,
		       delivery_type, buyer_note_ciphertext, delivery_content_ciphertext, status, client_ip,
		       expires_at, paid_at, delivered_at, created_at, updated_at
		FROM orders
		WHERE status = 'pending'
		  AND pay_provider IN ('usdt', 'binance_pay')
		  AND expires_at >= ?
		ORDER BY created_at ASC`, time.Now())
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	list := make([]Order, 0)
	for rows.Next() {
		o, err := scanOrder(rows)
		if err != nil {
			return nil, err
		}
		list = append(list, *o)
	}
	return list, rows.Err()
}

// ListUsedTradeNos returns a set of non-empty trade_no values already bound to orders on payProvider.
func (r *Repository) ListUsedTradeNos(ctx context.Context, payProvider string) (map[string]bool, error) {
	rows, err := r.db.QueryContext(ctx,
		`SELECT trade_no FROM orders WHERE pay_provider = ? AND trade_no != ''`, payProvider,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	used := make(map[string]bool)
	for rows.Next() {
		var tn string
		if err := rows.Scan(&tn); err != nil {
			return nil, err
		}
		if trimmed := strings.TrimSpace(tn); trimmed != "" {
			used[trimmed] = true
		}
	}
	return used, rows.Err()
}

// CreateCryptoOrderAtomic atomically allocates the smallest unused 4-decimal USDT amount
// for o.PayChannel and inserts the pending order inside a single BEGIN IMMEDIATE transaction
// so concurrent checkouts can never receive the same crypto_amount.
func (r *Repository) CreateCryptoOrderAtomic(ctx context.Context, o *Order, baseMicroUSDT int64) error {
	if baseMicroUSDT <= 0 {
		baseMicroUSDT = 1
	}
	conn, err := r.db.Conn(ctx)
	if err != nil {
		return fmt.Errorf("acquire db conn: %w", err)
	}
	defer conn.Close()

	if _, err := conn.ExecContext(ctx, "BEGIN IMMEDIATE"); err != nil {
		return fmt.Errorf("begin immediate: %w", err)
	}
	committed := false
	defer func() {
		if !committed {
			_, _ = conn.ExecContext(context.Background(), "ROLLBACK")
		}
	}()

	rows, err := conn.QueryContext(ctx, `
		SELECT crypto_amount FROM orders
		WHERE status = 'pending'
		  AND pay_channel = ?
		  AND crypto_amount != ''
		  AND expires_at >= ?`, o.PayChannel, time.Now())
	if err != nil {
		return err
	}
	used := make(map[int64]struct{})
	for rows.Next() {
		var amt string
		if err := rows.Scan(&amt); err != nil {
			_ = rows.Close()
			return err
		}
		if v, ok := parseMicroUSDT(amt); ok {
			used[v] = struct{}{}
		}
	}
	if err := rows.Err(); err != nil {
		_ = rows.Close()
		return err
	}
	_ = rows.Close()

	allocated := ""
	for offset := int64(0); offset < 10000; offset++ {
		candidate := baseMicroUSDT + offset
		if _, exists := used[candidate]; !exists {
			allocated = fmt.Sprintf("%d.%04d", candidate/10000, candidate%10000)
			break
		}
	}
	if allocated == "" {
		return errors.New("当前并发加密货币订单过多，请稍后重试")
	}
	o.CryptoAmount = allocated
	o.DeliveryType = NormalizeDeliveryType(o.DeliveryType)

	res, err := conn.ExecContext(ctx, `
		INSERT INTO orders (
			order_no, product_id, sku_id, product_name, sku_name,
			quantity, unit_price_fen, fee_amount_fen, total_amount_fen,
			buyer_email, query_pwd_hash, query_pwd_ciphertext, pay_channel, pay_provider,
			trade_no, pay_url, qr_code,
			crypto_amount, crypto_currency, crypto_network, crypto_address,
			delivery_type, buyer_note_ciphertext, delivery_content_ciphertext,
			status, client_ip, expires_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		o.OrderNo, o.ProductID, o.SKUID, o.ProductName, o.SKUName,
		o.Quantity, o.UnitPriceFen, o.FeeAmountFen, o.TotalAmountFen,
		o.BuyerEmail, o.QueryPwdHash, o.QueryPwdCiphertext, o.PayChannel, o.PayProvider,
		o.TradeNo, o.PayURL, o.QRCode,
		o.CryptoAmount, o.CryptoCurrency, o.CryptoNetwork, o.CryptoAddress,
		o.DeliveryType, o.BuyerNoteCiphertext, o.DeliveryContentCiphertext,
		o.Status, o.ClientIP, o.ExpiresAt,
	)
	if err != nil {
		return err
	}
	o.ID, _ = res.LastInsertId()

	if _, err := conn.ExecContext(ctx, "COMMIT"); err != nil {
		return err
	}
	committed = true
	return nil
}

// AllocateUniqueCryptoAmount picks the smallest unused 4-decimal USDT amount (in microUSDT = 1/10000 USDT)
// starting from baseMicroUSDT among currently pending orders on the given payChannel.
func (r *Repository) AllocateUniqueCryptoAmount(ctx context.Context, payChannel string, baseMicroUSDT int64) (string, error) {
	if baseMicroUSDT <= 0 {
		baseMicroUSDT = 1
	}
	rows, err := r.db.QueryContext(ctx, `
		SELECT crypto_amount FROM orders
		WHERE status = 'pending'
		  AND pay_channel = ?
		  AND crypto_amount != ''
		  AND expires_at >= ?`, payChannel, time.Now())
	if err != nil {
		return "", err
	}
	defer rows.Close()

	used := make(map[int64]struct{})
	for rows.Next() {
		var amt string
		if err := rows.Scan(&amt); err != nil {
			return "", err
		}
		if v, ok := parseMicroUSDT(amt); ok {
			used[v] = struct{}{}
		}
	}
	if err := rows.Err(); err != nil {
		return "", err
	}

	for offset := int64(0); offset < 10000; offset++ {
		candidate := baseMicroUSDT + offset
		if _, exists := used[candidate]; !exists {
			return fmt.Sprintf("%d.%04d", candidate/10000, candidate%10000), nil
		}
	}
	return "", errors.New("当前并发加密货币订单过多，请稍后重试")
}

func parseMicroUSDT(s string) (int64, bool) {
	s = strings.TrimSpace(s)
	if s == "" {
		return 0, false
	}
	parts := strings.Split(s, ".")
	if len(parts) > 2 {
		return 0, false
	}
	whole, err := strconv.ParseInt(parts[0], 10, 64)
	if err != nil || whole < 0 {
		return 0, false
	}
	var frac int64
	if len(parts) == 2 {
		f := parts[1]
		if len(f) > 4 {
			f = f[:4]
		}
		for len(f) < 4 {
			f += "0"
		}
		v, err := strconv.ParseInt(f, 10, 64)
		if err != nil || v < 0 {
			return 0, false
		}
		frac = v
	}
	return whole*10000 + frac, true
}

// FulfillOrderAtomic atomically confirms payment and reserves/delivers cards inside a
// BEGIN IMMEDIATE SQLite transaction. It enforces strict int64 fen equality (unless skipAmountCheck
// is true for manual admin delivery) and strict idempotency on repeated callbacks.
func (r *Repository) FulfillOrderAtomic(ctx context.Context, orderNo, tradeNo string, paidAmountFen int64, skipAmountCheck bool) (*FulfillResult, error) {
	conn, err := r.db.Conn(ctx)
	if err != nil {
		return nil, fmt.Errorf("acquire db conn: %w", err)
	}
	defer conn.Close()

	if _, err := conn.ExecContext(ctx, "BEGIN IMMEDIATE"); err != nil {
		return nil, fmt.Errorf("begin immediate: %w", err)
	}
	committed := false
	defer func() {
		if !committed {
			_, _ = conn.ExecContext(context.Background(), "ROLLBACK")
		}
	}()

	row := conn.QueryRowContext(ctx, `
		SELECT id, order_no, product_id, sku_id, product_name, sku_name,
		       quantity, unit_price_fen, fee_amount_fen, total_amount_fen,
		       buyer_email, query_pwd_hash, query_pwd_ciphertext, pay_channel, pay_provider,
		       trade_no, pay_url, qr_code, crypto_amount, crypto_currency, crypto_network, crypto_address,
		       delivery_type, buyer_note_ciphertext, delivery_content_ciphertext, status, client_ip,
		       expires_at, paid_at, delivered_at, created_at, updated_at
		FROM orders WHERE order_no = ?`, orderNo)
	order, err := scanOrder(row)
	if err != nil {
		return nil, err
	}

	// Idempotent: already delivered
	if order.Status == "delivered" {
		if _, err := conn.ExecContext(ctx, "COMMIT"); err != nil {
			return nil, err
		}
		committed = true
		return &FulfillResult{Order: order, AlreadyDelivered: true}, nil
	}

	if !skipAmountCheck && paidAmountFen != order.TotalAmountFen {
		return nil, fmt.Errorf("%w: expected %d fen, got %d fen", ErrAmountMismatch, order.TotalAmountFen, paidAmountFen)
	}

	tradeNo = strings.TrimSpace(tradeNo)
	if tradeNo != "" {
		var dupExists int
		err := conn.QueryRowContext(ctx,
			`SELECT 1 FROM orders WHERE pay_provider = ? AND trade_no = ? AND order_no != ? LIMIT 1`,
			order.PayProvider, tradeNo, orderNo,
		).Scan(&dupExists)
		if err == nil && dupExists == 1 {
			return nil, fmt.Errorf("%w: provider=%s trade_no=%s", ErrDuplicateTradeNo, order.PayProvider, tradeNo)
		}
	}

	if skipAmountCheck {
		// Admin manual deliver is only valid on pending or paid orders
		if order.Status != "pending" && order.Status != "paid" {
			return nil, fmt.Errorf("%w: status=%s", ErrOrderNotPayable, order.Status)
		}
	} else {
		// Real payment callback: allow pending, paid, or late payment on expired order
		if order.Status != "pending" && order.Status != "paid" && order.Status != "expired" {
			return nil, fmt.Errorf("%w: status=%s", ErrOrderNotPayable, order.Status)
		}
	}

	wasAlreadyPaid := order.Status == "paid"

	// Manual-delivery product: on buyer payment, mark 'paid' (awaiting merchant manual fulfillment) without touching card_keys.
	if order.DeliveryType == "manual" && !skipAmountCheck {
		now := time.Now()
		if _, err := conn.ExecContext(ctx, `
			UPDATE orders
			SET status = 'paid',
			    trade_no = CASE WHEN ? != '' THEN ? ELSE trade_no END,
			    paid_at = COALESCE(paid_at, ?),
			    updated_at = CURRENT_TIMESTAMP
			WHERE order_no = ?`,
			tradeNo, tradeNo, now, orderNo,
		); err != nil {
			return nil, fmt.Errorf("mark manual order paid: %w", err)
		}
		if _, err := conn.ExecContext(ctx, "COMMIT"); err != nil {
			return nil, err
		}
		committed = true
		order.Status = "paid"
		if tradeNo != "" {
			order.TradeNo = tradeNo
		}
		if order.PaidAt == nil {
			order.PaidAt = &now
		}
		return &FulfillResult{
			Order:       order,
			AlreadyPaid: wasAlreadyPaid,
		}, nil
	}

	// Fetch low_stock_threshold for this SKU
	var threshold int
	_ = conn.QueryRowContext(ctx, `SELECT low_stock_threshold FROM skus WHERE id = ?`, order.SKUID).Scan(&threshold)

	// Select available card IDs
	cardRows, err := conn.QueryContext(ctx,
		`SELECT id FROM card_keys WHERE sku_id = ? AND status = 'available' ORDER BY id ASC LIMIT ?`,
		order.SKUID, order.Quantity,
	)
	if err != nil {
		return nil, fmt.Errorf("select available cards: %w", err)
	}
	cardIDs := make([]int64, 0, order.Quantity)
	for cardRows.Next() {
		var cid int64
		if err := cardRows.Scan(&cid); err != nil {
			_ = cardRows.Close()
			return nil, err
		}
		cardIDs = append(cardIDs, cid)
	}
	_ = cardRows.Close()

	now := time.Now()
	if len(cardIDs) < order.Quantity {
		if skipAmountCheck {
			// Manual admin delivery must NOT mutate a pending order into 'paid' when out of stock
			return nil, ErrInsufficientStock
		}
		// Real payment received while out of stock: record status = 'paid' awaiting restock without partial delivery
		if _, err := conn.ExecContext(ctx, `
			UPDATE orders
			SET status = 'paid',
			    trade_no = CASE WHEN ? != '' THEN ? ELSE trade_no END,
			    paid_at = COALESCE(paid_at, ?),
			    updated_at = CURRENT_TIMESTAMP
			WHERE order_no = ?`,
			tradeNo, tradeNo, now, orderNo,
		); err != nil {
			return nil, fmt.Errorf("mark order paid on low stock: %w", err)
		}
		if _, err := conn.ExecContext(ctx, "COMMIT"); err != nil {
			return nil, err
		}
		committed = true
		order.Status = "paid"
		if tradeNo != "" {
			order.TradeNo = tradeNo
		}
		if order.PaidAt == nil {
			order.PaidAt = &now
		}
		return &FulfillResult{
			Order:             order,
			AlreadyPaid:       wasAlreadyPaid,
			InsufficientStock: true,
			RemainingStock:    len(cardIDs),
			LowStockThreshold: threshold,
		}, nil
	}

	// Atomically claim the selected card keys
	placeholders := make([]string, len(cardIDs))
	updateArgs := make([]any, 0, len(cardIDs)+2)
	updateArgs = append(updateArgs, orderNo, now)
	for i, cid := range cardIDs {
		placeholders[i] = "?"
		updateArgs = append(updateArgs, cid)
	}
	updateQuery := fmt.Sprintf(
		`UPDATE card_keys SET status = 'sold', order_no = ?, sold_at = ? WHERE id IN (%s) AND status = 'available'`,
		strings.Join(placeholders, ","),
	)
	updRes, err := conn.ExecContext(ctx, updateQuery, updateArgs...)
	if err != nil {
		return nil, fmt.Errorf("claim card keys: %w", err)
	}
	affected, _ := updRes.RowsAffected()
	if int(affected) != order.Quantity {
		return nil, fmt.Errorf("atomic card claim mismatch: expected %d, got %d", order.Quantity, affected)
	}

	// Mark order delivered
	if _, err := conn.ExecContext(ctx, `
		UPDATE orders
		SET status = 'delivered',
		    trade_no = CASE WHEN ? != '' THEN ? ELSE trade_no END,
		    paid_at = COALESCE(paid_at, ?),
		    delivered_at = ?,
		    updated_at = CURRENT_TIMESTAMP
		WHERE order_no = ?`,
		tradeNo, tradeNo, now, now, orderNo,
	); err != nil {
		return nil, fmt.Errorf("update order delivered: %w", err)
	}

	var remaining int
	_ = conn.QueryRowContext(ctx,
		`SELECT COUNT(1) FROM card_keys WHERE sku_id = ? AND status = 'available'`, order.SKUID,
	).Scan(&remaining)

	if _, err := conn.ExecContext(ctx, "COMMIT"); err != nil {
		return nil, fmt.Errorf("commit fulfill tx: %w", err)
	}
	committed = true

	order.Status = "delivered"
	if tradeNo != "" {
		order.TradeNo = tradeNo
	}
	if order.PaidAt == nil {
		order.PaidAt = &now
	}
	order.DeliveredAt = &now

	return &FulfillResult{
		Order:             order,
		AlreadyPaid:       wasAlreadyPaid,
		RemainingStock:    remaining,
		LowStockThreshold: threshold,
	}, nil
}

// DeliverManualOrderAtomic marks a manual-delivery order as delivered with optional encrypted delivery content,
// without touching card_keys inventory.
func (r *Repository) DeliverManualOrderAtomic(ctx context.Context, orderNo, contentCiphertext string) (*FulfillResult, error) {
	conn, err := r.db.Conn(ctx)
	if err != nil {
		return nil, fmt.Errorf("acquire db conn: %w", err)
	}
	defer conn.Close()

	if _, err := conn.ExecContext(ctx, "BEGIN IMMEDIATE"); err != nil {
		return nil, fmt.Errorf("begin immediate: %w", err)
	}
	committed := false
	defer func() {
		if !committed {
			_, _ = conn.ExecContext(context.Background(), "ROLLBACK")
		}
	}()

	row := conn.QueryRowContext(ctx, `
		SELECT id, order_no, product_id, sku_id, product_name, sku_name,
		       quantity, unit_price_fen, fee_amount_fen, total_amount_fen,
		       buyer_email, query_pwd_hash, query_pwd_ciphertext, pay_channel, pay_provider,
		       trade_no, pay_url, qr_code, crypto_amount, crypto_currency, crypto_network, crypto_address,
		       delivery_type, buyer_note_ciphertext, delivery_content_ciphertext, status, client_ip,
		       expires_at, paid_at, delivered_at, created_at, updated_at
		FROM orders WHERE order_no = ?`, orderNo)
	order, err := scanOrder(row)
	if err != nil {
		return nil, err
	}

	if order.Status == "delivered" {
		if _, err := conn.ExecContext(ctx, "COMMIT"); err != nil {
			return nil, err
		}
		committed = true
		return &FulfillResult{Order: order, AlreadyDelivered: true}, nil
	}
	if order.Status != "pending" && order.Status != "paid" {
		return nil, fmt.Errorf("%w: status=%s", ErrOrderNotPayable, order.Status)
	}

	wasAlreadyPaid := order.Status == "paid"
	now := time.Now()
	if _, err := conn.ExecContext(ctx, `
		UPDATE orders
		SET status = 'delivered',
		    delivery_content_ciphertext = CASE WHEN ? != '' THEN ? ELSE delivery_content_ciphertext END,
		    paid_at = COALESCE(paid_at, ?),
		    delivered_at = ?,
		    updated_at = CURRENT_TIMESTAMP
		WHERE order_no = ?`,
		contentCiphertext, contentCiphertext, now, now, orderNo,
	); err != nil {
		return nil, fmt.Errorf("update manual order delivered: %w", err)
	}

	if _, err := conn.ExecContext(ctx, "COMMIT"); err != nil {
		return nil, err
	}
	committed = true

	order.Status = "delivered"
	if contentCiphertext != "" {
		order.DeliveryContentCiphertext = contentCiphertext
	}
	if order.PaidAt == nil {
		order.PaidAt = &now
	}
	order.DeliveredAt = &now
	return &FulfillResult{
		Order:       order,
		AlreadyPaid: wasAlreadyPaid,
	}, nil
}

// ---------- Payment Configs ----------

func (r *Repository) ListPaymentConfigs(ctx context.Context) ([]PaymentConfig, error) {
	rows, err := r.db.QueryContext(ctx,
		`SELECT provider, display_name, enabled, config_json, secrets_ciphertext, updated_at FROM payment_configs ORDER BY provider ASC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	list := make([]PaymentConfig, 0)
	for rows.Next() {
		var pc PaymentConfig
		var enabled int
		if err := rows.Scan(&pc.Provider, &pc.DisplayName, &enabled, &pc.ConfigJSON, &pc.SecretsCiphertext, &pc.UpdatedAt); err != nil {
			return nil, err
		}
		pc.Enabled = enabled == 1
		list = append(list, pc)
	}
	return list, rows.Err()
}

func (r *Repository) GetPaymentConfig(ctx context.Context, provider string) (*PaymentConfig, error) {
	var pc PaymentConfig
	var enabled int
	err := r.db.QueryRowContext(ctx,
		`SELECT provider, display_name, enabled, config_json, secrets_ciphertext, updated_at FROM payment_configs WHERE provider = ?`,
		provider,
	).Scan(&pc.Provider, &pc.DisplayName, &enabled, &pc.ConfigJSON, &pc.SecretsCiphertext, &pc.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	pc.Enabled = enabled == 1
	return &pc, nil
}

func (r *Repository) UpsertPaymentConfig(ctx context.Context, pc *PaymentConfig) error {
	_, err := r.db.ExecContext(ctx, `
		INSERT INTO payment_configs (provider, display_name, enabled, config_json, secrets_ciphertext, updated_at)
		VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
		ON CONFLICT(provider) DO UPDATE SET
			display_name = excluded.display_name,
			enabled = excluded.enabled,
			config_json = excluded.config_json,
			secrets_ciphertext = excluded.secrets_ciphertext,
			updated_at = CURRENT_TIMESTAMP`,
		pc.Provider, pc.DisplayName, boolToInt(pc.Enabled), pc.ConfigJSON, pc.SecretsCiphertext,
	)
	return err
}

// ---------- Audit Logs ----------

func (r *Repository) InsertAuditLog(ctx context.Context, actor, action, target, detail, ip string) error {
	_, err := r.db.ExecContext(ctx,
		`INSERT INTO audit_logs (actor, action, target, detail, ip) VALUES (?, ?, ?, ?, ?)`,
		actor, action, target, detail, ip,
	)
	return err
}

func (r *Repository) ListAuditLogs(ctx context.Context, action string, page, pageSize int) ([]AuditLog, int, error) {
	whereClause := ""
	var args []any
	if action == "login" {
		whereClause = " WHERE action IN ('login_success', 'login_failed', 'login')"
	} else if action != "" {
		whereClause = " WHERE action = ?"
		args = append(args, action)
	}

	var total int
	if err := r.db.QueryRowContext(ctx, "SELECT COUNT(1) FROM audit_logs"+whereClause, args...).Scan(&total); err != nil {
		return nil, 0, err
	}

	offset := (page - 1) * pageSize
	args = append(args, pageSize, offset)
	rows, err := r.db.QueryContext(ctx,
		`SELECT id, actor, action, target, detail, ip, created_at FROM audit_logs`+whereClause+` ORDER BY id DESC LIMIT ? OFFSET ?`,
		args...,
	)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	list := make([]AuditLog, 0)
	for rows.Next() {
		var a AuditLog
		if err := rows.Scan(&a.ID, &a.Actor, &a.Action, &a.Target, &a.Detail, &a.IP, &a.CreatedAt); err != nil {
			return nil, 0, err
		}
		list = append(list, a)
	}
	return list, total, rows.Err()
}

// ---------- Dashboard ----------

func (r *Repository) GetDashboardStats(ctx context.Context) (*DashboardStats, error) {
	stats := &DashboardStats{
		LowStockSKUs: make([]LowStockSKU, 0),
		RecentOrders: make([]Order, 0),
	}

	now := time.Now()
	startOfDay := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location())

	_ = r.db.QueryRowContext(ctx,
		`SELECT COALESCE(SUM(total_amount_fen), 0), COUNT(1) FROM orders WHERE status IN ('paid', 'delivered') AND paid_at >= ?`,
		startOfDay,
	).Scan(&stats.TodayRevenueFen, &stats.TodayOrders)

	_ = r.db.QueryRowContext(ctx,
		`SELECT COALESCE(SUM(total_amount_fen), 0), COUNT(1) FROM orders WHERE status IN ('paid', 'delivered')`,
	).Scan(&stats.TotalRevenueFen, &stats.TotalOrders)

	_ = r.db.QueryRowContext(ctx,
		`SELECT COUNT(1) FROM card_keys WHERE status = 'available'`,
	).Scan(&stats.AvailableCards)

	// Low stock SKUs (auto-delivery products only)
	lowRows, err := r.db.QueryContext(ctx, `
		SELECT s.id, p.id, p.name, s.name,
		       (SELECT COUNT(1) FROM card_keys ck WHERE ck.sku_id = s.id AND ck.status = 'available') AS stock,
		       s.low_stock_threshold
		FROM skus s
		JOIN products p ON p.id = s.product_id
		WHERE s.is_active = 1 AND p.is_active = 1 AND p.delivery_type != 'manual'
		  AND (SELECT COUNT(1) FROM card_keys ck WHERE ck.sku_id = s.id AND ck.status = 'available') <= s.low_stock_threshold
		ORDER BY stock ASC, s.id ASC
		LIMIT 20`)
	if err == nil {
		defer lowRows.Close()
		for lowRows.Next() {
			var ls LowStockSKU
			if err := lowRows.Scan(&ls.SKUID, &ls.ProductID, &ls.ProductName, &ls.SKUName, &ls.Stock, &ls.Threshold); err == nil {
				stats.LowStockSKUs = append(stats.LowStockSKUs, ls)
			}
		}
	}

	recent, _, err := r.ListOrdersAdmin(ctx, "", "", 1, 10)
	if err == nil {
		stats.RecentOrders = recent
	}
	return stats, nil
}

// ---------- Helpers ----------

type rowScanner interface {
	Scan(dest ...any) error
}

func scanOrder(s rowScanner) (*Order, error) {
	var o Order
	var paidAt, deliveredAt sql.NullTime
	err := s.Scan(
		&o.ID, &o.OrderNo, &o.ProductID, &o.SKUID, &o.ProductName, &o.SKUName,
		&o.Quantity, &o.UnitPriceFen, &o.FeeAmountFen, &o.TotalAmountFen,
		&o.BuyerEmail, &o.QueryPwdHash, &o.QueryPwdCiphertext, &o.PayChannel, &o.PayProvider,
		&o.TradeNo, &o.PayURL, &o.QRCode, &o.CryptoAmount, &o.CryptoCurrency, &o.CryptoNetwork, &o.CryptoAddress,
		&o.DeliveryType, &o.BuyerNoteCiphertext, &o.DeliveryContentCiphertext, &o.Status, &o.ClientIP,
		&o.ExpiresAt, &paidAt, &deliveredAt, &o.CreatedAt, &o.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	o.DeliveryType = NormalizeDeliveryType(o.DeliveryType)
	if paidAt.Valid {
		t := paidAt.Time
		o.PaidAt = &t
	}
	if deliveredAt.Valid {
		t := deliveredAt.Time
		o.DeliveredAt = &t
	}
	return &o, nil
}

func boolToInt(b bool) int {
	if b {
		return 1
	}
	return 0
}
