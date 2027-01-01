package repository

import (
	"context"
	"fmt"
	"log"

	"faka/internal/security"
)

// SeedBase populates only essential system records (default admin account, site settings,
// and empty payment channel shells) on a fresh database, with ZERO demo categories, products, or cards.
// All operations are idempotent.
func (r *Repository) SeedBase(ctx context.Context) error {
	// 1. Default admin (admin / admin123, must_change_password = 1)
	var adminCount int
	if err := r.db.QueryRowContext(ctx, "SELECT COUNT(1) FROM admins").Scan(&adminCount); err != nil {
		return fmt.Errorf("check admins: %w", err)
	}
	if adminCount == 0 {
		hash, err := security.HashPassword("admin123")
		if err != nil {
			return fmt.Errorf("hash default admin password: %w", err)
		}
		if _, err := r.db.ExecContext(ctx,
			`INSERT INTO admins (username, password_hash, must_change_password) VALUES (?, ?, 1)`,
			"admin", hash,
		); err != nil {
			return fmt.Errorf("seed default admin: %w", err)
		}
		log.Println("[SEED] Created default admin account (username: admin, initial password: admin123). Please change it immediately.")
	}

	// 2. Default site settings
	defaultSettings := map[string]string{
		"site_name":               "Faka",
		"site_subtitle":           "轻量、高安全自动发卡平台",
		"announcement":            "",
		"contact_info":            "",
		"seo_keywords":            "自动发卡,数字商品,卡密商城",
		"theme":                   "faka-warm",
		"default_color_mode":      "system",
		"allow_buyer_dark_toggle": "true",
	}
	for k, v := range defaultSettings {
		if _, err := r.db.ExecContext(ctx,
			`INSERT OR IGNORE INTO site_settings (key, value) VALUES (?, ?)`, k, v,
		); err != nil {
			return fmt.Errorf("seed site_setting %s: %w", k, err)
		}
	}

	// 3. Default payment configs (all real gateways disabled by default)
	paymentSeeds := []struct {
		provider    string
		displayName string
		enabled     int
		configJSON  string
	}{
		{"alipay_f2f", "支付宝当面付", 0, `{"app_id":"","sandbox":false,"notify_url":""}`},
		{"epay", "易支付", 0, `{"gateway_url":"","pid":"","mode":"redirect","channels":["alipay","wxpay"],"notify_url":"","return_url":""}`},
		{"usdt", "USDT 链上收款", 0, `{"enable_trc20":true,"trc20_address":"","enable_bep20":false,"bep20_address":"","cny_rate":"7.25"}`},
		{"binance_pay", "币安站内转账", 0, `{"binance_uid":"","qr_image":"","cny_rate":"7.25","api_base_url":"https://api.binance.com"}`},
		{"mock", "测试模拟支付", 1, `{}`},
	}
	for _, ps := range paymentSeeds {
		if _, err := r.db.ExecContext(ctx,
			`INSERT OR IGNORE INTO payment_configs (provider, display_name, enabled, config_json, secrets_ciphertext) VALUES (?, ?, ?, ?, '')`,
			ps.provider, ps.displayName, ps.enabled, ps.configJSON,
		); err != nil {
			return fmt.Errorf("seed payment_config %s: %w", ps.provider, err)
		}
	}

	return nil
}

// Seed populates essential base records plus sample categories, products, SKUs, and test card keys
// (used by automated tests or when FAKA_SEED_DEMO=true). All operations are idempotent.
func (r *Repository) Seed(ctx context.Context, cipher *security.Cipher) error {
	if err := r.SeedBase(ctx); err != nil {
		return err
	}

	// Populate demo announcement/contact only when demo seed is explicitly requested and still blank
	_, _ = r.db.ExecContext(ctx, `UPDATE site_settings SET value = ? WHERE key = 'announcement' AND value = ''`,
		"全天 24 小时自动发卡，支付成功后自动展示卡密。请妥善保管订单号与查询密码。")
	_, _ = r.db.ExecContext(ctx, `UPDATE site_settings SET value = ? WHERE key = 'contact_info' AND value = ''`,
		"support@example.com")

	// 4. Sample categories, products, SKUs, and encrypted test card keys (only when categories is empty)
	var catCount int
	if err := r.db.QueryRowContext(ctx, "SELECT COUNT(1) FROM categories").Scan(&catCount); err != nil {
		return fmt.Errorf("check categories: %w", err)
	}
	if catCount > 0 {
		return nil
	}

	cat1ID, err := r.insertSeedCategory(ctx, "效率工具", "tools", "精选跨平台效率与创作软件激活码", 1)
	if err != nil {
		return err
	}
	cat2ID, err := r.insertSeedCategory(ctx, "AI 与云服务", "ai-cloud", "AI 辅助工具与轻量云端协作订阅", 2)
	if err != nil {
		return err
	}

	// Product 1
	p1ID, err := r.insertSeedProduct(ctx, cat1ID, "云端笔记专业版", "cloud-notes-pro",
		"多端实时同步、Markdown 双向链接与离线知识库，下单即发激活码。",
		"## 使用说明\n\n1. 打开云端笔记客户端，进入 **设置 -> 订阅与激活**。\n2. 粘贴您购买的激活码并点击兑换，权益即时生效。\n\n## 售后保障\n\n- 官方正版渠道直供，支持多设备同时登录。\n- 如遇兑换问题，请凭订单号联系站长处理。",
		"oat", "热销", 1)
	if err != nil {
		return err
	}
	sku1a, err := r.insertSeedSKU(ctx, p1ID, "月卡 30 天", 1500, 2500, 5, 3, 1)
	if err != nil {
		return err
	}
	sku1b, err := r.insertSeedSKU(ctx, p1ID, "年卡 365 天", 12800, 19800, 3, 2, 2)
	if err != nil {
		return err
	}

	// Product 2
	p2ID, err := r.insertSeedProduct(ctx, cat2ID, "AI 提示词工具箱 Pro", "ai-prompt-studio",
		"内置 500+ 高质量工作流模板，支持一键导出与团队共享。",
		"## 产品亮点\n\n- 覆盖写作、编程、数据分析与运营全场景。\n- 永久版本持续免费更新模板库。\n\n## 激活方式\n\n登录网页版后，在右上角 **兑换码** 处输入卡密即可解锁 Pro 权益。",
		"sage", "新品", 2)
	if err != nil {
		return err
	}
	sku2a, err := r.insertSeedSKU(ctx, p2ID, "标准版授权", 2900, 4900, 5, 3, 1)
	if err != nil {
		return err
	}
	sku2b, err := r.insertSeedSKU(ctx, p2ID, "终身版授权", 9900, 16900, 2, 2, 2)
	if err != nil {
		return err
	}

	// Product 3
	p3ID, err := r.insertSeedProduct(ctx, cat2ID, "轻量团队协作空间", "team-workspace-lite",
		"面向小型工作室的文档与任务协同空间，无广告、秒级响应。",
		"## 包含权益\n\n- 支持最多 10 名成员协同编辑。\n- 50GB 加密附件空间，支持自动备份。\n\n## 注意事项\n\n卡密有效期自兑换日起计算，支持叠加续费。",
		"clay", "推荐", 3)
	if err != nil {
		return err
	}
	sku3a, err := r.insertSeedSKU(ctx, p3ID, "季度版 90 天", 4500, 6800, 5, 3, 1)
	if err != nil {
		return err
	}
	sku3b, err := r.insertSeedSKU(ctx, p3ID, "年度版 365 天", 15900, 24000, 3, 2, 2)
	if err != nil {
		return err
	}

	// Seed encrypted test card keys
	seedCards := map[int64][]string{
		sku1a: {"NOTES-30D-8K2P-9M4Q", "NOTES-30D-3X7V-5R1W", "NOTES-30D-6N9C-2B8H", "NOTES-30D-4J5T-7Y3L", "NOTES-30D-9D1F-6S4Z", "NOTES-30D-2W8G-4K6P"},
		sku1b: {"NOTES-365D-A9K2-M4Q7", "NOTES-365D-B3X7-V5R1", "NOTES-365D-C6N9-2B8H", "NOTES-365D-D4J5-T7Y3"},
		sku2a: {"PROMPT-STD-1122-AA88", "PROMPT-STD-3344-BB77", "PROMPT-STD-5566-CC66", "PROMPT-STD-7788-DD55", "PROMPT-STD-9900-EE44"},
		sku2b: {"PROMPT-LIFE-X1Y2-Z3W4", "PROMPT-LIFE-A5B6-C7D8", "PROMPT-LIFE-E9F0-G1H2"},
		sku3a: {"TEAM-90D-Q1W2-E3R4", "TEAM-90D-T5Y6-U7I8", "TEAM-90D-O9P0-A1S2", "TEAM-90D-D3F4-G5H6"},
		sku3b: {"TEAM-365D-Z9X8-C7V6", "TEAM-365D-B5N4-M3L2", "TEAM-365D-K1J0-H9G8"},
	}
	for skuID, keys := range seedCards {
		for _, k := range keys {
			ct, err := cipher.Encrypt(k)
			if err != nil {
				return fmt.Errorf("encrypt seed card: %w", err)
			}
			kh := cipher.CardDedupHash(skuID, k)
			if _, err := r.db.ExecContext(ctx,
				`INSERT OR IGNORE INTO card_keys (sku_id, ciphertext, key_hash, status, batch_note) VALUES (?, ?, ?, 'available', ?)`,
				skuID, ct, kh, "初始化示例库存",
			); err != nil {
				return fmt.Errorf("insert seed card: %w", err)
			}
		}
	}

	log.Println("[SEED] Initialized sample categories, products, SKUs, and encrypted test card keys.")
	return nil
}

func (r *Repository) insertSeedCategory(ctx context.Context, name, slug, desc string, sortOrder int) (int64, error) {
	res, err := r.db.ExecContext(ctx,
		`INSERT INTO categories (name, slug, description, sort_order, is_active) VALUES (?, ?, ?, ?, 1)`,
		name, slug, desc, sortOrder,
	)
	if err != nil {
		return 0, fmt.Errorf("seed category %s: %w", slug, err)
	}
	return res.LastInsertId()
}

func (r *Repository) insertSeedProduct(ctx context.Context, catID int64, name, slug, summary, descMD, coverTone, badge string, sortOrder int) (int64, error) {
	res, err := r.db.ExecContext(ctx,
		`INSERT INTO products (category_id, name, slug, summary, description_md, cover_tone, badge, sort_order, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`,
		catID, name, slug, summary, descMD, coverTone, badge, sortOrder,
	)
	if err != nil {
		return 0, fmt.Errorf("seed product %s: %w", slug, err)
	}
	return res.LastInsertId()
}

func (r *Repository) insertSeedSKU(ctx context.Context, prodID int64, name string, priceFen, origFen int64, maxPerOrder, lowStock, sortOrder int) (int64, error) {
	res, err := r.db.ExecContext(ctx,
		`INSERT INTO skus (product_id, name, price_fen, original_price_fen, max_per_order, low_stock_threshold, sort_order, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
		prodID, name, priceFen, origFen, maxPerOrder, lowStock, sortOrder,
	)
	if err != nil {
		return 0, fmt.Errorf("seed sku %s: %w", name, err)
	}
	return res.LastInsertId()
}
