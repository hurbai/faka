package repository

import "time"

type Admin struct {
	ID                 int64      `json:"id"`
	Username           string     `json:"username"`
	PasswordHash       string     `json:"-"`
	MustChangePassword bool       `json:"must_change_password"`
	FailedAttempts     int        `json:"-"`
	LockedUntil        *time.Time `json:"-"`
	CreatedAt          time.Time  `json:"created_at"`
	UpdatedAt          time.Time  `json:"updated_at"`
}

type Category struct {
	ID           int64     `json:"id"`
	Name         string    `json:"name"`
	Slug         string    `json:"slug"`
	Description  string    `json:"description"`
	SortOrder    int       `json:"sort_order"`
	IsActive     bool      `json:"is_active"`
	ProductCount int       `json:"product_count,omitempty"`
	CreatedAt    time.Time `json:"created_at,omitempty"`
	UpdatedAt    time.Time `json:"updated_at,omitempty"`
}

type SKU struct {
	ID                int64     `json:"id"`
	ProductID         int64     `json:"product_id"`
	Name              string    `json:"name"`
	PriceFen          int64     `json:"price_fen"`
	OriginalPriceFen  int64     `json:"original_price_fen"`
	MaxPerOrder       int       `json:"max_per_order"`
	LowStockThreshold int       `json:"low_stock_threshold,omitempty"`
	SortOrder         int       `json:"sort_order"`
	IsActive          bool      `json:"is_active"`
	Stock             int       `json:"stock"`
	StockLevel        string    `json:"stock_level,omitempty"`
	CreatedAt         time.Time `json:"created_at,omitempty"`
	UpdatedAt         time.Time `json:"updated_at,omitempty"`
}

type Product struct {
	ID             int64     `json:"id"`
	CategoryID     int64     `json:"category_id"`
	CategoryName   string    `json:"category_name,omitempty"`
	CategoryActive bool      `json:"-"`
	Name           string    `json:"name"`
	Slug           string    `json:"slug"`
	Summary          string    `json:"summary"`
	DescriptionMD    string    `json:"description_md"`
	DeliveryNote     string    `json:"delivery_note,omitempty"`
	DeliveryType     string    `json:"delivery_type"`
	ManualNotePrompt string    `json:"manual_note_prompt,omitempty"`
	ManualPaidNote   string    `json:"manual_paid_note,omitempty"`
	StockDisplayMode string    `json:"stock_display_mode"`
	StockLevel       string    `json:"stock_level,omitempty"`
	SEOKeywords      string    `json:"seo_keywords,omitempty"`
	SEODescription   string    `json:"seo_description,omitempty"`
	CoverTone        string    `json:"cover_tone"`
	CoverImage     string    `json:"cover_image"`
	Badge          string    `json:"badge"`
	SortOrder      int       `json:"sort_order"`
	IsActive       bool      `json:"is_active"`
	SKUs           []SKU     `json:"skus"`
	CreatedAt      time.Time `json:"created_at,omitempty"`
	UpdatedAt      time.Time `json:"updated_at,omitempty"`
}

type CardKey struct {
	ID          int64      `json:"id"`
	SKUID       int64      `json:"sku_id"`
	SKUName     string     `json:"sku_name,omitempty"`
	ProductName string     `json:"product_name,omitempty"`
	Ciphertext  string     `json:"-"`
	KeyHash     string     `json:"-"`
	MaskedKey   string     `json:"masked_key,omitempty"`
	Status      string     `json:"status"`
	OrderNo     string     `json:"order_no"`
	BatchNote   string     `json:"batch_note"`
	SoldAt      *time.Time `json:"sold_at,omitempty"`
	CreatedAt   time.Time  `json:"created_at"`
}

type Order struct {
	ID             int64      `json:"-"` // Never expose integer order IDs publicly
	OrderNo        string     `json:"order_no"`
	ProductID      int64      `json:"product_id,omitempty"`
	SKUID          int64      `json:"sku_id,omitempty"`
	ProductName    string     `json:"product_name"`
	SKUName        string     `json:"sku_name"`
	Quantity       int        `json:"quantity"`
	UnitPriceFen       int64      `json:"unit_price_fen"`
	FeeAmountFen       int64      `json:"fee_amount_fen"`
	TotalAmountFen     int64      `json:"total_amount_fen"`
	BuyerEmail         string     `json:"buyer_email,omitempty"`
	QueryPwdHash       string     `json:"-"`
	QueryPwdCiphertext string     `json:"-"`
	QueryPassword      string     `json:"query_password"`
	PayChannel         string     `json:"pay_channel"`
	PayProvider    string     `json:"pay_provider,omitempty"`
	TradeNo        string     `json:"trade_no,omitempty"`
	PayURL         string     `json:"pay_url,omitempty"`
	QRCode         string     `json:"qr_code,omitempty"`
	CryptoAmount   string     `json:"crypto_amount,omitempty"`
	CryptoCurrency string     `json:"crypto_currency,omitempty"`
	CryptoNetwork  string     `json:"crypto_network,omitempty"`
	CryptoAddress             string     `json:"crypto_address,omitempty"`
	DeliveryType              string     `json:"delivery_type"`
	BuyerNoteCiphertext       string     `json:"-"`
	BuyerNote                 string     `json:"buyer_note,omitempty"`
	DeliveryContentCiphertext string     `json:"-"`
	Status                    string     `json:"status"`
	ClientIP       string     `json:"client_ip,omitempty"`
	ExpiresAt      time.Time  `json:"expires_at"`
	PaidAt         *time.Time `json:"paid_at,omitempty"`
	DeliveredAt    *time.Time `json:"delivered_at,omitempty"`
	CreatedAt      time.Time  `json:"created_at"`
	UpdatedAt      time.Time  `json:"updated_at,omitempty"`
}

type PaymentConfig struct {
	Provider          string    `json:"provider"`
	DisplayName       string    `json:"display_name"`
	Enabled           bool      `json:"enabled"`
	ConfigJSON        string    `json:"config_json"`
	SecretsCiphertext string    `json:"-"`
	UpdatedAt         time.Time `json:"updated_at"`
}

type AuditLog struct {
	ID        int64     `json:"id"`
	Actor     string    `json:"actor"`
	Action    string    `json:"action"`
	Target    string    `json:"target"`
	Detail    string    `json:"detail"`
	IP        string    `json:"ip"`
	CreatedAt time.Time `json:"created_at"`
}

type LowStockSKU struct {
	SKUID       int64  `json:"sku_id"`
	ProductID   int64  `json:"product_id"`
	ProductName string `json:"product_name"`
	SKUName     string `json:"sku_name"`
	Stock       int    `json:"stock"`
	Threshold   int    `json:"threshold"`
}

type DashboardStats struct {
	TodayRevenueFen int64         `json:"today_revenue_fen"`
	TodayOrders     int           `json:"today_orders"`
	TotalRevenueFen int64         `json:"total_revenue_fen"`
	TotalOrders     int           `json:"total_orders"`
	AvailableCards  int           `json:"available_cards"`
	LowStockSKUs    []LowStockSKU `json:"low_stock_skus"`
	RecentOrders    []Order       `json:"recent_orders"`
}

type FulfillResult struct {
	Order             *Order
	AlreadyDelivered  bool
	AlreadyPaid       bool
	InsufficientStock bool
	RemainingStock    int
	LowStockThreshold int
}
