import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import QRCode from 'qrcode';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { apiRequest, copyToClipboard, formatDateTime, formatYuan } from '../../lib/api';
import { useToast } from '../../components/ui/Toast';
import type { OrderStatusResponse } from '../../types/api';
import {
  getOrderDeliveryToken,
  getOrderPayMeta,
  saveOrderDeliveryToken,
  saveRecentOrder,
  useStore,
} from '../StoreContext';
import { setPageMeta } from '../seo';
import { CardDeliveryBox, PostPaymentNoteCard } from '../components/CardDeliveryBox';

const STATUS_META: Record<
  OrderStatusResponse['status'],
  { label: string; bg: string; fg: string }
> = {
  pending: {
    label: '待支付',
    bg: 'var(--ui-warning-subtle)',
    fg: 'var(--ui-warning)',
  },
  paid: {
    label: '已支付，发卡中',
    bg: 'var(--ui-info-subtle)',
    fg: 'var(--ui-info)',
  },
  delivered: {
    label: '已完成发卡',
    bg: 'var(--ui-success-subtle)',
    fg: 'var(--ui-success)',
  },
  expired: {
    label: '已超时过期',
    bg: 'var(--ui-bg-subtle)',
    fg: 'var(--ui-fg-muted)',
  },
  closed: {
    label: '已关闭',
    bg: 'var(--ui-bg-subtle)',
    fg: 'var(--ui-fg-muted)',
  },
  refunded: {
    label: '已退款',
    bg: 'var(--ui-danger-subtle)',
    fg: 'var(--ui-danger)',
  },
};

function formatCountdown(msLeft: number): string {
  if (msLeft <= 0) return '00:00';
  const totalSec = Math.floor(msLeft / 1000);
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const OrderPage: React.FC = () => {
  const { orderNo = '' } = useParams<{ orderNo: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const { siteConfig } = useStore();
  const { showToast } = useToast();

  // Read token from URL (?token=...) or sessionStorage, preserve in memory, and scrub from URL bar
  const [tokenState, setTokenState] = useState<{ orderNo: string; token: string }>(() => {
    const fromUrl = searchParams.get('token') || '';
    if (fromUrl && orderNo) {
      saveOrderDeliveryToken(orderNo, fromUrl);
      return { orderNo, token: fromUrl };
    }
    return { orderNo, token: getOrderDeliveryToken(orderNo) };
  });

  const deliveryToken = useMemo(() => {
    const fromUrl = searchParams.get('token') || '';
    if (fromUrl) return fromUrl;
    if (tokenState.orderNo === orderNo && tokenState.token) return tokenState.token;
    return getOrderDeliveryToken(orderNo);
  }, [orderNo, searchParams, tokenState]);

  useEffect(() => {
    const fromUrl = searchParams.get('token') || '';
    if (fromUrl && orderNo) {
      saveOrderDeliveryToken(orderNo, fromUrl);
      setTokenState({ orderNo, token: fromUrl });
      const next = new URLSearchParams(searchParams);
      next.delete('token');
      setSearchParams(next, { replace: true });
      return;
    }
    const stored = getOrderDeliveryToken(orderNo);
    setTokenState((prev) =>
      prev.orderNo === orderNo && prev.token ? prev : { orderNo, token: stored }
    );
  }, [orderNo, searchParams, setSearchParams]);

  const payMeta = useMemo(() => getOrderPayMeta(orderNo), [orderNo]);

  const [order, setOrder] = useState<OrderStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [mockPaying, setMockPaying] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [copiedOrderNo, setCopiedOrderNo] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const fetchStatus = useCallback(
    async (manual = false) => {
      if (!orderNo) return;
      if (manual) setRefreshing(true);
      try {
        const qs = deliveryToken ? `?token=${encodeURIComponent(deliveryToken)}` : '';
        const data = await apiRequest<OrderStatusResponse>(
          `/api/v1/orders/${encodeURIComponent(orderNo)}/status${qs}`
        );
        if (!mountedRef.current) return;
        setOrder(data);
        saveRecentOrder({
          order_no: data.order_no,
          product_name: data.product_name,
          sku_name: data.sku_name,
          total_amount_fen: data.total_amount_fen,
          buyer_email: data.buyer_email,
          delivery_token: deliveryToken || undefined,
        });
        setErrorMsg('');
      } catch (err) {
        if (!mountedRef.current) return;
        setErrorMsg(err instanceof Error ? err.message : '获取订单状态失败');
      } finally {
        if (mountedRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [orderNo, deliveryToken]
  );

  // Initial fetch
  useEffect(() => {
    setLoading(true);
    void fetchStatus(false);
  }, [fetchStatus]);

  // Update document title & description
  useEffect(() => {
    const siteName = siteConfig?.site_name || 'Faka';
    setPageMeta(`订单详情 - ${siteName}`, `${siteName} 订单支付与卡密交付页面。`);
  }, [siteConfig?.site_name]);

  // Poll every 2.5s while pending or paid
  useEffect(() => {
    if (!order || (order.status !== 'pending' && order.status !== 'paid')) {
      return;
    }
    const timer = window.setInterval(() => {
      void fetchStatus(false);
    }, 2500);
    return () => window.clearInterval(timer);
  }, [order?.status, fetchStatus]);

  // Live countdown ticker while pending
  useEffect(() => {
    if (!order || order.status !== 'pending') return;
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [order?.status]);

  const cryptoAmount = order?.crypto_amount || payMeta?.crypto_amount || '';
  const cryptoCurrency = order?.crypto_currency || payMeta?.crypto_currency || 'USDT';
  const cryptoNetwork = order?.crypto_network || payMeta?.crypto_network || '';
  const cryptoAddress = order?.crypto_address || payMeta?.crypto_address || '';
  const binanceUid =
    order?.binance_uid ||
    payMeta?.binance_uid ||
    (cryptoNetwork === 'BINANCE_PAY' ? cryptoAddress : '');
  const binanceQrImage = order?.binance_qr_image || payMeta?.binance_qr_image || '';

  const rawQrCode = order?.qr_code || payMeta?.qr_code || '';
  const candidatePayUrl = (order?.pay_url || payMeta?.pay_url || '').trim();
  const safePayUrl = /^https?:\/\//i.test(candidatePayUrl) ? candidatePayUrl : '';

  const effectivePayMode =
    payMeta?.pay_mode ||
    (order?.pay_channel === 'binance_c2c' || cryptoNetwork === 'BINANCE_PAY'
      ? 'binance'
      : order?.pay_channel?.startsWith('usdt_') || (cryptoAmount && cryptoAddress)
      ? 'crypto'
      : order?.pay_channel === 'mock'
      ? 'mock'
      : rawQrCode && !safePayUrl
      ? 'qrcode'
      : safePayUrl
      ? 'redirect'
      : rawQrCode
      ? 'qrcode'
      : undefined);

  // Generate QR code data URL for qrcode mode (rawQrCode) or crypto mode (cryptoAddress)
  useEffect(() => {
    const rawQr =
      effectivePayMode === 'crypto' ? cryptoAddress : rawQrCode;
    if (!rawQr) {
      setQrDataUrl('');
      return;
    }
    let active = true;
    QRCode.toDataURL(rawQr, {
      width: 240,
      margin: 2,
      color: {
        dark: '#141413',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [effectivePayMode, cryptoAddress, rawQrCode]);

  const handleCopyField = async (key: string, value: string, label: string) => {
    if (!value) return;
    const ok = await copyToClipboard(value);
    if (ok) {
      setCopiedField(key);
      showToast(`${label}已复制`, 'success');
      window.setTimeout(() => setCopiedField((cur) => (cur === key ? null : cur)), 1800);
    } else {
      showToast('复制失败，请手动选中复制', 'error');
    }
  };

  const handleCopyOrderNo = async () => {
    if (!orderNo) return;
    const ok = await copyToClipboard(orderNo);
    if (ok) {
      setCopiedOrderNo(true);
      showToast('订单号已复制', 'success');
      window.setTimeout(() => setCopiedOrderNo(false), 1800);
    } else {
      showToast('复制失败，请手动复制', 'error');
    }
  };

  const handleMockPay = async () => {
    if (!orderNo) return;
    setMockPaying(true);
    try {
      await apiRequest('/api/v1/payments/mock/pay', {
        method: 'POST',
        body: JSON.stringify({
          order_no: orderNo,
          token: deliveryToken,
        }),
      });
      showToast('模拟支付成功，正在提取卡密…', 'success');
      await fetchStatus(true);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '模拟支付失败', 'error');
    } finally {
      setMockPaying(false);
    }
  };

  const expiresMs = order?.expires_at ? new Date(order.expires_at).getTime() : 0;
  const msLeft = expiresMs > 0 ? Math.max(0, expiresMs - nowMs) : 0;

  const channelDisplayName = useMemo(() => {
    if (!order?.pay_channel) return '—';
    const found = siteConfig?.payment_channels?.find((c) => c.code === order.pay_channel);
    return found?.name || order.pay_channel;
  }, [order?.pay_channel, siteConfig?.payment_channels]);

  if (loading) {
    return (
      <div
        className="max-w-[780px] mx-auto space-y-6 animate-pulse"
        aria-busy="true"
        aria-label="加载中"
      >
        <div className="flex items-center justify-between gap-3">
          <div
            className="h-4 w-24 rounded-[6px]"
            style={{ backgroundColor: 'var(--ui-bg-subtle)' }}
          />
          <div
            className="h-8 w-20 rounded-[8px]"
            style={{ backgroundColor: 'var(--ui-bg-subtle)' }}
          />
        </div>
        <div
          className="rounded-[24px] overflow-hidden"
          style={{
            backgroundColor: 'var(--ui-surface)',
            border: '1px solid var(--ui-border-strong)',
          }}
        >
          <div
            className="p-5 sm:p-7 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4"
            style={{ borderBottom: '1px solid var(--ui-border)' }}
          >
            <div className="space-y-3">
              <div
                className="h-5 w-24 rounded-full"
                style={{ backgroundColor: 'var(--ui-bg-subtle)' }}
              />
              <div
                className="h-5 w-56 max-w-full rounded-[6px]"
                style={{ backgroundColor: 'var(--ui-sunken-strong)' }}
              />
            </div>
            <div
              className="h-8 w-24 rounded-[8px]"
              style={{ backgroundColor: 'var(--ui-sunken-strong)' }}
            />
          </div>
          <div
            className="px-5 sm:px-7 py-4 grid grid-cols-1 sm:grid-cols-3 gap-3"
            style={{
              backgroundColor: 'var(--ui-bg-subtle)',
              borderBottom: '1px solid var(--ui-border)',
            }}
          >
            <div className="h-4 w-32 rounded-[6px]" style={{ backgroundColor: 'var(--ui-sunken-strong)' }} />
            <div className="h-4 w-20 rounded-[6px]" style={{ backgroundColor: 'var(--ui-sunken-strong)' }} />
            <div className="h-4 w-28 rounded-[6px]" style={{ backgroundColor: 'var(--ui-sunken-strong)' }} />
          </div>
          <div className="p-5 sm:p-7">
            <div
              className="h-48 w-full rounded-[18px]"
              style={{ backgroundColor: 'var(--ui-bg-subtle)' }}
            />
          </div>
        </div>
      </div>
    );
  }

  if (errorMsg || !order) {
    return (
      <div
        className="max-w-[640px] mx-auto rounded-[22px] p-10 text-center space-y-4"
        style={{
          backgroundColor: 'var(--ui-surface)',
          border: '1px solid var(--ui-border-strong)',
        }}
      >
        <AlertCircle className="w-8 h-8 mx-auto" style={{ color: 'var(--ui-danger)' }} />
        <h1 className="ui-serif text-[22px]" style={{ color: 'var(--ui-fg)' }}>
          {errorMsg || '未找到该订单'}
        </h1>
        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 h-10 px-4 rounded-[10px] text-[13.5px] font-medium"
            style={{
              backgroundColor: 'var(--ui-primary)',
              color: 'var(--ui-fg-on-primary)',
            }}
          >
            <ArrowLeft className="w-4 h-4" />
            <span>返回首页</span>
          </Link>
          <Link
            to="/query"
            className="inline-flex items-center gap-1.5 h-10 px-4 rounded-[10px] text-[13.5px] font-medium"
            style={{
              backgroundColor: 'var(--ui-bg-subtle)',
              color: 'var(--ui-fg)',
              border: '1px solid var(--ui-border-strong)',
            }}
          >
            <Search className="w-4 h-4" />
            <span>前往订单查询</span>
          </Link>
        </div>
      </div>
    );
  }

  const statusMeta = STATUS_META[order.status] || STATUS_META.pending;

  return (
    <div className="max-w-[780px] mx-auto space-y-6">
      {/* Back link */}
      <div className="flex items-center justify-between gap-3">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-[13.5px] hover:underline underline-offset-4"
          style={{ color: 'var(--ui-fg-secondary)' }}
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>返回商品列表</span>
        </Link>

        <button
          type="button"
          onClick={() => void fetchStatus(true)}
          disabled={refreshing}
          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] text-[12.5px] font-medium cursor-pointer"
          style={{
            backgroundColor: 'var(--ui-surface)',
            color: 'var(--ui-fg-secondary)',
            border: '1px solid var(--ui-border-strong)',
          }}
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          <span>刷新状态</span>
        </button>
      </div>

      {/* Main Order Card */}
      <section
        className="rounded-[24px] overflow-hidden"
        style={{
          backgroundColor: 'var(--ui-surface)',
          border: '1px solid var(--ui-border-strong)',
          boxShadow: 'var(--ui-shadow-sm)',
        }}
      >
        {/* Order Header */}
        <div
          className="p-5 sm:p-7 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4"
          style={{ borderBottom: '1px solid var(--ui-border)' }}
        >
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <span
                className="text-[12px] font-medium px-2.5 py-0.5 rounded-full"
                style={{ backgroundColor: statusMeta.bg, color: statusMeta.fg }}
              >
                {statusMeta.label}
              </span>
              {order.status === 'pending' && expiresMs > 0 && (
                <span
                  className="inline-flex items-center gap-1 text-[12.5px] ui-mono ui-tabular"
                  style={{ color: 'var(--ui-fg-muted)' }}
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>剩余 {formatCountdown(msLeft)}</span>
                </span>
              )}
            </div>

            <div className="mt-2.5 flex items-center gap-2 flex-wrap">
              <h1
                className="ui-mono text-[15px] sm:text-[17px] font-semibold break-all"
                style={{ color: 'var(--ui-fg)' }}
              >
                {order.order_no}
              </h1>
              <button
                type="button"
                onClick={handleCopyOrderNo}
                className="inline-flex items-center gap-1 h-7 px-2 rounded-[8px] text-[12px] cursor-pointer"
                style={{
                  backgroundColor: 'var(--ui-bg-subtle)',
                  color: copiedOrderNo ? 'var(--ui-success)' : 'var(--ui-fg-secondary)',
                }}
              >
                {copiedOrderNo ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                <span>{copiedOrderNo ? '已复制' : '复制单号'}</span>
              </button>
            </div>
          </div>

          <div className="sm:text-right shrink-0">
            <div className="text-[12px]" style={{ color: 'var(--ui-fg-muted)' }}>
              订单金额
            </div>
            <div
              className="ui-serif ui-tabular text-[30px] font-semibold leading-tight"
              style={{ color: 'var(--ui-fg)' }}
            >
              {formatYuan(order.total_amount_fen)}
            </div>
            {(order.fee_amount_fen ?? 0) > 0 && (
              <div
                className="mt-0.5 text-[12px] ui-tabular"
                style={{ color: 'var(--ui-fg-muted)' }}
              >
                （含手续费 {formatYuan(order.fee_amount_fen!)}）
              </div>
            )}
          </div>
        </div>

        {/* Order Meta Summary */}
        <div
          className="px-5 sm:px-7 py-4 grid grid-cols-1 sm:grid-cols-3 gap-3 text-[13px]"
          style={{
            backgroundColor: 'var(--ui-bg-subtle)',
            borderBottom: '1px solid var(--ui-border)',
          }}
        >
          <div>
            <span style={{ color: 'var(--ui-fg-muted)' }}>
              {order.sku_name?.trim() ? '商品与规格：' : '商品名称：'}
            </span>
            <span className="font-medium" style={{ color: 'var(--ui-fg)' }}>
              {order.sku_name?.trim()
                ? `${order.product_name} · ${order.sku_name.trim()}`
                : order.product_name}
            </span>
          </div>
          <div className="ui-tabular">
            <span style={{ color: 'var(--ui-fg-muted)' }}>购买数量：</span>
            <span className="font-medium" style={{ color: 'var(--ui-fg)' }}>
              {order.quantity} 件
            </span>
          </div>
          <div>
            <span style={{ color: 'var(--ui-fg-muted)' }}>支付渠道：</span>
            <span className="font-medium" style={{ color: 'var(--ui-fg)' }}>
              {channelDisplayName}
            </span>
          </div>
        </div>

        {/* Dynamic State Body */}
        <div className="p-5 sm:p-7">
          {/* PENDING STATE */}
          {order.status === 'pending' && (
            <div className="space-y-5">
              {effectivePayMode === 'qrcode' && qrDataUrl && (
                <div className="flex flex-col items-center text-center">
                  <div
                    className="p-3.5 rounded-[18px] bg-white inline-block"
                    style={{
                      border: '1px solid var(--ui-border-strong)',
                      boxShadow: 'var(--ui-shadow-xs)',
                    }}
                  >
                    <img
                      src={qrDataUrl}
                      alt="支付二维码"
                      className="w-[216px] h-[216px] block"
                    />
                  </div>
                  <p
                    className="mt-4 text-[14.5px] font-medium"
                    style={{ color: 'var(--ui-fg)' }}
                  >
                    请使用对应支付 App 扫描上方二维码完成付款
                  </p>
                  <p className="mt-1 text-[13px]" style={{ color: 'var(--ui-fg-muted)' }}>
                    支付成功后页面每 2.5 秒自动检测，无需关闭当前窗口。
                  </p>
                </div>
              )}

              {effectivePayMode === 'redirect' && safePayUrl && (
                <div
                  className="rounded-[18px] p-5 sm:p-6 text-center space-y-4"
                  style={{
                    backgroundColor: 'var(--ui-sunken)',
                    border: '1px solid var(--ui-border)',
                  }}
                >
                  <p className="text-[14.5px] font-medium" style={{ color: 'var(--ui-fg)' }}>
                    请前往第三方收银台完成支付
                  </p>
                  <p className="text-[13px]" style={{ color: 'var(--ui-fg-muted)' }}>
                    支付完成后将自动跳回本页，您也可以在支付后返回此页等待系统自动发货。
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                    <a
                      href={safePayUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 h-11 px-6 rounded-[10px] text-[14px] font-medium"
                      style={{
                        backgroundColor: 'var(--ui-primary)',
                        color: 'var(--ui-fg-on-primary)',
                      }}
                    >
                      <span>前往支付</span>
                      <ExternalLink className="w-4 h-4" />
                    </a>
                    <button
                      type="button"
                      onClick={() => void fetchStatus(true)}
                      className="inline-flex items-center gap-1.5 h-11 px-4 rounded-[10px] text-[13.5px] font-medium cursor-pointer"
                      style={{
                        backgroundColor: 'var(--ui-surface)',
                        color: 'var(--ui-fg)',
                        border: '1px solid var(--ui-border-strong)',
                      }}
                    >
                      <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
                      <span>我已完成支付</span>
                    </button>
                  </div>
                </div>
              )}

              {effectivePayMode === 'crypto' && cryptoAmount && cryptoAddress && (
                <div
                  className="rounded-[18px] p-5 sm:p-6 space-y-5"
                  style={{
                    backgroundColor: 'var(--ui-sunken)',
                    border: '1px solid var(--ui-border)',
                  }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className="text-[12px] font-semibold px-2.5 py-1 rounded-full ui-mono"
                        style={{
                          backgroundColor: 'var(--ui-accent-wash)',
                          color: 'var(--ui-accent-fg)',
                        }}
                      >
                        {cryptoNetwork || 'USDT'}
                      </span>
                      <span
                        className="text-[13px] font-medium"
                        style={{ color: 'var(--ui-fg-secondary)' }}
                      >
                        USDT 链上自动对账
                      </span>
                    </div>
                    {expiresMs > 0 && (
                      <span
                        className="inline-flex items-center gap-1 text-[12.5px] ui-mono ui-tabular"
                        style={{ color: 'var(--ui-fg-muted)' }}
                      >
                        <Clock className="w-3.5 h-3.5" />
                        <span>剩余 {formatCountdown(msLeft)}</span>
                      </span>
                    )}
                  </div>

                  {/* Exact Crypto Amount */}
                  <div
                    className="rounded-[14px] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    style={{
                      backgroundColor: 'var(--ui-surface)',
                      border: '1px solid var(--ui-border-strong)',
                    }}
                  >
                    <div>
                      <div className="text-[12px]" style={{ color: 'var(--ui-fg-muted)' }}>
                        请转账精确金额（含尾数）
                      </div>
                      <div
                        className="mt-1 ui-serif ui-tabular text-[28px] sm:text-[32px] font-semibold leading-none"
                        style={{ color: 'var(--ui-fg)' }}
                      >
                        {cryptoAmount}{' '}
                        <span
                          className="text-[16px] font-medium"
                          style={{ color: 'var(--ui-fg-secondary)' }}
                        >
                          {cryptoCurrency}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCopyField('crypto_amount', cryptoAmount, '精确金额')}
                      className="inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-[10px] text-[13.5px] font-medium shrink-0 cursor-pointer"
                      style={{
                        backgroundColor: 'var(--ui-primary)',
                        color: 'var(--ui-fg-on-primary)',
                      }}
                    >
                      {copiedField === 'crypto_amount' ? (
                        <Check className="w-4 h-4" />
                      ) : (
                        <Copy className="w-4 h-4" />
                      )}
                      <span>{copiedField === 'crypto_amount' ? '已复制' : '复制金额'}</span>
                    </button>
                  </div>

                  {/* Wallet QR + Address */}
                  <div className="flex flex-col sm:flex-row items-center gap-5">
                    {qrDataUrl && (
                      <div
                        className="p-3 rounded-[14px] bg-white shrink-0"
                        style={{
                          border: '1px solid var(--ui-border-strong)',
                          boxShadow: 'var(--ui-shadow-xs)',
                        }}
                      >
                        <img
                          src={qrDataUrl}
                          alt={`${cryptoNetwork || 'USDT'} 收款地址二维码`}
                          className="w-[168px] h-[168px] block"
                        />
                      </div>
                    )}

                    <div className="flex-1 min-w-0 w-full space-y-3">
                      <div>
                        <div className="text-[12px] mb-1.5" style={{ color: 'var(--ui-fg-muted)' }}>
                          {cryptoNetwork || 'USDT'} 收款地址
                        </div>
                        <div
                          className="rounded-[12px] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                          style={{
                            backgroundColor: 'var(--ui-surface)',
                            border: '1px solid var(--ui-border-strong)',
                          }}
                        >
                          <code
                            className="ui-mono text-[13px] break-all select-all"
                            style={{ color: 'var(--ui-fg)' }}
                          >
                            {cryptoAddress}
                          </code>
                          <button
                            type="button"
                            onClick={() => void handleCopyField('crypto_address', cryptoAddress, '收款地址')}
                            className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-[10px] text-[13px] font-medium shrink-0 cursor-pointer"
                            style={{
                              backgroundColor: 'var(--ui-bg-subtle)',
                              color: copiedField === 'crypto_address' ? 'var(--ui-success)' : 'var(--ui-fg)',
                              border: '1px solid var(--ui-border-strong)',
                            }}
                          >
                            {copiedField === 'crypto_address' ? (
                              <Check className="w-3.5 h-3.5" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                            <span>{copiedField === 'crypto_address' ? '已复制' : '复制地址'}</span>
                          </button>
                        </div>
                      </div>

                      <p
                        className="text-[12.5px] leading-relaxed"
                        style={{ color: 'var(--ui-fg-muted)' }}
                      >
                        请务必按上方精确金额转账（含小数尾数）；从交易所提币时请额外加上提现手续费，确保实际到账金额完全一致。链上确认后自动发卡。
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {effectivePayMode === 'binance' && cryptoAmount && (
                <div
                  className="rounded-[18px] p-5 sm:p-6 space-y-5"
                  style={{
                    backgroundColor: 'var(--ui-sunken)',
                    border: '1px solid var(--ui-border)',
                  }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className="inline-flex items-center gap-1.5 text-[12px] font-semibold px-2.5 py-1 rounded-full"
                      style={{
                        backgroundColor: 'var(--ui-accent-wash)',
                        color: 'var(--ui-accent-fg)',
                      }}
                    >
                      币安站内转账 · 0 手续费秒到
                    </span>
                    {expiresMs > 0 && (
                      <span
                        className="inline-flex items-center gap-1 text-[12.5px] ui-mono ui-tabular"
                        style={{ color: 'var(--ui-fg-muted)' }}
                      >
                        <Clock className="w-3.5 h-3.5" />
                        <span>剩余 {formatCountdown(msLeft)}</span>
                      </span>
                    )}
                  </div>

                  {/* Exact Amount */}
                  <div
                    className="rounded-[14px] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    style={{
                      backgroundColor: 'var(--ui-surface)',
                      border: '1px solid var(--ui-border-strong)',
                    }}
                  >
                    <div>
                      <div className="text-[12px]" style={{ color: 'var(--ui-fg-muted)' }}>
                        转账金额（精确到小数尾数）
                      </div>
                      <div
                        className="mt-1 ui-serif ui-tabular text-[28px] sm:text-[32px] font-semibold leading-none"
                        style={{ color: 'var(--ui-fg)' }}
                      >
                        {cryptoAmount}{' '}
                        <span
                          className="text-[16px] font-medium"
                          style={{ color: 'var(--ui-fg-secondary)' }}
                        >
                          {cryptoCurrency}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCopyField('binance_amount', cryptoAmount, '精确金额')}
                      className="inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-[10px] text-[13.5px] font-medium shrink-0 cursor-pointer"
                      style={{
                        backgroundColor: 'var(--ui-primary)',
                        color: 'var(--ui-fg-on-primary)',
                      }}
                    >
                      {copiedField === 'binance_amount' ? (
                        <Check className="w-4 h-4" />
                      ) : (
                        <Copy className="w-4 h-4" />
                      )}
                      <span>{copiedField === 'binance_amount' ? '已复制' : '复制金额'}</span>
                    </button>
                  </div>

                  <div className="flex flex-col sm:flex-row items-center sm:items-start gap-5">
                    {binanceQrImage && (
                      <div
                        className="p-2.5 rounded-[14px] bg-white shrink-0"
                        style={{
                          border: '1px solid var(--ui-border-strong)',
                          boxShadow: 'var(--ui-shadow-xs)',
                        }}
                      >
                        <img
                          src={binanceQrImage}
                          alt="币安收款码"
                          className="w-[172px] h-[172px] object-contain rounded-[8px] block"
                        />
                      </div>
                    )}

                    <div className="flex-1 min-w-0 w-full space-y-3">
                      {binanceUid && (
                        <div
                          className="rounded-[12px] p-3 flex items-center justify-between gap-2.5"
                          style={{
                            backgroundColor: 'var(--ui-surface)',
                            border: '1px solid var(--ui-border-strong)',
                          }}
                        >
                          <div className="min-w-0">
                            <div className="text-[11.5px]" style={{ color: 'var(--ui-fg-muted)' }}>
                              币安收款 UID
                            </div>
                            <code
                              className="ui-mono text-[14px] font-medium break-all select-all"
                              style={{ color: 'var(--ui-fg)' }}
                            >
                              {binanceUid}
                            </code>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleCopyField('binance_uid', binanceUid, '币安 UID')}
                            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-[10px] text-[12.5px] font-medium shrink-0 cursor-pointer"
                            style={{
                              backgroundColor: 'var(--ui-bg-subtle)',
                              color: copiedField === 'binance_uid' ? 'var(--ui-success)' : 'var(--ui-fg)',
                              border: '1px solid var(--ui-border-strong)',
                            }}
                          >
                            {copiedField === 'binance_uid' ? (
                              <Check className="w-3.5 h-3.5" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                            <span>{copiedField === 'binance_uid' ? '已复制' : '复制 UID'}</span>
                          </button>
                        </div>
                      )}

                      <div
                        className="rounded-[12px] p-3 flex items-center justify-between gap-2.5"
                        style={{
                          backgroundColor: 'var(--ui-surface)',
                          border: '1px solid var(--ui-border-strong)',
                        }}
                      >
                        <div className="min-w-0">
                          <div className="text-[11.5px]" style={{ color: 'var(--ui-fg-muted)' }}>
                            转账备注（订单号）
                          </div>
                          <code
                            className="ui-mono text-[13.5px] font-medium break-all select-all"
                            style={{ color: 'var(--ui-fg)' }}
                          >
                            {order.order_no}
                          </code>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleCopyField('binance_note', order.order_no, '订单号')}
                          className="inline-flex items-center gap-1.5 h-9 px-3 rounded-[10px] text-[12.5px] font-medium shrink-0 cursor-pointer"
                          style={{
                            backgroundColor: 'var(--ui-bg-subtle)',
                            color: copiedField === 'binance_note' ? 'var(--ui-success)' : 'var(--ui-fg)',
                            border: '1px solid var(--ui-border-strong)',
                          }}
                        >
                          {copiedField === 'binance_note' ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          <span>{copiedField === 'binance_note' ? '已复制' : '复制订单号'}</span>
                        </button>
                      </div>

                      <p
                        className="text-[12.5px] leading-relaxed"
                        style={{ color: 'var(--ui-fg-muted)' }}
                      >
                        打开币安 App → 资金 → 支付 → 转账，扫描上方收款码或输入 UID，按精确 USDT 金额转账并备注订单号，到账后自动展示卡密。
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {effectivePayMode === 'mock' && (
                <div
                  className="rounded-[18px] p-5 sm:p-6 text-center space-y-4"
                  style={{
                    backgroundColor: 'var(--ui-sunken)',
                    border: '1px solid var(--ui-border)',
                  }}
                >
                  <div
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[12px] font-medium"
                    style={{
                      backgroundColor: 'var(--ui-accent-wash)',
                      color: 'var(--ui-accent-fg)',
                    }}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>测试模拟支付模式</span>
                  </div>
                  <p className="text-[14px]" style={{ color: 'var(--ui-fg-secondary)' }}>
                    点击下方按钮即可模拟支付成功并立即触发自动发卡流程。
                  </p>
                  <div>
                    <button
                      type="button"
                      onClick={handleMockPay}
                      disabled={mockPaying}
                      className="inline-flex items-center justify-center gap-2 h-11 px-6 rounded-[10px] text-[14px] font-medium cursor-pointer disabled:opacity-60"
                      style={{
                        backgroundColor: 'var(--ui-primary)',
                        color: 'var(--ui-fg-on-primary)',
                      }}
                    >
                      {mockPaying && <Loader2 className="w-4 h-4 animate-spin" />}
                      <span>{mockPaying ? '正在处理模拟支付…' : '模拟支付成功'}</span>
                    </button>
                  </div>
                </div>
              )}

              {!(effectivePayMode === 'qrcode' && qrDataUrl) &&
                !(effectivePayMode === 'redirect' && safePayUrl) &&
                !(effectivePayMode === 'crypto' && cryptoAmount && cryptoAddress) &&
                !(effectivePayMode === 'binance' && cryptoAmount) &&
                effectivePayMode !== 'mock' && (
                  <div
                    className="rounded-[18px] p-5 text-center space-y-3"
                    style={{
                      backgroundColor: 'var(--ui-sunken)',
                      border: '1px solid var(--ui-border)',
                    }}
                  >
                    <p className="text-[14px]" style={{ color: 'var(--ui-fg)' }}>
                      订单正在等待支付确认
                    </p>
                    <p className="text-[13px]" style={{ color: 'var(--ui-fg-muted)' }}>
                      若您已在新窗口或手机端完成付款，请稍候片刻或点击上方「刷新状态」。
                    </p>
                  </div>
                )}

              <div
                className="flex items-center justify-center gap-2 text-[12.5px] pt-1"
                style={{ color: 'var(--ui-fg-muted)' }}
              >
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>系统正在自动轮询支付结果…</span>
              </div>
            </div>
          )}

          {/* PAID STATE (Delivering / Awaiting Manual Fulfillment) */}
          {order.status === 'paid' && (
            <div className="py-6 text-center space-y-3">
              {order.delivery_type === 'manual' ? (
                <>
                  <Clock className="w-7 h-7 mx-auto" style={{ color: 'var(--ui-warning)' }} />
                  <h2 className="ui-serif text-[20px]" style={{ color: 'var(--ui-fg)' }}>
                    已收到付款，等待商家手动发货
                  </h2>
                  <p className="text-[13.5px] max-w-[440px] mx-auto leading-relaxed" style={{ color: 'var(--ui-fg-muted)' }}>
                    本商品为人工发货商品，商家处理完成后将自动更新在本页面并发送至您的邮箱。您也可随时凭订单号与查单密码在「订单查询」查看进度。
                  </p>
                  {order.buyer_note && (
                    <div
                      className="mt-3 max-w-[480px] mx-auto rounded-[12px] px-4 py-3 text-left"
                      style={{
                        backgroundColor: 'var(--ui-bg-subtle)',
                        border: '1px solid var(--ui-border)',
                      }}
                    >
                      <div className="text-[12px] mb-1" style={{ color: 'var(--ui-fg-muted)' }}>
                        您的预留信息
                      </div>
                      <div
                        className="text-[13.5px] whitespace-pre-wrap break-words"
                        style={{ color: 'var(--ui-fg)' }}
                      >
                        {order.buyer_note}
                      </div>
                    </div>
                  )}
                  {order.manual_paid_note && (
                    <div className="mt-3 max-w-[480px] mx-auto">
                      <PostPaymentNoteCard title="使用说明" content={order.manual_paid_note} />
                    </div>
                  )}
                </>
              ) : (
                <>
                  <Loader2
                    className="w-7 h-7 animate-spin mx-auto"
                    style={{ color: 'var(--ui-info)' }}
                  />
                  <h2 className="ui-serif text-[20px]" style={{ color: 'var(--ui-fg)' }}>
                    已收到付款，正在分配卡密…
                  </h2>
                  <p className="text-[13.5px]" style={{ color: 'var(--ui-fg-muted)' }}>
                    请稍候片刻，页面将在几秒内自动展示您的卡密。
                  </p>
                </>
              )}
            </div>
          )}

          {/* DELIVERED STATE */}
          {order.status === 'delivered' && (
            <div className="space-y-5">
              <div className="flex items-center gap-2.5">
                <CheckCircle2
                  className="w-5 h-5 shrink-0"
                  style={{ color: 'var(--ui-success)' }}
                />
                <div>
                  <h2
                    className="ui-serif text-[20px] font-semibold"
                    style={{ color: 'var(--ui-fg)' }}
                  >
                    {order.delivery_type === 'manual'
                      ? '支付成功，商家已完成发货'
                      : '支付成功，已完成自动发卡'}
                  </h2>
                  {order.delivered_at && (
                    <p className="text-[12.5px] ui-tabular" style={{ color: 'var(--ui-fg-muted)' }}>
                      发货时间：{formatDateTime(order.delivered_at)}
                    </p>
                  )}
                </div>
              </div>

              {(order.cards && order.cards.length > 0) ||
              (order.delivery_type === 'manual' &&
                (order.token_valid === true ||
                  Boolean(order.delivery_content) ||
                  Boolean(order.delivery_note) ||
                  Boolean(order.manual_paid_note))) ? (
                <CardDeliveryBox
                  cards={order.cards || []}
                  orderNo={order.order_no}
                  deliveryType={order.delivery_type}
                  deliveryContent={order.delivery_content}
                  deliveryNote={order.delivery_note}
                  manualPaidNote={order.manual_paid_note}
                />
              ) : (
                <div
                  className="rounded-[16px] p-5 space-y-3"
                  style={{
                    backgroundColor: 'var(--ui-sunken)',
                    border: '1px solid var(--ui-border-strong)',
                  }}
                >
                  <p className="text-[14px]" style={{ color: 'var(--ui-fg)' }}>
                    当前浏览器会话未携带有效提取凭证（或凭证已过期），出于安全保护未直接展示卡密。
                  </p>
                  <p className="text-[13px]" style={{ color: 'var(--ui-fg-muted)' }}>
                    请点击下方按钮前往「订单查询」，输入下单时设置的查单密码即可随时提取全部卡密。
                  </p>
                  <Link
                    to={`/query?order_no=${encodeURIComponent(order.order_no)}`}
                    className="inline-flex items-center gap-1.5 h-10 px-4 rounded-[10px] text-[13.5px] font-medium"
                    style={{
                      backgroundColor: 'var(--ui-primary)',
                      color: 'var(--ui-fg-on-primary)',
                    }}
                  >
                    <Search className="w-4 h-4" />
                    <span>凭查单密码提取卡密</span>
                  </Link>
                </div>
              )}
            </div>
          )}

          {/* EXPIRED / CLOSED / REFUNDED */}
          {(order.status === 'expired' ||
            order.status === 'closed' ||
            order.status === 'refunded') && (
            <div className="py-6 text-center space-y-4">
              <XCircle
                className="w-8 h-8 mx-auto"
                style={{ color: 'var(--ui-fg-faint)' }}
              />
              <div>
                <h2 className="ui-serif text-[20px]" style={{ color: 'var(--ui-fg)' }}>
                  {order.status === 'expired'
                    ? '该订单已超过支付时限'
                    : order.status === 'refunded'
                    ? '该订单已退款'
                    : '该订单已关闭'}
                </h2>
                <p className="mt-1 text-[13.5px]" style={{ color: 'var(--ui-fg-muted)' }}>
                  如仍需购买，请返回商品页重新下单。
                </p>
              </div>
              <Link
                to="/"
                className="inline-flex items-center gap-1.5 h-10 px-5 rounded-[10px] text-[13.5px] font-medium"
                style={{
                  backgroundColor: 'var(--ui-primary)',
                  color: 'var(--ui-fg-on-primary)',
                }}
              >
                <span>返回首页选购</span>
              </Link>
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
