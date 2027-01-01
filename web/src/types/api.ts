export interface ApiResponse<T> {
  success: boolean;
  data: T;
  error?: string;
}

export type StoreThemeId = 'faka-warm' | 'faka-minimal';
export type ColorMode = 'light' | 'dark';
export type DefaultColorMode = 'light' | 'dark' | 'system';

export interface PaymentChannelInfo {
  code: string;
  provider: 'alipay_f2f' | 'epay' | 'usdt' | 'binance_pay' | 'mock' | string;
  name: string;
  mode: 'qrcode' | 'redirect' | 'crypto' | 'binance' | 'mock';
  icon_url?: string;
  fee_rate_percent?: number;
  fee_fixed_fen?: number;
  min_amount_fen?: number;
  max_amount_fen?: number;
}

export interface SiteConfig {
  site_name: string;
  site_subtitle: string;
  seo_keywords?: string;
  seo_description?: string;
  announcement: string;
  contact_info: string;
  theme: StoreThemeId;
  default_color_mode?: DefaultColorMode;
  allow_buyer_dark_toggle: boolean;
  payment_channels: PaymentChannelInfo[];
}

export interface Category {
  id: number;
  name: string;
  slug: string;
  description: string;
  sort_order: number;
  is_active: boolean;
  product_count?: number;
}

export interface SKU {
  id: number;
  product_id: number;
  name: string;
  price_fen: number;
  original_price_fen: number;
  max_per_order: number;
  low_stock_threshold?: number;
  sort_order: number;
  is_active: boolean;
  stock: number;
  stock_level?: 'high' | 'low' | 'out';
}

export type StockDisplayMode = 'exact' | 'status' | 'hidden';
export type DeliveryType = 'auto' | 'manual';

export interface Product {
  id: number;
  category_id: number;
  category_name?: string;
  name: string;
  slug: string;
  summary: string;
  description_md: string;
  delivery_note?: string;
  delivery_type?: DeliveryType;
  manual_note_prompt?: string;
  manual_paid_note?: string;
  stock_display_mode?: StockDisplayMode;
  stock_level?: 'high' | 'low' | 'out';
  seo_keywords?: string;
  seo_description?: string;
  cover_image?: string;
  cover_tone: string;
  badge: string;
  sort_order: number;
  is_active: boolean;
  skus: SKU[];
}

export interface CreateOrderResponse {
  order_no: string;
  delivery_token: string;
  status: string;
  product_name: string;
  sku_name: string;
  quantity: number;
  unit_price_fen: number;
  fee_amount_fen?: number;
  total_amount_fen: number;
  pay_channel: string;
  pay_mode: 'qrcode' | 'redirect' | 'crypto' | 'binance' | 'mock';
  qr_code?: string;
  pay_url?: string;
  crypto_amount?: string;
  crypto_currency?: string;
  crypto_network?: string;
  crypto_address?: string;
  binance_uid?: string;
  binance_qr_image?: string;
  expires_at: string;
}

export interface OrderStatusResponse {
  order_no: string;
  status: 'pending' | 'paid' | 'delivered' | 'expired' | 'closed' | 'refunded';
  product_name: string;
  sku_name: string;
  quantity: number;
  unit_price_fen: number;
  fee_amount_fen?: number;
  total_amount_fen: number;
  buyer_email?: string;
  pay_channel: string;
  pay_url?: string;
  qr_code?: string;
  crypto_amount?: string;
  crypto_currency?: string;
  crypto_network?: string;
  crypto_address?: string;
  binance_uid?: string;
  binance_qr_image?: string;
  paid_at?: string;
  delivered_at?: string;
  expires_at: string;
  created_at?: string;
  delivery_type?: DeliveryType;
  buyer_note?: string;
  delivery_token?: string;
  token_valid?: boolean;
  cards?: string[];
  delivery_content?: string;
  delivery_note?: string;
  manual_paid_note?: string;
}

export interface AdminProfile {
  username: string;
  must_change_password: boolean;
}

export interface LowStockSKU {
  sku_id: number;
  product_id: number;
  product_name: string;
  sku_name: string;
  stock: number;
  threshold: number;
}

export interface DashboardData {
  today_revenue_fen: number;
  today_orders: number;
  total_revenue_fen: number;
  total_orders: number;
  available_cards: number;
  low_stock_skus: LowStockSKU[];
  recent_orders: AdminOrder[];
}

export interface AdminOrder {
  order_no: string;
  product_id: number;
  sku_id: number;
  product_name: string;
  sku_name: string;
  quantity: number;
  unit_price_fen: number;
  fee_amount_fen?: number;
  total_amount_fen: number;
  buyer_email: string;
  buyer_note?: string;
  query_password?: string;
  pay_channel: string;
  pay_provider: string;
  delivery_type?: DeliveryType;
  trade_no: string;
  status: 'pending' | 'paid' | 'delivered' | 'expired' | 'closed' | 'refunded';
  client_ip: string;
  expires_at: string;
  paid_at?: string;
  delivered_at?: string;
  created_at: string;
}

export interface AdminCardItem {
  id: number;
  sku_id: number;
  product_name: string;
  sku_name: string;
  masked_key: string;
  status: 'available' | 'locked' | 'sold' | 'void';
  order_no?: string;
  batch_note: string;
  sold_at?: string;
  created_at: string;
}

export interface PaymentConfigItem {
  provider: 'alipay_f2f' | 'epay' | 'usdt' | 'binance_pay' | 'mock';
  display_name: string;
  enabled: boolean;
  config: Record<string, unknown>;
  secret_fields: Record<string, boolean>; // true if already stored
  updated_at: string;
}

export interface AdminPaymentsResponse {
  mock_env_enabled: boolean;
  providers: PaymentConfigItem[];
}

export interface AuditLogItem {
  id: number;
  actor: string;
  action: string;
  target: string;
  detail: string;
  ip: string;
  created_at: string;
}

export interface ThemeMeta {
  id: StoreThemeId;
  name: string;
  subtitle: string;
  description: string;
  default_mode: 'light' | 'dark';
}

export interface AdminThemeConfig {
  theme: StoreThemeId;
  default_color_mode?: DefaultColorMode;
  allow_buyer_dark_toggle: boolean;
  available_themes: ThemeMeta[];
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
}

export interface EmailConfig {
  enabled: boolean;
  host: string;
  port: number;
  username: string;
  from_email: string;
  from_name: string;
  tls_mode: 'ssl' | 'starttls' | 'none';
  has_password: boolean;
}

export interface UploadedImageItem {
  filename: string;
  url: string;
  size_bytes: number;
  created_at: string;
  used_by: string[];
}
