import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Loader2,
  Minus,
  PackageOpen,
  Plus,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { apiRequest, formatYuan } from '../../lib/api';
import { useToast } from '../../components/ui/Toast';
import type { Category, CreateOrderResponse, Product, SKU } from '../../types/api';
import {
  saveOrderDeliveryToken,
  saveOrderPayMeta,
  saveRecentOrder,
  useStore,
} from '../StoreContext';
import { setPageMeta } from '../seo';
import { ToneIllustration } from '../components/ToneIllustration';

function getProductPriceRange(product: Product): {
  minPrice: number;
  maxPrice: number;
  originalMin: number;
  totalStock: number;
} {
  const skus = product.skus || [];
  if (skus.length === 0) {
    return { minPrice: 0, maxPrice: 0, originalMin: 0, totalStock: 0 };
  }
  let minPrice = skus[0].price_fen;
  let maxPrice = skus[0].price_fen;
  let originalMin = skus[0].original_price_fen || 0;
  let totalStock = 0;

  for (const s of skus) {
    if (s.price_fen < minPrice) {
      minPrice = s.price_fen;
      originalMin = s.original_price_fen || 0;
    }
    if (s.price_fen > maxPrice) {
      maxPrice = s.price_fen;
    }
    totalStock += Math.max(0, s.stock || 0);
  }
  return { minPrice, maxPrice, originalMin, totalStock };
}

function getPayModeHint(mode: string): string {
  if (mode === 'qrcode') return '扫码支付';
  if (mode === 'redirect') return '跳转收银台';
  return '模拟支付';
}

interface MinimalDirectRowProps {
  product: Product;
  isExpanded: boolean;
  onToggleExpand: () => void;
}

const MinimalDirectRow: React.FC<MinimalDirectRowProps> = ({
  product,
  isExpanded,
  onToggleExpand,
}) => {
  const navigate = useNavigate();
  const { siteConfig } = useStore();
  const { showToast } = useToast();

  const skus = product.skus || [];
  const firstAvailableSku = useMemo(
    () => skus.find((s) => s.stock > 0) || skus[0] || null,
    [skus]
  );

  const [selectedSkuId, setSelectedSkuId] = useState<number>(firstAvailableSku?.id ?? 0);
  const [quantity, setQuantity] = useState(1);
  const [buyerEmail, setBuyerEmail] = useState('');
  const [queryPassword, setQueryPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [payChannel, setPayChannel] = useState(
    siteConfig?.payment_channels?.[0]?.code || ''
  );
  const [submitting, setSubmitting] = useState(false);

  const channels = siteConfig?.payment_channels || [];

  useEffect(() => {
    if (!payChannel && channels.length > 0) {
      setPayChannel(channels[0].code);
    }
  }, [channels, payChannel]);

  const selectedSku: SKU | null = useMemo(
    () => skus.find((s) => s.id === selectedSkuId) || firstAvailableSku,
    [skus, selectedSkuId, firstAvailableSku]
  );

  const maxQty = selectedSku
    ? Math.max(
        1,
        selectedSku.max_per_order > 0
          ? Math.min(selectedSku.stock, selectedSku.max_per_order)
          : selectedSku.stock
      )
    : 1;

  useEffect(() => {
    setQuantity((q) => Math.min(Math.max(1, q), maxQty));
  }, [maxQty, selectedSku?.id]);

  const { totalStock } = getProductPriceRange(product);
  const outOfStock = !selectedSku || selectedSku.stock <= 0;
  const totalFen = (selectedSku?.price_fen || 0) * quantity;

  const handleDirectOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSku || outOfStock) {
      showToast('当前规格已售罄', 'error');
      return;
    }
    if (!buyerEmail.trim() || !buyerEmail.includes('@')) {
      showToast('请填写有效的接收邮箱', 'error');
      return;
    }
    if (queryPassword.trim().length < 4) {
      showToast('查单密码至少需要 4 位字符', 'error');
      return;
    }
    if (!payChannel) {
      showToast('暂无可用支付方式', 'error');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiRequest<CreateOrderResponse>('/api/v1/orders', {
        method: 'POST',
        body: JSON.stringify({
          sku_id: selectedSku.id,
          quantity,
          buyer_email: buyerEmail.trim(),
          query_password: queryPassword.trim(),
          pay_channel: payChannel,
        }),
      });
      saveOrderDeliveryToken(res.order_no, res.delivery_token);
      saveRecentOrder({
        order_no: res.order_no,
        product_name: res.product_name,
        sku_name: res.sku_name,
        total_amount_fen: res.total_amount_fen,
        buyer_email: buyerEmail.trim(),
        delivery_token: res.delivery_token,
      });
      saveOrderPayMeta(res.order_no, {
        pay_mode: res.pay_mode,
        pay_channel: res.pay_channel,
        qr_code: res.qr_code,
        pay_url: res.pay_url,
      });
      navigate(`/order/${encodeURIComponent(res.order_no)}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '下单失败，请稍后重试', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="transition-colors">
      <div className="p-4 sm:px-6 sm:py-5 flex flex-col lg:flex-row lg:items-center gap-4">
        {/* Left: compact thumbnail/tone icon + product info */}
        <div className="flex items-start gap-3.5 min-w-0 lg:w-[34%] shrink-0">
          {product.cover_image?.trim() ? (
            <img
              src={product.cover_image}
              alt={product.name}
              loading="lazy"
              className="w-12 h-12 rounded-[10px] object-cover border border-[var(--ui-border)] shrink-0"
            />
          ) : (
            <ToneIllustration
              tone={product.cover_tone}
              compact
              className="w-12 h-12 rounded-[10px] shrink-0"
            />
          )}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <Link
                to={`/product/${encodeURIComponent(product.slug)}`}
                className="ui-serif text-[17px] font-semibold hover:underline underline-offset-4 truncate"
                style={{ color: 'var(--ui-fg)' }}
              >
                {product.name}
              </Link>
              {product.badge && (
                <span
                  className="text-[11px] font-medium px-2 py-0.5 rounded-full shrink-0"
                  style={{
                    backgroundColor: 'var(--ui-accent-wash)',
                    color: 'var(--ui-accent-fg)',
                  }}
                >
                  {product.badge}
                </span>
              )}
            </div>
            <p
              className="mt-1 text-[13px] line-clamp-1"
              style={{ color: 'var(--ui-fg-muted)' }}
            >
              {product.summary || product.category_name || '自动发货数字商品'}
            </p>
          </div>
        </div>

        {/* Middle: inline SKU selector pills (omitted when single SKU has empty name) */}
        <div className="flex flex-wrap items-center gap-1.5 flex-1 min-w-0">
          {!(skus.length === 1 && !(skus[0].name || '').trim()) &&
            skus.map((sku) => {
              const active = selectedSku?.id === sku.id;
              const soldOut = sku.stock <= 0;
              const skuLabel = (sku.name || '').trim() || '默认';
              return (
                <button
                  key={sku.id}
                  type="button"
                  onClick={() => {
                    setSelectedSkuId(sku.id);
                    if (!isExpanded && !soldOut) {
                      onToggleExpand();
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[10px] text-[12.5px] transition-colors cursor-pointer"
                  style={{
                    backgroundColor: active ? 'var(--ui-primary)' : 'var(--ui-bg-subtle)',
                    color: active
                      ? 'var(--ui-fg-on-primary)'
                      : soldOut
                      ? 'var(--ui-fg-faint)'
                      : 'var(--ui-fg-secondary)',
                    border: active
                      ? '1px solid var(--ui-primary)'
                      : '1px solid var(--ui-border)',
                    opacity: soldOut && !active ? 0.65 : 1,
                  }}
                >
                  <span>{skuLabel}</span>
                  <span className="ui-tabular opacity-85">{formatYuan(sku.price_fen)}</span>
                </button>
              );
            })}
        </div>

        {/* Right: price, stock & direct-buy toggle */}
        <div className="flex items-center justify-between lg:justify-end gap-4 shrink-0">
          <div className="text-left lg:text-right">
            <div className="flex items-baseline gap-1.5 lg:justify-end">
              <span
                className="ui-serif ui-tabular text-[22px] font-semibold"
                style={{ color: 'var(--ui-fg)' }}
              >
                {selectedSku ? formatYuan(selectedSku.price_fen) : '—'}
              </span>
              {selectedSku && selectedSku.original_price_fen > selectedSku.price_fen && (
                <span
                  className="text-[12px] line-through ui-tabular"
                  style={{ color: 'var(--ui-fg-faint)' }}
                >
                  {formatYuan(selectedSku.original_price_fen)}
                </span>
              )}
            </div>
            <div className="text-[12px] ui-tabular" style={{ color: 'var(--ui-fg-muted)' }}>
              {selectedSku
                ? selectedSku.stock > 0
                  ? `余 ${selectedSku.stock} 件`
                  : '当前规格缺货'
                : `总库存 ${totalStock}`}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Link
              to={`/product/${encodeURIComponent(product.slug)}`}
              className="inline-flex items-center justify-center h-9 px-3 rounded-[10px] text-[13px] font-medium transition-colors"
              style={{
                backgroundColor: 'var(--ui-bg-subtle)',
                color: 'var(--ui-fg-secondary)',
                border: '1px solid var(--ui-border)',
              }}
            >
              详情
            </Link>
            <button
              type="button"
              onClick={onToggleExpand}
              className="inline-flex items-center gap-1 h-9 px-3.5 rounded-[10px] text-[13px] font-medium transition-colors cursor-pointer"
              style={{
                backgroundColor: isExpanded ? 'var(--ui-bg-subtle)' : 'var(--ui-primary)',
                color: isExpanded ? 'var(--ui-fg)' : 'var(--ui-fg-on-primary)',
                border: isExpanded ? '1px solid var(--ui-border-strong)' : '1px solid transparent',
              }}
            >
              <span>{isExpanded ? '收起' : '直购'}</span>
              {isExpanded ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Inline Direct-Buy Drawer */}
      {isExpanded && (
        <form
          onSubmit={handleDirectOrder}
          className="px-4 sm:px-6 pb-5 pt-4"
          style={{
            backgroundColor: 'var(--ui-sunken)',
            borderTop: '1px solid var(--ui-border)',
          }}
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div>
              <label className="block text-[12px] mb-1.5" style={{ color: 'var(--ui-fg-muted)' }}>
                购买数量
                {selectedSku && selectedSku.max_per_order > 0 && (
                  <span className="ml-1 ui-tabular">（限 {selectedSku.max_per_order}）</span>
                )}
              </label>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={quantity <= 1 || outOfStock}
                  onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                  className="w-9 h-9 rounded-[10px] inline-flex items-center justify-center cursor-pointer disabled:opacity-40"
                  style={{
                    backgroundColor: 'var(--ui-surface)',
                    border: '1px solid var(--ui-border-strong)',
                    color: 'var(--ui-fg)',
                  }}
                  aria-label="减少数量"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <input
                  type="number"
                  min={1}
                  max={maxQty}
                  value={quantity}
                  disabled={outOfStock}
                  onChange={(e) => {
                    const v = parseInt(e.target.value, 10);
                    if (!Number.isNaN(v)) {
                      setQuantity(Math.min(Math.max(1, v), maxQty));
                    }
                  }}
                  className="ui-input h-9 w-full text-center text-[14px] ui-tabular"
                />
                <button
                  type="button"
                  disabled={quantity >= maxQty || outOfStock}
                  onClick={() => setQuantity((q) => Math.min(maxQty, q + 1))}
                  className="w-9 h-9 rounded-[10px] inline-flex items-center justify-center cursor-pointer disabled:opacity-40"
                  style={{
                    backgroundColor: 'var(--ui-surface)',
                    border: '1px solid var(--ui-border-strong)',
                    color: 'var(--ui-fg)',
                  }}
                  aria-label="增加数量"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div>
              <label className="block text-[12px] mb-1.5" style={{ color: 'var(--ui-fg-muted)' }}>
                接收邮箱
              </label>
              <input
                type="email"
                required
                value={buyerEmail}
                onChange={(e) => setBuyerEmail(e.target.value)}
                placeholder="name@example.com"
                className="ui-input h-9 w-full px-3 text-[13.5px]"
              />
            </div>

            <div>
              <label className="block text-[12px] mb-1.5" style={{ color: 'var(--ui-fg-muted)' }}>
                查单密码（至少 4 位）
              </label>
              <div className="relative">
                <input
                  type={showPwd ? 'text' : 'password'}
                  required
                  minLength={4}
                  value={queryPassword}
                  onChange={(e) => setQueryPassword(e.target.value)}
                  placeholder="用于后续查单提取卡密"
                  className="ui-input h-9 w-full pl-3 pr-9 text-[13.5px]"
                />
                <button
                  type="button"
                  onClick={() => setShowPwd((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 opacity-60 hover:opacity-100 cursor-pointer"
                  aria-label={showPwd ? '隐藏密码' : '显示密码'}
                >
                  {showPwd ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-[12px] mb-1.5" style={{ color: 'var(--ui-fg-muted)' }}>
                支付方式
              </label>
              {channels.length > 0 ? (
                <select
                  value={payChannel}
                  onChange={(e) => setPayChannel(e.target.value)}
                  className="ui-input h-9 w-full px-3 text-[13.5px]"
                >
                  {channels.map((ch) => (
                    <option key={ch.code} value={ch.code}>
                      {ch.name}（{getPayModeHint(ch.mode)}）
                    </option>
                  ))}
                </select>
              ) : (
                <div
                  className="h-9 px-3 rounded-[10px] flex items-center text-[12.5px]"
                  style={{
                    backgroundColor: 'var(--ui-surface)',
                    border: '1px solid var(--ui-border)',
                    color: 'var(--ui-fg-muted)',
                  }}
                >
                  暂未开启支付通道
                </div>
              )}
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <div className="text-[13px]" style={{ color: 'var(--ui-fg-secondary)' }}>
              合计{' '}
              <span
                className="ui-serif ui-tabular text-[20px] font-semibold mx-1"
                style={{ color: 'var(--ui-fg)' }}
              >
                {formatYuan(totalFen)}
              </span>
              <span className="text-[12px]" style={{ color: 'var(--ui-fg-muted)' }}>
                · 支付成功后页面即时展示卡密
              </span>
            </div>

            <button
              type="submit"
              disabled={submitting || outOfStock || channels.length === 0}
              className="inline-flex items-center justify-center gap-2 h-10 px-5 rounded-[10px] text-[13.5px] font-medium transition-colors cursor-pointer disabled:cursor-not-allowed"
              style={{
                backgroundColor:
                  submitting || outOfStock || channels.length === 0
                    ? 'var(--ui-disabled-bg)'
                    : 'var(--ui-primary)',
                color:
                  submitting || outOfStock || channels.length === 0
                    ? 'var(--ui-disabled-fg)'
                    : 'var(--ui-fg-on-primary)',
              }}
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{outOfStock ? '当前规格售罄' : submitting ? '正在创建订单…' : '立即下单'}</span>
            </button>
          </div>
        </form>
      )}
    </div>
  );
};

export const HomePage: React.FC = () => {
  const { siteConfig, themeId } = useStore();
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [selectedCategoryId, setSelectedCategoryId] = useState<number | null>(null);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [expandedProductId, setExpandedProductId] = useState<number | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
    }, 240);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    let active = true;
    apiRequest<Category[]>('/api/v1/categories')
      .then((list) => {
        if (active) setCategories(list || []);
      })
      .catch(() => {
        if (active) setCategories([]);
      });
    return () => {
      active = false;
    };
  }, []);

  const fetchProducts = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const params = new URLSearchParams();
      if (selectedCategoryId !== null) {
        params.set('category_id', String(selectedCategoryId));
      }
      if (debouncedQuery) {
        params.set('q', debouncedQuery);
      }
      const qs = params.toString();
      const data = await apiRequest<Product[]>(`/api/v1/products${qs ? `?${qs}` : ''}`);
      setProducts(data || []);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '加载商品失败，请稍后重试');
      setProducts([]);
    } finally {
      setLoading(false);
    }
  }, [selectedCategoryId, debouncedQuery]);

  useEffect(() => {
    void fetchProducts();
  }, [fetchProducts]);

  useEffect(() => {
    const siteName = siteConfig?.site_name || '大灰发卡';
    const siteSubtitle = siteConfig?.site_subtitle?.trim();
    setPageMeta(
      siteSubtitle ? `${siteName} · ${siteSubtitle}` : siteName,
      siteSubtitle || `${siteName}，全天 24 小时自动发货数字商品平台。`
    );
  }, [siteConfig?.site_name, siteConfig?.site_subtitle]);

  const isMinimalTheme = themeId === 'dahui-minimal';
  const announcement = (siteConfig?.announcement || '').trim();

  return (
    <div className="space-y-6 sm:space-y-8">
      {/* Announcement Bar */}
      {announcement && (
        <div
          className="rounded-[16px] px-4 py-3 flex items-start gap-2.5 text-[13.5px] leading-relaxed"
          style={{
            backgroundColor: 'var(--ui-surface)',
            border: '1px solid var(--ui-border-strong)',
            color: 'var(--ui-fg-secondary)',
          }}
        >
          <span
            className="w-2 h-2 rounded-full mt-2 shrink-0"
            style={{ backgroundColor: 'var(--ui-accent)' }}
            aria-hidden="true"
          />
          <div className="min-w-0 flex-1 break-words">{announcement}</div>
        </div>
      )}

      {/* Hero Intro */}
      <section className="pt-1 sm:pt-3">
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
          <div className="max-w-[40rem]">
            <h1
              className="ui-serif text-[30px] sm:text-[40px] font-medium tracking-tight leading-[1.18]"
              style={{ color: 'var(--ui-fg)' }}
            >
              {siteConfig?.site_name || '大灰发卡'}
            </h1>
            {siteConfig?.site_subtitle && (
              <p
                className="mt-2.5 text-[15px] sm:text-[16px] leading-relaxed"
                style={{ color: 'var(--ui-fg-secondary)' }}
              >
                {siteConfig.site_subtitle}
              </p>
            )}
            <div
              className="mt-3.5 inline-flex items-center gap-2 text-[13px]"
              style={{ color: 'var(--ui-fg-muted)' }}
            >
              <ShieldCheck className="w-4 h-4 shrink-0" style={{ color: 'var(--ui-olive)' }} />
              <span>全天 24 小时自动发货 · 凭查单密码随时提取卡密</span>
            </div>
          </div>

          <Link
            to="/query"
            className="inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-[12px] text-[13.5px] font-medium self-start sm:self-auto shrink-0 transition-colors"
            style={{
              backgroundColor: 'var(--ui-surface)',
              color: 'var(--ui-fg)',
              border: '1px solid var(--ui-border-strong)',
            }}
          >
            <span>已购订单查询</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </section>

      {/* Filter Pills & Search */}
      <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5 min-w-0">
          <button
            type="button"
            onClick={() => setSelectedCategoryId(null)}
            className="h-9 px-3.5 rounded-[10px] text-[13.5px] font-medium whitespace-nowrap transition-colors shrink-0 cursor-pointer"
            style={{
              backgroundColor:
                selectedCategoryId === null ? 'var(--ui-primary)' : 'var(--ui-surface)',
              color:
                selectedCategoryId === null
                  ? 'var(--ui-fg-on-primary)'
                  : 'var(--ui-fg-secondary)',
              border:
                selectedCategoryId === null
                  ? '1px solid var(--ui-primary)'
                  : '1px solid var(--ui-border-strong)',
            }}
          >
            全部商品
          </button>
          {categories.map((cat) => {
            const active = selectedCategoryId === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategoryId(cat.id)}
                className="h-9 px-3.5 rounded-[10px] text-[13.5px] font-medium whitespace-nowrap transition-colors shrink-0 cursor-pointer"
                style={{
                  backgroundColor: active ? 'var(--ui-primary)' : 'var(--ui-surface)',
                  color: active ? 'var(--ui-fg-on-primary)' : 'var(--ui-fg-secondary)',
                  border: active
                    ? '1px solid var(--ui-primary)'
                    : '1px solid var(--ui-border-strong)',
                }}
              >
                <span>{cat.name}</span>
                {typeof cat.product_count === 'number' && (
                  <span className="ml-1.5 text-[12px] ui-tabular opacity-75">
                    {cat.product_count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-[260px] shrink-0">
          <Search
            className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            style={{ color: 'var(--ui-fg-muted)' }}
          />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="搜索商品名称或简介…"
            className="ui-input h-9 w-full pl-9 pr-8 text-[13.5px]"
            aria-label="搜索商品"
          />
          {searchInput && (
            <button
              type="button"
              onClick={() => setSearchInput('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 opacity-60 hover:opacity-100 cursor-pointer"
              aria-label="清空搜索"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </section>

      {/* Product Showcase */}
      {loading ? (
        <div
          className="rounded-[22px] p-12 flex flex-col items-center justify-center gap-3"
          style={{
            backgroundColor: 'var(--ui-surface)',
            border: '1px solid var(--ui-border)',
          }}
        >
          <Loader2 className="w-6 h-6 animate-spin" style={{ color: 'var(--ui-fg-muted)' }} />
          <span className="text-[13.5px]" style={{ color: 'var(--ui-fg-muted)' }}>
            正在加载商品列表…
          </span>
        </div>
      ) : errorMsg ? (
        <div
          className="rounded-[22px] p-10 text-center space-y-3"
          style={{
            backgroundColor: 'var(--ui-surface)',
            border: '1px solid var(--ui-border-strong)',
          }}
        >
          <p className="text-[14px]" style={{ color: 'var(--ui-danger)' }}>
            {errorMsg}
          </p>
          <button
            type="button"
            onClick={() => void fetchProducts()}
            className="inline-flex items-center h-9 px-4 rounded-[10px] text-[13.5px] font-medium cursor-pointer"
            style={{
              backgroundColor: 'var(--ui-primary)',
              color: 'var(--ui-fg-on-primary)',
            }}
          >
            重新加载
          </button>
        </div>
      ) : products.length === 0 ? (
        <div
          className="rounded-[22px] p-12 text-center flex flex-col items-center gap-2.5"
          style={{
            backgroundColor: 'var(--ui-surface)',
            border: '1px solid var(--ui-border)',
          }}
        >
          <PackageOpen className="w-8 h-8" style={{ color: 'var(--ui-fg-faint)' }} />
          <p className="ui-serif text-[18px]" style={{ color: 'var(--ui-fg)' }}>
            暂无匹配商品
          </p>
          <p className="text-[13.5px]" style={{ color: 'var(--ui-fg-muted)' }}>
            可以切换其他分类或清空搜索关键词再试。
          </p>
          {(selectedCategoryId !== null || searchInput) && (
            <button
              type="button"
              onClick={() => {
                setSelectedCategoryId(null);
                setSearchInput('');
              }}
              className="mt-2 h-9 px-4 rounded-[10px] text-[13px] font-medium cursor-pointer"
              style={{
                backgroundColor: 'var(--ui-bg-subtle)',
                color: 'var(--ui-fg)',
                border: '1px solid var(--ui-border-strong)',
              }}
            >
              查看全部商品
            </button>
          )}
        </div>
      ) : isMinimalTheme ? (
        /* Theme 3: dahui-minimal — Oatmeal & Sage Ultra-Clean Direct-Buy Compact List */
        <section
          className="rounded-[20px] overflow-hidden divide-y divide-[var(--ui-border)]"
          style={{
            backgroundColor: 'var(--ui-surface)',
            border: '1px solid var(--ui-border-strong)',
          }}
        >
          {products.map((product) => (
            <MinimalDirectRow
              key={product.id}
              product={product}
              isExpanded={expandedProductId === product.id}
              onToggleExpand={() =>
                setExpandedProductId((cur) => (cur === product.id ? null : product.id))
              }
            />
          ))}
        </section>
      ) : (
        /* Theme 1 & 2: dahui-warm / dahui-dark — Mineral Pastel Card Grid */
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6">
          {products.map((product) => {
            const { minPrice, maxPrice, originalMin, totalStock } =
              getProductPriceRange(product);
            const skus = product.skus || [];
            const hasRange = maxPrice > minPrice;

            return (
              <Link
                key={product.id}
                to={`/product/${encodeURIComponent(product.slug)}`}
                className="group rounded-[22px] overflow-hidden flex flex-col transition-all duration-200 hover:-translate-y-0.5"
                style={{
                  backgroundColor: 'var(--ui-surface)',
                  border: '1px solid var(--ui-border-strong)',
                  boxShadow: 'var(--ui-shadow-xs)',
                }}
              >
                {/* Cover Image or Mineral Pastel Illustration */}
                <div
                  className="relative aspect-[16/10] w-full overflow-hidden"
                  style={{ backgroundColor: 'var(--ui-bg-subtle)' }}
                >
                  {product.cover_image?.trim() ? (
                    <img
                      src={product.cover_image}
                      alt={product.name}
                      loading="lazy"
                      className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                    />
                  ) : (
                    <ToneIllustration
                      tone={product.cover_tone}
                      className="w-full h-full"
                    />
                  )}
                  <div className="absolute top-3 left-3 right-3 flex items-center justify-between gap-2">
                    {product.category_name ? (
                      <span
                        className="text-[11.5px] font-medium px-2.5 py-1 rounded-full backdrop-blur-xs"
                        style={{
                          backgroundColor: 'var(--ui-surface-overlay)',
                          color: 'var(--ui-fg-secondary)',
                          border: '1px solid var(--ui-border)',
                        }}
                      >
                        {product.category_name}
                      </span>
                    ) : (
                      <span />
                    )}
                    {product.badge && (
                      <span
                        className="text-[11.5px] font-medium px-2.5 py-1 rounded-full"
                        style={{
                          backgroundColor: 'var(--ui-accent-wash)',
                          color: 'var(--ui-accent-fg)',
                        }}
                      >
                        {product.badge}
                      </span>
                    )}
                  </div>
                </div>

                {/* Card Body */}
                <div className="p-5 flex-1 flex flex-col">
                  <h2
                    className="ui-serif text-[19px] font-semibold leading-snug line-clamp-1 group-hover:underline underline-offset-4"
                    style={{ color: 'var(--ui-fg)' }}
                  >
                    {product.name}
                  </h2>
                  <p
                    className="mt-1.5 text-[13.5px] leading-relaxed line-clamp-2 min-h-[2.6rem]"
                    style={{ color: 'var(--ui-fg-muted)' }}
                  >
                    {product.summary || '支付完成后立即自动发货，支持订单密码随时查单。'}
                  </p>

                  {/* Direct SKU preview chips (hidden when single SKU has empty name) */}
                  {skus.length > 0 &&
                    !(skus.length === 1 && !(skus[0].name || '').trim()) && (
                      <div className="mt-3.5 mb-4 flex flex-wrap gap-1.5">
                        {skus.slice(0, 3).map((sku) => (
                          <span
                            key={sku.id}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[8px] text-[12px]"
                            style={{
                              backgroundColor: 'var(--ui-bg-subtle)',
                              color:
                                sku.stock > 0 ? 'var(--ui-fg-secondary)' : 'var(--ui-fg-faint)',
                            }}
                          >
                            <span className="truncate max-w-[110px]">
                              {(sku.name || '').trim() || '默认'}
                            </span>
                          </span>
                        ))}
                        {skus.length > 3 && (
                          <span
                            className="inline-flex items-center px-2 py-0.5 rounded-[8px] text-[12px] ui-tabular"
                            style={{
                              backgroundColor: 'var(--ui-bg-subtle)',
                              color: 'var(--ui-fg-muted)',
                            }}
                          >
                            +{skus.length - 3}
                          </span>
                        )}
                      </div>
                    )}

                  {/* Price & Stock Footer */}
                  <div
                    className="mt-auto pt-4 flex items-end justify-between gap-2"
                    style={{ borderTop: '1px solid var(--ui-border)' }}
                  >
                    <div>
                      <div className="flex items-baseline gap-1.5">
                        <span
                          className="ui-serif ui-tabular text-[24px] font-semibold leading-none"
                          style={{ color: 'var(--ui-fg)' }}
                        >
                          {formatYuan(minPrice)}
                        </span>
                        {hasRange && (
                          <span
                            className="text-[12px]"
                            style={{ color: 'var(--ui-fg-muted)' }}
                          >
                            起
                          </span>
                        )}
                        {!hasRange && originalMin > minPrice && (
                          <span
                            className="text-[12.5px] line-through ui-tabular"
                            style={{ color: 'var(--ui-fg-faint)' }}
                          >
                            {formatYuan(originalMin)}
                          </span>
                        )}
                      </div>
                    </div>

                    <span
                      className="text-[12px] px-2.5 py-1 rounded-full ui-tabular font-medium"
                      style={{
                        backgroundColor:
                          totalStock > 0
                            ? 'var(--ui-success-subtle)'
                            : 'var(--ui-bg-subtle)',
                        color: totalStock > 0 ? 'var(--ui-success)' : 'var(--ui-fg-faint)',
                      }}
                    >
                      {totalStock > 0 ? `库存 ${totalStock}` : '已售罄'}
                    </span>
                  </div>
                </div>
              </Link>
            );
          })}
        </section>
      )}
    </div>
  );
};
