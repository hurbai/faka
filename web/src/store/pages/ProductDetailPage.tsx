import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import DOMPurify from 'dompurify';
import { marked } from 'marked';
import {
  ArrowLeft,
  Check,
  Coins,
  CreditCard,
  Eye,
  EyeOff,
  Loader2,
  Minus,
  Plus,
  QrCode,
  ShieldCheck,
  Sparkles,
  Wallet,
} from 'lucide-react';
import { apiRequest, formatYuan } from '../../lib/api';
import { useToast } from '../../components/ui/Toast';
import type { CreateOrderResponse, Product, SKU } from '../../types/api';
import {
  saveOrderDeliveryToken,
  saveOrderPayMeta,
  saveRecentOrder,
  useStore,
} from '../StoreContext';
import { setPageMeta } from '../seo';
import { ToneIllustration, resolveCoverBg } from '../components/ToneIllustration';

function getChannelModeLabel(mode: string): string {
  if (mode === 'qrcode') return '扫码支付';
  if (mode === 'redirect') return '跳转支付';
  if (mode === 'crypto') return '链上自动对账 · 到账发卡';
  if (mode === 'binance') return '币安站内 · 0 手续费秒到';
  return '测试模拟';
}

function calcChannelFeeFen(subtotalFen: number, ratePercent = 0, fixedFen = 0): number {
  const rateBps = Math.round(Math.max(0, ratePercent) * 100);
  const pctFee = Math.floor((subtotalFen * rateBps + 5000) / 10000);
  return pctFee + Math.max(0, Math.round(fixedFen));
}

function formatChannelFeeTag(ratePercent = 0, fixedFen = 0): string {
  const parts: string[] = [];
  if (ratePercent > 0) {
    const formattedRate = Number(ratePercent.toFixed(2)).toString();
    parts.push(`${formattedRate}%`);
  }
  if (fixedFen > 0) {
    parts.push(formatYuan(fixedFen));
  }
  if (parts.length === 0) return '免手续费';
  return `手续费 ${parts.join(' + ')}`;
}

interface ProductDetailContentProps {
  product: Product;
}

const ProductDetailContent = React.memo<ProductDetailContentProps>(({ product }) => {
  const sanitizedMarkup = useMemo(() => {
    const raw = product.description_md || '';
    if (!raw.trim()) return null;
    const html = marked.parse(raw, { async: false }) as string;
    const clean = DOMPurify.sanitize(html, {
      FORBID_TAGS: ['style', 'script', 'iframe', 'object', 'embed'],
    });
    return { __html: clean };
  }, [product.description_md]);

  return (
    <div className="space-y-6 min-w-0">
      <div
        className="rounded-[22px] overflow-hidden"
        style={{
          backgroundColor: 'var(--ui-surface)',
          border: '1px solid var(--ui-border-strong)',
        }}
      >
        <div
          className="relative aspect-[16/8] sm:aspect-[16/7] w-full overflow-hidden flex items-center justify-center"
          style={{ backgroundColor: resolveCoverBg(product.cover_tone) }}
        >
          {product.cover_image?.trim() ? (
            <div className="w-full h-full flex items-center justify-center p-6">
              <img
                src={product.cover_image}
                alt={product.name}
                className="max-h-[68%] max-w-[68%] w-auto h-auto rounded-[18px] object-contain drop-shadow-[0_6px_18px_rgba(20,20,19,0.08)]"
              />
            </div>
          ) : (
            <ToneIllustration
              tone={product.cover_tone}
              className="w-full h-full"
            />
          )}
          <div className="absolute top-4 left-4 right-4 flex items-center justify-between gap-2">
            {product.category_name ? (
              <span
                className="text-[12px] font-medium px-3 py-1 rounded-full backdrop-blur-xs"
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
            <div className="flex items-center gap-2">
              <span
                className="text-[12px] font-medium px-3 py-1 rounded-full backdrop-blur-xs"
                style={
                  product.delivery_type === 'manual'
                    ? {
                        backgroundColor: 'var(--ui-surface-overlay)',
                        color: 'var(--ui-warning)',
                        border: '1px solid var(--ui-border)',
                      }
                    : {
                        backgroundColor: 'var(--ui-surface-overlay)',
                        color: 'var(--ui-success)',
                        border: '1px solid var(--ui-border)',
                      }
                }
              >
                {product.delivery_type === 'manual' ? '手动发货' : '自动发货'}
              </span>
              {product.badge && (
                <span
                  className="text-[12px] font-medium px-3 py-1 rounded-full"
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
        </div>

        <div className="p-5 sm:p-7">
          <h1
            className="ui-serif text-[26px] sm:text-[32px] font-semibold leading-tight"
            style={{ color: 'var(--ui-fg)' }}
          >
            {product.name}
          </h1>
          {product.summary && (
            <p
              className="mt-2.5 text-[14.5px] leading-relaxed"
              style={{ color: 'var(--ui-fg-secondary)' }}
            >
              {product.summary}
            </p>
          )}

          <div
            className="mt-5 pt-4 flex flex-wrap items-center gap-4 text-[12.5px]"
            style={{
              borderTop: '1px solid var(--ui-border)',
              color: 'var(--ui-fg-muted)',
            }}
          >
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck
                className="w-4 h-4"
                style={{
                  color:
                    product.delivery_type === 'manual' ? 'var(--ui-warning)' : 'var(--ui-olive)',
                }}
              />
              {product.delivery_type === 'manual' ? '付款后商家手动发货' : '付款完成自动发卡'}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Check className="w-4 h-4" style={{ color: 'var(--ui-olive)' }} />
              {product.delivery_type === 'manual' ? '人工核验一对一交付' : '独立卡密一单一码'}
            </span>
          </div>
        </div>
      </div>

      {/* XSS-safe Markdown Description */}
      <div
        className="rounded-[22px] p-5 sm:p-7"
        style={{
          backgroundColor: 'var(--ui-surface)',
          border: '1px solid var(--ui-border-strong)',
        }}
      >
        <h2
          className="ui-serif text-[19px] font-semibold mb-4 pb-3"
          style={{
            color: 'var(--ui-fg)',
            borderBottom: '1px solid var(--ui-border)',
          }}
        >
          商品信息
        </h2>
        {sanitizedMarkup ? (
          <div
            className="store-markdown"
            dangerouslySetInnerHTML={sanitizedMarkup}
          />
        ) : (
          <p className="text-[14px]" style={{ color: 'var(--ui-fg-muted)' }}>
            本商品支持付款后自动发放卡密，下单时请填写常用邮箱与查单密码，以便后续查询与提取。
          </p>
        )}
      </div>
    </div>
  );
});
ProductDetailContent.displayName = 'ProductDetailContent';

export const ProductDetailPage: React.FC = () => {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const { siteConfig } = useStore();
  const { showToast } = useToast();

  const [product, setProduct] = useState<Product | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  const [selectedSkuId, setSelectedSkuId] = useState<number>(0);
  const [quantity, setQuantity] = useState(1);
  const [buyerEmail, setBuyerEmail] = useState('');
  const [buyerNote, setBuyerNote] = useState('');
  const [queryPassword, setQueryPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [payChannel, setPayChannel] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const channels = siteConfig?.payment_channels || [];

  useEffect(() => {
    if (!payChannel && channels.length > 0) {
      setPayChannel(channels[0].code);
    }
  }, [channels, payChannel]);

  useEffect(() => {
    if (!slug) return;
    let active = true;
    setLoading(true);
    setErrorMsg('');

    apiRequest<Product>(`/api/v1/products/${encodeURIComponent(slug)}`)
      .then((data) => {
        if (!active) return;
        setProduct(data);
        const firstAvailable =
          data.skus?.find((s) => s.stock > 0) || data.skus?.[0] || null;
        if (firstAvailable) {
          setSelectedSkuId(firstAvailable.id);
        }
      })
      .catch((err) => {
        if (!active) return;
        setErrorMsg(err instanceof Error ? err.message : '商品不存在或已下架');
        setProduct(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [slug]);

  useEffect(() => {
    const siteName = siteConfig?.site_name || 'Faka';
    if (product?.name) {
      setPageMeta(
        `${product.name} - ${siteName}`,
        product.seo_description ||
          product.summary ||
          siteConfig?.seo_description ||
          siteConfig?.site_subtitle ||
          `${product.name}，${product.delivery_type === 'manual' ? '人工发货' : '自动发货'}数字商品。`,
        product.seo_keywords || siteConfig?.seo_keywords
      );
    } else if (!loading) {
      setPageMeta(`商品详情 - ${siteName}`);
    }
  }, [
    product?.name,
    product?.summary,
    product?.seo_description,
    product?.seo_keywords,
    product?.delivery_type,
    loading,
    siteConfig?.site_name,
    siteConfig?.site_subtitle,
    siteConfig?.seo_description,
    siteConfig?.seo_keywords,
  ]);

  const selectedSku: SKU | null = useMemo(() => {
    if (!product?.skus?.length) return null;
    return product.skus.find((s) => s.id === selectedSkuId) || product.skus[0];
  }, [product, selectedSkuId]);

  const maxQty = useMemo(() => {
    if (!selectedSku || selectedSku.stock <= 0) return 1;
    if (selectedSku.max_per_order > 0) {
      return Math.max(1, Math.min(selectedSku.stock, selectedSku.max_per_order));
    }
    return selectedSku.stock;
  }, [selectedSku]);

  const handleSelectSku = (sku: SKU) => {
    setSelectedSkuId(sku.id);
    const nextMax =
      sku.stock <= 0
        ? 1
        : sku.max_per_order > 0
        ? Math.max(1, Math.min(sku.stock, sku.max_per_order))
        : sku.stock;
    setQuantity((q) => Math.min(Math.max(1, q), nextMax));
  };

  const outOfStock = !selectedSku || selectedSku.stock <= 0;
  const subtotalFen = (selectedSku?.price_fen || 0) * quantity;

  const channelStates = useMemo(() => {
    return channels.map((ch) => {
      const chFeeFen = calcChannelFeeFen(
        subtotalFen,
        ch.fee_rate_percent,
        ch.fee_fixed_fen
      );
      const chPayableFen = subtotalFen + chFeeFen;
      const minFen = ch.min_amount_fen ?? 0;
      const maxFen = ch.max_amount_fen ?? 0;
      const belowMin = minFen > 0 && chPayableFen < minFen;
      const aboveMax = maxFen > 0 && chPayableFen > maxFen;
      const limitReason = belowMin
        ? `满 ${formatYuan(minFen)} 可用`
        : aboveMax
        ? `单笔限 ${formatYuan(maxFen)} 内`
        : '';
      return {
        ch,
        chFeeFen,
        chPayableFen,
        belowMin,
        aboveMax,
        eligible: !belowMin && !aboveMax,
        limitReason,
      };
    });
  }, [channels, subtotalFen]);

  const firstEligibleState = useMemo(
    () => channelStates.find((s) => s.eligible) || null,
    [channelStates]
  );

  useEffect(() => {
    if (channelStates.length === 0) return;
    const current = channelStates.find((s) => s.ch.code === payChannel);
    if ((!current || !current.eligible) && firstEligibleState) {
      if (firstEligibleState.ch.code !== payChannel) {
        setPayChannel(firstEligibleState.ch.code);
      }
    }
  }, [channelStates, payChannel, firstEligibleState]);

  const noEligibleChannel = channels.length > 0 && !firstEligibleState;
  const selectedChannelState =
    channelStates.find((s) => s.ch.code === payChannel && s.eligible) ||
    firstEligibleState;

  const feeFen = selectedChannelState?.chFeeFen ?? 0;
  const payableFen = subtotalFen + feeFen;
  const savedFen =
    selectedSku && selectedSku.original_price_fen > selectedSku.price_fen
      ? (selectedSku.original_price_fen - selectedSku.price_fen) * quantity
      : 0;

  const isManualProduct = product?.delivery_type === 'manual';

  const canSubmit =
    !submitting &&
    !outOfStock &&
    channels.length > 0 &&
    !noEligibleChannel &&
    Boolean(selectedChannelState) &&
    buyerEmail.trim().includes('@') &&
    queryPassword.trim().length >= 4 &&
    (!isManualProduct || buyerNote.trim().length > 0);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSku || outOfStock) {
      showToast('当前规格已售罄', 'error');
      return;
    }
    if (!buyerEmail.trim() || !buyerEmail.includes('@')) {
      showToast('请输入有效的接收邮箱', 'error');
      return;
    }
    if (isManualProduct && !buyerNote.trim()) {
      showToast('请填写发货所需的预留信息', 'error');
      return;
    }
    if (queryPassword.trim().length < 4) {
      showToast('查单密码至少 4 位字符', 'error');
      return;
    }
    if (noEligibleChannel || !selectedChannelState) {
      showToast('当前订单金额超出可用支付渠道的单笔限额，请调整购买数量', 'error');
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
          buyer_note: isManualProduct ? buyerNote.trim() : '',
          query_password: queryPassword.trim(),
          pay_channel: selectedChannelState.ch.code,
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
        crypto_amount: res.crypto_amount,
        crypto_currency: res.crypto_currency,
        crypto_network: res.crypto_network,
        crypto_address: res.crypto_address,
        binance_uid: res.binance_uid,
        binance_qr_image: res.binance_qr_image,
      });

      navigate(`/order/${encodeURIComponent(res.order_no)}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '下单失败，请重试', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse" aria-busy="true" aria-label="加载中">
        <div
          className="h-4 w-48 rounded-[6px]"
          style={{ backgroundColor: 'var(--ui-bg-subtle)' }}
        />
        <div className="grid grid-cols-1 lg:grid-cols-[1.12fr_0.88fr] gap-6 sm:gap-8 items-start">
          {/* Left column skeleton */}
          <div className="space-y-6 min-w-0">
            <div
              className="rounded-[22px] overflow-hidden"
              style={{
                backgroundColor: 'var(--ui-surface)',
                border: '1px solid var(--ui-border-strong)',
              }}
            >
              <div
                className="aspect-[16/8] sm:aspect-[16/7] w-full"
                style={{ backgroundColor: 'var(--ui-bg-subtle)' }}
              />
              <div className="p-5 sm:p-7 space-y-3">
                <div
                  className="h-7 w-2/3 rounded-[8px]"
                  style={{ backgroundColor: 'var(--ui-sunken-strong)' }}
                />
                <div
                  className="h-4 w-full rounded-[6px]"
                  style={{ backgroundColor: 'var(--ui-bg-subtle)' }}
                />
                <div
                  className="h-4 w-3/4 rounded-[6px]"
                  style={{ backgroundColor: 'var(--ui-bg-subtle)' }}
                />
              </div>
            </div>
            <div
              className="rounded-[22px] p-5 sm:p-7 space-y-3"
              style={{
                backgroundColor: 'var(--ui-surface)',
                border: '1px solid var(--ui-border-strong)',
              }}
            >
              <div
                className="h-5 w-36 rounded-[6px]"
                style={{ backgroundColor: 'var(--ui-sunken-strong)' }}
              />
              <div
                className="h-3.5 w-full rounded-[6px]"
                style={{ backgroundColor: 'var(--ui-bg-subtle)' }}
              />
              <div
                className="h-3.5 w-5/6 rounded-[6px]"
                style={{ backgroundColor: 'var(--ui-bg-subtle)' }}
              />
              <div
                className="h-3.5 w-2/3 rounded-[6px]"
                style={{ backgroundColor: 'var(--ui-bg-subtle)' }}
              />
            </div>
          </div>

          {/* Right checkout card skeleton */}
          <div
            className="rounded-[22px] p-5 sm:p-6 space-y-5"
            style={{
              backgroundColor: 'var(--ui-surface)',
              border: '1px solid var(--ui-border-strong)',
            }}
          >
            <div
              className="pb-4 flex items-center justify-between gap-3"
              style={{ borderBottom: '1px solid var(--ui-border)' }}
            >
              <div
                className="h-8 w-28 rounded-[8px]"
                style={{ backgroundColor: 'var(--ui-sunken-strong)' }}
              />
              <div
                className="h-6 w-24 rounded-full"
                style={{ backgroundColor: 'var(--ui-bg-subtle)' }}
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div
                className="h-16 rounded-[10px]"
                style={{ backgroundColor: 'var(--ui-bg-subtle)' }}
              />
              <div
                className="h-16 rounded-[10px]"
                style={{ backgroundColor: 'var(--ui-bg-subtle)' }}
              />
            </div>
            <div
              className="h-10 w-full rounded-[10px]"
              style={{ backgroundColor: 'var(--ui-bg-subtle)' }}
            />
            <div
              className="h-10 w-full rounded-[10px]"
              style={{ backgroundColor: 'var(--ui-bg-subtle)' }}
            />
            <div
              className="h-12 w-full rounded-[10px]"
              style={{ backgroundColor: 'var(--ui-bg-subtle)' }}
            />
            <div
              className="h-11 w-full rounded-[10px]"
              style={{ backgroundColor: 'var(--ui-sunken-strong)' }}
            />
          </div>
        </div>
      </div>
    );
  }

  if (errorMsg || !product) {
    return (
      <div
        className="rounded-[22px] p-12 text-center space-y-4"
        style={{
          backgroundColor: 'var(--ui-surface)',
          border: '1px solid var(--ui-border-strong)',
        }}
      >
        <h1 className="ui-serif text-[22px]" style={{ color: 'var(--ui-fg)' }}>
          {errorMsg || '商品不存在或已下架'}
        </h1>
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 h-10 px-4 rounded-[10px] text-[13.5px] font-medium"
          style={{
            backgroundColor: 'var(--ui-primary)',
            color: 'var(--ui-fg-on-primary)',
          }}
        >
          <ArrowLeft className="w-4 h-4" />
          <span>返回商品列表</span>
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Breadcrumb */}
      <div className="flex items-center gap-2 text-[13px]" style={{ color: 'var(--ui-fg-muted)' }}>
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 hover:underline underline-offset-4"
          style={{ color: 'var(--ui-fg-secondary)' }}
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>首页</span>
        </Link>
        {product.category_name && (
          <>
            <span>/</span>
            <span>{product.category_name}</span>
          </>
        )}
        <span>/</span>
        <span className="truncate" style={{ color: 'var(--ui-fg)' }}>
          {product.name}
        </span>
      </div>

      {/* Main Two-Column Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-[1.12fr_0.88fr] gap-6 sm:gap-8 items-start">
        {/* Left: Memoized Product Overview & Markdown Description (never re-renders on SKU switch) */}
        <ProductDetailContent product={product} />

        {/* Right: Sticky Checkout Card */}
        <form
          onSubmit={handleSubmit}
          className="rounded-[22px] p-5 sm:p-6 space-y-5 lg:sticky lg:top-24 min-w-0"
          style={{
            backgroundColor: 'var(--ui-surface)',
            border: '1px solid var(--ui-border-strong)',
            boxShadow: 'var(--ui-shadow-sm)',
          }}
        >
          {/* Live Selected SKU Price Header */}
          <div
            className="pb-4 min-h-[52px] flex items-center justify-between gap-3 flex-wrap"
            style={{ borderBottom: '1px solid var(--ui-border)' }}
          >
            <div className="flex items-baseline gap-2">
              <span
                className="ui-serif ui-tabular text-[32px] font-semibold leading-none"
                style={{ color: 'var(--ui-fg)' }}
              >
                {selectedSku ? formatYuan(selectedSku.price_fen) : '—'}
              </span>
              {selectedSku && selectedSku.original_price_fen > selectedSku.price_fen && (
                <span
                  className="text-[14px] line-through ui-tabular"
                  style={{ color: 'var(--ui-fg-faint)' }}
                >
                  {formatYuan(selectedSku.original_price_fen)}
                </span>
              )}
            </div>

            {selectedSku && (selectedSku.stock <= 0 || product.stock_display_mode !== 'hidden') && (
              <span
                className="text-[12px] font-medium px-2.5 py-1 rounded-full ui-tabular"
                style={
                  selectedSku.stock <= 0
                    ? {
                        backgroundColor: 'var(--ui-danger-subtle)',
                        color: 'var(--ui-danger)',
                      }
                    : product.stock_display_mode === 'status' &&
                      product.delivery_type !== 'manual' &&
                      selectedSku.stock_level === 'low'
                    ? {
                        backgroundColor: 'var(--ui-warning-subtle)',
                        color: 'var(--ui-warning)',
                      }
                    : {
                        backgroundColor: 'var(--ui-success-subtle)',
                        color: 'var(--ui-success)',
                      }
                }
              >
                {selectedSku.stock <= 0
                  ? '该规格已售罄'
                  : product.delivery_type === 'manual'
                  ? '有货'
                  : product.stock_display_mode === 'status'
                  ? selectedSku.stock_level === 'high'
                    ? '有库存'
                    : '库存紧张'
                  : `当前库存 ${selectedSku.stock} 件`}
              </span>
            )}
          </div>

          {/* SKU Selector (hidden when single SKU has blank name) */}
          {(product.skus || []).length > 0 &&
            !(
              (product.skus || []).length === 1 &&
              !(product.skus[0].name || '').trim()
            ) && (
              <div>
                <label
                  className="block text-[13px] font-medium mb-2.5"
                  style={{ color: 'var(--ui-fg)' }}
                >
                  选择规格
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {(product.skus || []).map((sku) => {
                    const active = selectedSku?.id === sku.id;
                    const soldOut = sku.stock <= 0;
                    const skuLabel = (sku.name || '').trim() || '默认';
                    return (
                      <button
                        key={sku.id}
                        type="button"
                        onClick={() => handleSelectSku(sku)}
                        className="text-left p-3 rounded-[10px] transition-colors duration-150 cursor-pointer focus:outline-none focus-visible:outline-none"
                        style={{
                          backgroundColor: active
                            ? 'var(--ui-bg-subtle)'
                            : 'var(--ui-surface)',
                          border: active
                            ? '1px solid var(--ui-accent)'
                            : '1px solid var(--ui-border-strong)',
                          boxShadow: active ? '0 0 0 1px var(--ui-accent)' : 'none',
                          opacity: soldOut && !active ? 0.6 : 1,
                        }}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className="text-[13.5px] font-medium truncate"
                            style={{ color: 'var(--ui-fg)' }}
                          >
                            {skuLabel}
                          </span>
                          <Check
                            className={`w-3.5 h-3.5 shrink-0 transition-opacity duration-150 ${
                              active ? 'opacity-100' : 'opacity-0'
                            }`}
                            style={{ color: 'var(--ui-accent-fg)' }}
                            aria-hidden="true"
                          />
                        </div>
                        <div className="mt-1 flex items-center justify-between gap-2 text-[12px] ui-tabular">
                          <span style={{ color: 'var(--ui-fg-secondary)' }}>
                            {formatYuan(sku.price_fen)}
                          </span>
                          {(soldOut || product.stock_display_mode !== 'hidden') && (
                            <span
                              style={{
                                color: soldOut
                                  ? 'var(--ui-danger)'
                                  : product.stock_display_mode === 'status' &&
                                    product.delivery_type !== 'manual' &&
                                    sku.stock_level === 'low'
                                  ? 'var(--ui-warning)'
                                  : 'var(--ui-fg-muted)',
                              }}
                            >
                              {soldOut
                                ? '已售罄'
                                : product.delivery_type === 'manual'
                                ? '有货'
                                : product.stock_display_mode === 'status'
                                ? sku.stock_level === 'high'
                                  ? '有库存'
                                  : '库存紧张'
                                : `余 ${sku.stock}`}
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

          {/* Quantity Stepper */}
          <div className="flex items-center justify-between gap-4">
            <div>
              <label
                htmlFor="checkout-qty"
                className="block text-[13px] font-medium"
                style={{ color: 'var(--ui-fg)' }}
              >
                购买数量
              </label>
              <span
                className="block min-h-[18px] text-[12px] ui-tabular"
                style={{ color: 'var(--ui-fg-muted)' }}
              >
                {selectedSku && selectedSku.max_per_order > 0
                  ? `单笔限购 ${selectedSku.max_per_order} 件`
                  : '不限单笔购买数量'}
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={quantity <= 1 || outOfStock}
                onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                className="w-9 h-9 rounded-[10px] inline-flex items-center justify-center transition-colors cursor-pointer disabled:opacity-40"
                style={{
                  backgroundColor: 'var(--ui-bg-subtle)',
                  border: '1px solid var(--ui-border-strong)',
                  color: 'var(--ui-fg)',
                }}
                aria-label="减少购买数量"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <input
                id="checkout-qty"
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
                className="ui-input h-9 w-16 text-center text-[14px] ui-tabular"
              />
              <button
                type="button"
                disabled={quantity >= maxQty || outOfStock}
                onClick={() => setQuantity((q) => Math.min(maxQty, q + 1))}
                className="w-9 h-9 rounded-[10px] inline-flex items-center justify-center transition-colors cursor-pointer disabled:opacity-40"
                style={{
                  backgroundColor: 'var(--ui-bg-subtle)',
                  border: '1px solid var(--ui-border-strong)',
                  color: 'var(--ui-fg)',
                }}
                aria-label="增加购买数量"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Buyer Reserved Info (Manual delivery products only) */}
          {isManualProduct && (
            <div>
              <label
                htmlFor="buyer-note"
                className="block text-[13px] font-medium mb-1.5"
                style={{ color: 'var(--ui-fg)' }}
              >
                预留信息 <span style={{ color: 'var(--ui-danger)' }}>*</span>
              </label>
              <textarea
                id="buyer-note"
                required
                rows={2}
                maxLength={500}
                value={buyerNote}
                onChange={(e) => setBuyerNote(e.target.value)}
                placeholder={
                  product?.manual_note_prompt?.trim() ||
                  '请填写充值账号、联系微信/TG 等发货所需信息'
                }
                className="ui-input w-full px-3.5 py-2.5 text-[14px] leading-relaxed resize-y"
              />
              <p className="mt-1 text-[12px]" style={{ color: 'var(--ui-fg-muted)' }}>
                {product?.manual_note_prompt?.trim()
                  ? '该商品为手动发货，请按提示准确填写，提交后将加密保存仅商家可见。'
                  : '该商品为手动发货，请准确填写用于发货或充值的账号/联系方式，加密保存仅商家可见。'}
              </p>
            </div>
          )}

          {/* Buyer Email */}
          <div>
            <label
              htmlFor="buyer-email"
              className="block text-[13px] font-medium mb-1.5"
              style={{ color: 'var(--ui-fg)' }}
            >
              接收邮箱
            </label>
            <input
              id="buyer-email"
              type="email"
              required
              autoComplete="email"
              value={buyerEmail}
              onChange={(e) => setBuyerEmail(e.target.value)}
              placeholder="your@email.com"
              className="ui-input h-10 w-full px-3.5 text-[14px]"
            />
          </div>

          {/* Query Password */}
          <div>
            <label
              htmlFor="query-password"
              className="block text-[13px] font-medium mb-1.5"
              style={{ color: 'var(--ui-fg)' }}
            >
              查单密码
            </label>
            <div className="relative">
              <input
                id="query-password"
                type={showPassword ? 'text' : 'password'}
                required
                minLength={4}
                value={queryPassword}
                onChange={(e) => setQueryPassword(e.target.value)}
                placeholder="请设置至少 4 位查单密码"
                className="ui-input h-10 w-full pl-3.5 pr-10 text-[14px]"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 opacity-60 hover:opacity-100 cursor-pointer"
                aria-label={showPassword ? '隐藏密码' : '显示密码'}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <p className="mt-1.5 text-[12px]" style={{ color: 'var(--ui-fg-muted)' }}>
              用于后续凭订单号或邮箱查询订单与提取卡密，请牢记。
            </p>
          </div>

          {/* Payment Channel Selector */}
          <div>
            <label
              className="block text-[13px] font-medium mb-2"
              style={{ color: 'var(--ui-fg)' }}
            >
              支付方式
            </label>
            {channels.length === 0 ? (
              <div
                className="rounded-[10px] p-3.5 text-[13px]"
                style={{
                  backgroundColor: 'var(--ui-bg-subtle)',
                  border: '1px solid var(--ui-border)',
                  color: 'var(--ui-fg-muted)',
                }}
              >
                站长暂未开启任何支付通道，请稍后再试或联系支持。
              </div>
            ) : (
              <div className="space-y-2">
                {channelStates.map(({ ch, eligible, limitReason }) => {
                  const active = eligible && selectedChannelState?.ch.code === ch.code;
                  const feeTag = formatChannelFeeTag(ch.fee_rate_percent, ch.fee_fixed_fen);
                  return (
                    <button
                      key={ch.code}
                      type="button"
                      disabled={!eligible}
                      onClick={() => {
                        if (eligible) setPayChannel(ch.code);
                      }}
                      className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-[10px] text-left transition-colors duration-150 focus:outline-none focus-visible:outline-none ${
                        eligible ? 'cursor-pointer' : 'opacity-55 cursor-not-allowed'
                      }`}
                      style={{
                        backgroundColor: active
                          ? 'var(--ui-bg-subtle)'
                          : 'var(--ui-surface)',
                        border: active
                          ? '1px solid var(--ui-accent)'
                          : '1px solid var(--ui-border-strong)',
                        boxShadow: active ? '0 0 0 1px var(--ui-accent)' : 'none',
                      }}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {ch.icon_url?.trim() ? (
                          <img
                            src={ch.icon_url}
                            alt={ch.name}
                            className="w-5 h-5 rounded-[4px] object-contain shrink-0"
                          />
                        ) : ch.mode === 'qrcode' ? (
                          <QrCode className="w-4 h-4 shrink-0" style={{ color: 'var(--ui-fg-secondary)' }} />
                        ) : ch.mode === 'crypto' ? (
                          <Coins className="w-4 h-4 shrink-0" style={{ color: 'var(--ui-accent-fg)' }} />
                        ) : ch.mode === 'binance' ? (
                          <Wallet className="w-4 h-4 shrink-0" style={{ color: 'var(--ui-accent-fg)' }} />
                        ) : ch.mode === 'mock' ? (
                          <Sparkles className="w-4 h-4 shrink-0" style={{ color: 'var(--ui-accent-fg)' }} />
                        ) : (
                          <CreditCard className="w-4 h-4 shrink-0" style={{ color: 'var(--ui-fg-secondary)' }} />
                        )}
                        <div className="min-w-0 flex items-center gap-1.5 flex-wrap">
                          <span
                            className="text-[13.5px] font-medium truncate"
                            style={{ color: 'var(--ui-fg)' }}
                          >
                            {ch.name}
                          </span>
                          {feeTag && (
                            <span
                              className="text-[11px] ui-tabular shrink-0"
                              style={{ color: 'var(--ui-fg-muted)' }}
                            >
                              {feeTag}
                            </span>
                          )}
                        </div>
                      </div>
                      <span
                        className="text-[11.5px] px-2 py-0.5 rounded-full shrink-0 ui-tabular"
                        style={{
                          backgroundColor: !eligible
                            ? 'var(--ui-bg-subtle)'
                            : active
                            ? 'var(--ui-accent-wash)'
                            : 'var(--ui-bg-subtle)',
                          color: !eligible
                            ? 'var(--ui-fg-muted)'
                            : active
                            ? 'var(--ui-accent-fg)'
                            : 'var(--ui-fg-muted)',
                        }}
                      >
                        {eligible ? getChannelModeLabel(ch.mode) : limitReason}
                      </span>
                    </button>
                  );
                })}
                {noEligibleChannel && (
                  <p
                    className="text-[12.5px] leading-relaxed pt-1"
                    style={{ color: 'var(--ui-danger)' }}
                  >
                    当前订单金额超出可用支付渠道的单笔限额，请调整购买数量。
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Total & Primary Submit Button */}
          <div
            className="pt-4 space-y-3"
            style={{ borderTop: '1px solid var(--ui-border)' }}
          >
            {feeFen > 0 && (
              <div className="flex items-center justify-between gap-2 text-[13px]">
                <span style={{ color: 'var(--ui-fg-muted)' }}>渠道手续费</span>
                <span className="ui-tabular font-medium" style={{ color: 'var(--ui-fg-secondary)' }}>
                  +{formatYuan(feeFen)}
                </span>
              </div>
            )}

            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[13.5px]" style={{ color: 'var(--ui-fg-secondary)' }}>
                应付总额
              </span>
              <div className="flex items-baseline gap-2">
                {savedFen > 0 && (
                  <span
                    className="text-[11.5px] px-2 py-0.5 rounded-full ui-tabular"
                    style={{
                      backgroundColor: 'var(--ui-accent-wash)',
                      color: 'var(--ui-accent-fg)',
                    }}
                  >
                    已省 {formatYuan(savedFen)}
                  </span>
                )}
                <span
                  className="ui-serif ui-tabular text-[26px] font-semibold"
                  style={{ color: 'var(--ui-fg)' }}
                >
                  {formatYuan(payableFen)}
                </span>
              </div>
            </div>

            <button
              type="submit"
              disabled={!canSubmit}
              className="w-full h-11 rounded-[10px] text-[14.5px] font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:cursor-not-allowed"
              style={{
                backgroundColor: canSubmit
                  ? 'var(--ui-primary)'
                  : 'var(--ui-disabled-bg)',
                color: canSubmit
                  ? 'var(--ui-fg-on-primary)'
                  : 'var(--ui-disabled-fg)',
              }}
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>
                {outOfStock
                  ? '当前规格已售罄'
                  : submitting
                  ? '正在创建订单…'
                  : '提交订单并支付'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
