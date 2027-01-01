import React, { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  Eye,
  EyeOff,
  History,
  Loader2,
  Mail,
  ReceiptText,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { apiRequest, formatDateTime, formatYuan } from '../../lib/api';
import { SegmentedTabs } from '../../components/ui';
import { useToast } from '../../components/ui/Toast';
import type { OrderStatusResponse } from '../../types/api';
import {
  clearRecentOrders,
  getRecentOrders,
  removeRecentOrder,
  saveOrderDeliveryToken,
  saveRecentOrder,
  useStore,
} from '../StoreContext';
import type { RecentOrderRecord } from '../StoreContext';
import { setPageMeta } from '../seo';
import { CardDeliveryBox, PostPaymentNoteCard } from '../components/CardDeliveryBox';

type QueryMode = 'order_no' | 'email';

const STATUS_BADGE: Record<
  OrderStatusResponse['status'],
  { label: string; bg: string; fg: string }
> = {
  pending: {
    label: '待支付',
    bg: 'var(--ui-warning-subtle)',
    fg: 'var(--ui-warning)',
  },
  paid: {
    label: '发卡中',
    bg: 'var(--ui-info-subtle)',
    fg: 'var(--ui-info)',
  },
  delivered: {
    label: '已发卡',
    bg: 'var(--ui-success-subtle)',
    fg: 'var(--ui-success)',
  },
  expired: {
    label: '已过期',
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

export const QueryPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const { siteConfig } = useStore();
  const { showToast } = useToast();

  const initialOrderNo = searchParams.get('order_no') || '';

  const [mode, setMode] = useState<QueryMode>('order_no');
  const [orderNo, setOrderNo] = useState(initialOrderNo);
  const [buyerEmail, setBuyerEmail] = useState('');
  const [queryPassword, setQueryPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [results, setResults] = useState<OrderStatusResponse[]>([]);
  const [errorMsg, setErrorMsg] = useState('');
  const [recentOrders, setRecentOrders] = useState<RecentOrderRecord[]>(() => getRecentOrders());
  const [loadingOrderNo, setLoadingOrderNo] = useState<string | null>(null);
  const [expandedOrder, setExpandedOrder] = useState<OrderStatusResponse | null>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);

  const scrollToResults = () => {
    window.requestAnimationFrame(() => {
      resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  const handleFillRecent = (rec: RecentOrderRecord) => {
    setMode('order_no');
    setOrderNo(rec.order_no);
    window.setTimeout(() => passwordRef.current?.focus(), 0);
  };

  const handleQuickView = async (rec: RecentOrderRecord) => {
    if (!rec.delivery_token) {
      handleFillRecent(rec);
      return;
    }
    if (expandedOrder?.order_no === rec.order_no) {
      setExpandedOrder(null);
      return;
    }
    setLoadingOrderNo(rec.order_no);
    setErrorMsg('');
    try {
      const data = await apiRequest<OrderStatusResponse>(
        `/api/v1/orders/${encodeURIComponent(rec.order_no)}/status?token=${encodeURIComponent(rec.delivery_token)}`
      );
      const isTokenValid =
        typeof data.token_valid === 'boolean'
          ? data.token_valid
          : Boolean(
              (data.cards && data.cards.length > 0) ||
                data.delivery_content ||
                data.delivery_note ||
                data.manual_paid_note
            );
      if (data.status === 'delivered' && !isTokenValid) {
        showToast('免密凭证已过期，请输入查单密码验证查看', 'info');
        handleFillRecent(rec);
        return;
      }
      saveOrderDeliveryToken(rec.order_no, rec.delivery_token);
      saveRecentOrder({
        order_no: data.order_no,
        product_name: data.product_name,
        sku_name: data.sku_name,
        total_amount_fen: data.total_amount_fen,
        buyer_email: data.buyer_email,
        delivery_token: rec.delivery_token,
      });
      setRecentOrders(getRecentOrders());
      setExpandedOrder(data);
    } catch (err) {
      showToast(
        err instanceof Error ? `${err.message}，请使用查单密码查询` : '免密凭证已失效，请输入查单密码查询',
        'error'
      );
      handleFillRecent(rec);
    } finally {
      setLoadingOrderNo(null);
    }
  };

  const handleRemoveRecent = (orderNo: string) => {
    removeRecentOrder(orderNo);
    setRecentOrders(getRecentOrders());
    setExpandedOrder((cur) => (cur?.order_no === orderNo ? null : cur));
  };

  const handleClearRecent = () => {
    clearRecentOrders();
    setRecentOrders([]);
    setExpandedOrder(null);
  };

  useEffect(() => {
    const siteName = siteConfig?.site_name || 'Faka';
    setPageMeta(
      `订单查询 - ${siteName}`,
      `凭订单号或下单邮箱与查单密码，在 ${siteName} 安全查询订单状态并提取卡密。`
    );
  }, [siteConfig?.site_name]);

  const canSubmit =
    !submitting &&
    queryPassword.trim().length >= 4 &&
    (mode === 'order_no'
      ? orderNo.trim().length > 0
      : buyerEmail.trim().includes('@'));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'order_no' && !orderNo.trim()) {
      showToast('请输入订单号', 'error');
      return;
    }
    if (mode === 'email' && !buyerEmail.trim().includes('@')) {
      showToast('请输入有效的下单邮箱', 'error');
      return;
    }
    if (queryPassword.trim().length < 4) {
      showToast('请输入至少 4 位查单密码', 'error');
      return;
    }

    setSubmitting(true);
    setErrorMsg('');
    try {
      const payload =
        mode === 'order_no'
          ? {
              order_no: orderNo.trim(),
              buyer_email: '',
              query_password: queryPassword.trim(),
            }
          : {
              order_no: '',
              buyer_email: buyerEmail.trim(),
              query_password: queryPassword.trim(),
            };

      const data = await apiRequest<OrderStatusResponse[]>('/api/v1/orders/query', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setResults(data || []);
      (data || []).forEach((o) => {
        if (o.delivery_token) {
          saveOrderDeliveryToken(o.order_no, o.delivery_token);
        }
        saveRecentOrder({
          order_no: o.order_no,
          product_name: o.product_name,
          sku_name: o.sku_name,
          total_amount_fen: o.total_amount_fen,
          buyer_email: o.buyer_email,
          delivery_token: o.delivery_token,
        });
      });
      setRecentOrders(getRecentOrders());
      setHasSearched(true);
      scrollToResults();
    } catch (err) {
      const msg = err instanceof Error ? err.message : '查询失败，请核对信息后重试';
      setErrorMsg(msg);
      setResults([]);
      setHasSearched(true);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-[780px] mx-auto space-y-6">
      {/* Header */}
      <section>
        <h1
          className="ui-serif text-[28px] sm:text-[34px] font-medium tracking-tight"
          style={{ color: 'var(--ui-fg)' }}
        >
          订单查询
        </h1>
        <p className="mt-2 text-[14.5px]" style={{ color: 'var(--ui-fg-secondary)' }}>
          为保障您的卡密安全，查询需同时验证「订单号或下单邮箱」以及下单时设置的「查单密码」。
        </p>
      </section>

      {/* Query Form Card */}
      <section
        className="rounded-[22px] p-5 sm:p-7"
        style={{
          backgroundColor: 'var(--ui-surface)',
          border: '1px solid var(--ui-border-strong)',
          boxShadow: 'var(--ui-shadow-xs)',
        }}
      >
        {/* Two-Factor Mode Switch */}
        <SegmentedTabs
          fullWidth
          value={mode}
          onChange={setMode}
          options={[
            {
              value: 'order_no',
              label: (
                <>
                  <ReceiptText className="w-4 h-4 shrink-0" />
                  <span>订单号 + 密码</span>
                </>
              ),
            },
            {
              value: 'email',
              label: (
                <>
                  <Mail className="w-4 h-4 shrink-0" />
                  <span>邮箱 + 密码</span>
                </>
              ),
            },
          ]}
          className="mb-5"
          ariaLabel="查询方式"
        />

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {mode === 'order_no' ? (
              <div>
                <label
                  htmlFor="lookup-order-no"
                  className="block text-[13px] font-medium mb-1.5"
                  style={{ color: 'var(--ui-fg)' }}
                >
                  订单号
                </label>
                <input
                  id="lookup-order-no"
                  type="text"
                  required
                  value={orderNo}
                  onChange={(e) => setOrderNo(e.target.value)}
                  placeholder="例如 FK20261224..."
                  className="ui-input ui-mono h-10 w-full px-3.5 text-[13.5px]"
                />
              </div>
            ) : (
              <div>
                <label
                  htmlFor="lookup-email"
                  className="block text-[13px] font-medium mb-1.5"
                  style={{ color: 'var(--ui-fg)' }}
                >
                  下单邮箱
                </label>
                <input
                  id="lookup-email"
                  type="email"
                  required
                  value={buyerEmail}
                  onChange={(e) => setBuyerEmail(e.target.value)}
                  placeholder="your@email.com"
                  className="ui-input h-10 w-full px-3.5 text-[14px]"
                />
              </div>
            )}

            <div>
              <label
                htmlFor="lookup-password"
                className="block text-[13px] font-medium mb-1.5"
                style={{ color: 'var(--ui-fg)' }}
              >
                查单密码
              </label>
              <div className="relative">
                <input
                  id="lookup-password"
                  ref={passwordRef}
                  type="text"
                  autoComplete="off"
                  data-1p-ignore
                  data-lpignore="true"
                  required
                  minLength={4}
                  value={queryPassword}
                  onChange={(e) => setQueryPassword(e.target.value)}
                  placeholder="下单时设置的查单密码"
                  className="ui-input h-10 w-full pl-3.5 pr-10 text-[14px]"
                  style={{ WebkitTextSecurity: showPwd ? 'none' : 'disc' } as React.CSSProperties}
                />
                <button
                  type="button"
                  onClick={() => setShowPwd((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 opacity-60 hover:opacity-100 cursor-pointer"
                  aria-label={showPwd ? '隐藏密码' : '显示密码'}
                >
                  {showPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
            <span
              className="inline-flex items-center gap-1.5 text-[12.5px]"
              style={{ color: 'var(--ui-fg-muted)' }}
            >
              <ShieldCheck className="w-4 h-4 shrink-0" style={{ color: 'var(--ui-olive)' }} />
              为保障订单隐私安全，请核对信息后查询
            </span>

            <button
              type="submit"
              disabled={!canSubmit}
              className="inline-flex items-center justify-center gap-2 h-10 px-6 rounded-[10px] text-[14px] leading-none font-medium transition-colors cursor-pointer disabled:cursor-not-allowed"
              style={{
                backgroundColor: canSubmit ? 'var(--ui-primary)' : 'var(--ui-disabled-bg)',
                color: canSubmit ? 'var(--ui-fg-on-primary)' : 'var(--ui-disabled-fg)',
              }}
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Search className="w-4 h-4" />
              )}
              <span>{submitting ? '正在查询…' : '立即查询'}</span>
            </button>
          </div>
        </form>
      </section>

      {/* Results & Error Section (always above Recent Orders so detail is immediately visible) */}
      {(errorMsg || (hasSearched && !errorMsg) || results.length > 0) && (
        <div ref={resultsRef} className="scroll-mt-24 space-y-4">
          {/* Error Message */}
          {errorMsg && (
            <div
              className="rounded-[16px] px-4 py-3.5 text-[13.5px]"
              style={{
                backgroundColor: 'var(--ui-danger-subtle)',
                border: '1px solid var(--ui-danger-border)',
                color: 'var(--ui-danger)',
              }}
            >
              {errorMsg}
            </div>
          )}

          {/* Empty Result */}
          {hasSearched && !errorMsg && results.length === 0 && (
            <div
              className="rounded-[20px] p-10 text-center space-y-2"
              style={{
                backgroundColor: 'var(--ui-surface)',
                border: '1px solid var(--ui-border)',
              }}
            >
              <p className="ui-serif text-[18px]" style={{ color: 'var(--ui-fg)' }}>
                未查询到匹配的订单
              </p>
              <p className="text-[13.5px]" style={{ color: 'var(--ui-fg-muted)' }}>
                请确认订单号/邮箱及查单密码填写正确。
              </p>
            </div>
          )}

          {/* Results List */}
          {results.length > 0 && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="text-[13px] ui-tabular" style={{ color: 'var(--ui-fg-muted)' }}>
                  共找到 {results.length} 笔匹配订单
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setResults([]);
                    setHasSearched(false);
                  }}
                  className="text-[12.5px] px-2.5 py-1 rounded-[8px] transition-colors cursor-pointer hover:text-[var(--ui-fg)]"
                  style={{ color: 'var(--ui-fg-muted)' }}
                >
                  收起
                </button>
              </div>

              {results.map((item) => {
                const badge = STATUS_BADGE[item.status] || STATUS_BADGE.pending;
                return (
                  <article
                    key={item.order_no}
                    className="rounded-[22px] p-5 sm:p-6 space-y-4"
                    style={{
                      backgroundColor: 'var(--ui-surface)',
                      border: '1px solid var(--ui-border-strong)',
                    }}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className="text-[12px] font-medium px-2.5 py-0.5 rounded-full"
                            style={{ backgroundColor: badge.bg, color: badge.fg }}
                          >
                            {item.delivery_type === 'manual' && item.status === 'delivered'
                              ? '已发货'
                              : item.delivery_type === 'manual' && item.status === 'paid'
                              ? '待发货'
                              : badge.label}
                          </span>
                          <span
                            className="ui-mono text-[13.5px] font-medium break-all"
                            style={{ color: 'var(--ui-fg)' }}
                          >
                            {item.order_no}
                          </span>
                        </div>

                        <h2
                          className="ui-serif text-[19px] font-semibold mt-2"
                          style={{ color: 'var(--ui-fg)' }}
                        >
                          {item.product_name}{' '}
                          <span
                            className="text-[14px] font-normal"
                            style={{ color: 'var(--ui-fg-secondary)' }}
                          >
                            {item.sku_name?.trim()
                              ? `· ${item.sku_name.trim()} × ${item.quantity}`
                              : `× ${item.quantity}`}
                          </span>
                        </h2>

                        <div
                          className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] ui-tabular"
                          style={{ color: 'var(--ui-fg-muted)' }}
                        >
                          {item.created_at && <span>下单：{formatDateTime(item.created_at)}</span>}
                          {item.delivered_at && (
                            <span>
                              {item.delivery_type === 'manual' ? '发货' : '发卡'}：
                              {formatDateTime(item.delivered_at)}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="sm:text-right shrink-0">
                        <div
                          className="ui-serif ui-tabular text-[24px] font-semibold"
                          style={{ color: 'var(--ui-fg)' }}
                        >
                          {formatYuan(item.total_amount_fen)}
                        </div>
                        {item.status === 'pending' && (
                          <Link
                            to={`/order/${encodeURIComponent(item.order_no)}`}
                            className="mt-1.5 inline-flex items-center gap-1 text-[12.5px] font-medium hover:underline underline-offset-4"
                            style={{ color: 'var(--ui-accent-fg)' }}
                          >
                            <span>前往订单页</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </Link>
                        )}
                      </div>
                    </div>

                    {item.buyer_note && (
                      <div
                        className="rounded-[12px] px-3.5 py-2.5 text-[13px]"
                        style={{
                          backgroundColor: 'var(--ui-bg-subtle)',
                          border: '1px solid var(--ui-border)',
                        }}
                      >
                        <span style={{ color: 'var(--ui-fg-muted)' }}>预留信息：</span>
                        <span className="whitespace-pre-wrap break-words" style={{ color: 'var(--ui-fg)' }}>
                          {item.buyer_note}
                        </span>
                      </div>
                    )}

                    {item.status === 'paid' && item.delivery_type === 'manual' && (
                      <div className="space-y-3">
                        <div
                          className="rounded-[14px] px-4 py-3 text-[13px] leading-relaxed"
                          style={{
                            backgroundColor: 'var(--ui-warning-subtle)',
                            color: 'var(--ui-warning)',
                          }}
                        >
                          已收到付款，商家正在为您手动处理发货，完成后可在本页查看交付内容。
                        </div>
                        {item.manual_paid_note && (
                          <PostPaymentNoteCard title="使用说明" content={item.manual_paid_note} />
                        )}
                      </div>
                    )}

                    {item.status === 'delivered' &&
                      ((item.cards && item.cards.length > 0) ||
                        item.delivery_type === 'manual' ||
                        Boolean(item.delivery_content) ||
                        Boolean(item.delivery_note) ||
                        Boolean(item.manual_paid_note)) && (
                        <CardDeliveryBox
                          cards={item.cards || []}
                          orderNo={item.order_no}
                          deliveryType={item.delivery_type}
                          deliveryContent={item.delivery_content}
                          deliveryNote={item.delivery_note}
                          manualPaidNote={item.manual_paid_note}
                        />
                      )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Recent Orders (browser-local only) */}
      {recentOrders.length > 0 && (
        <section
          className="rounded-[22px] overflow-hidden"
          style={{
            backgroundColor: 'var(--ui-surface)',
            border: '1px solid var(--ui-border-strong)',
          }}
        >
          <div
            className="px-5 sm:px-6 py-4 flex items-start justify-between gap-3"
            style={{ borderBottom: '1px solid var(--ui-border)' }}
          >
            <div className="min-w-0">
              <h2
                className="ui-serif text-[18px] font-semibold inline-flex items-center gap-2"
                style={{ color: 'var(--ui-fg)' }}
              >
                <History className="w-4 h-4 shrink-0" style={{ color: 'var(--ui-fg-muted)' }} />
                <span>本机最近订单</span>
              </h2>
              <p className="mt-1 text-[12.5px]" style={{ color: 'var(--ui-fg-muted)' }}>
                本机下单或查单后自动保存 30 天免密凭证，点击即可直接查看卡密（不保存密码与明文卡密）。
              </p>
            </div>
            <button
              type="button"
              onClick={handleClearRecent}
              className="h-8 px-3 rounded-[8px] text-[12.5px] shrink-0 cursor-pointer"
              style={{
                color: 'var(--ui-fg-muted)',
                backgroundColor: 'var(--ui-bg-subtle)',
                border: '1px solid var(--ui-border)',
              }}
            >
              清空
            </button>
          </div>

          <ul className="divide-y divide-[var(--ui-border)]">
            {recentOrders.map((rec) => {
              const isExpanded = expandedOrder?.order_no === rec.order_no;
              const detail = isExpanded ? expandedOrder : null;
              const detailBadge = detail ? STATUS_BADGE[detail.status] || STATUS_BADGE.pending : null;
              return (
                <li
                  key={rec.order_no}
                  className="transition-colors"
                  style={isExpanded ? { backgroundColor: 'var(--ui-bg-subtle)' } : undefined}
                >
                  <div className="px-5 sm:px-6 py-3.5 flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-4">
                    <div className="min-w-0 flex-1">
                      <div
                        className="ui-mono text-[13px] break-all"
                        style={{ color: 'var(--ui-fg)' }}
                      >
                        {rec.order_no}
                      </div>
                      <div
                        className="mt-0.5 text-[12.5px] truncate"
                        style={{ color: 'var(--ui-fg-muted)' }}
                      >
                        {rec.product_name}
                        {rec.sku_name?.trim() ? ` · ${rec.sku_name.trim()}` : ''}
                      </div>
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                      <span
                        className="ui-serif ui-tabular text-[16px] font-semibold"
                        style={{ color: 'var(--ui-fg)' }}
                      >
                        {formatYuan(rec.total_amount_fen)}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {rec.delivery_token ? (
                          <button
                            type="button"
                            disabled={loadingOrderNo === rec.order_no}
                            onClick={() => void handleQuickView(rec)}
                            className="h-8 px-3 rounded-[8px] text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 transition-colors"
                            style={
                              isExpanded
                                ? {
                                    backgroundColor: 'var(--ui-surface)',
                                    color: 'var(--ui-fg)',
                                    border: '1px solid var(--ui-border-strong)',
                                  }
                                : {
                                    backgroundColor: 'var(--ui-primary)',
                                    color: 'var(--ui-fg-on-primary)',
                                  }
                            }
                          >
                            {loadingOrderNo === rec.order_no && (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            )}
                            <span>
                              {loadingOrderNo === rec.order_no
                                ? '加载中…'
                                : isExpanded
                                ? '收起详情'
                                : '查看详情'}
                            </span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleFillRecent(rec)}
                            className="h-8 px-3 rounded-[8px] text-[12.5px] font-medium cursor-pointer"
                            style={{
                              backgroundColor: 'var(--ui-primary)',
                              color: 'var(--ui-fg-on-primary)',
                            }}
                          >
                            填入查询
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleRemoveRecent(rec.order_no)}
                          className="w-8 h-8 rounded-[8px] inline-flex items-center justify-center cursor-pointer"
                          style={{
                            color: 'var(--ui-fg-muted)',
                            backgroundColor: isExpanded ? 'var(--ui-surface)' : 'var(--ui-bg-subtle)',
                            border: '1px solid var(--ui-border)',
                          }}
                          aria-label={`删除记录 ${rec.order_no}`}
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>

                  {detail && detailBadge && (
                    <div
                      className="px-5 sm:px-6 pb-4 pt-3 space-y-3.5"
                      style={{ borderTop: '1px solid var(--ui-border)' }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[12.5px] ui-tabular">
                          <span
                            className="text-[12px] font-medium px-2.5 py-0.5 rounded-full"
                            style={{ backgroundColor: detailBadge.bg, color: detailBadge.fg }}
                          >
                            {detail.delivery_type === 'manual' && detail.status === 'delivered'
                              ? '已发货'
                              : detail.delivery_type === 'manual' && detail.status === 'paid'
                              ? '待发货'
                              : detailBadge.label}
                          </span>
                          <span style={{ color: 'var(--ui-fg-muted)' }}>
                            数量：{detail.quantity} 件
                          </span>
                          {detail.created_at && (
                            <span style={{ color: 'var(--ui-fg-muted)' }}>
                              下单：{formatDateTime(detail.created_at)}
                            </span>
                          )}
                          {detail.delivered_at && (
                            <span style={{ color: 'var(--ui-fg-muted)' }}>
                              {detail.delivery_type === 'manual' ? '发货' : '发卡'}：
                              {formatDateTime(detail.delivered_at)}
                            </span>
                          )}
                        </div>

                        {detail.status === 'pending' && (
                          <Link
                            to={`/order/${encodeURIComponent(detail.order_no)}`}
                            className="inline-flex items-center gap-1 text-[12.5px] font-medium hover:underline underline-offset-4"
                            style={{ color: 'var(--ui-accent-fg)' }}
                          >
                            <span>前往支付</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </Link>
                        )}
                      </div>

                      {detail.buyer_note && (
                        <div
                          className="rounded-[12px] px-3.5 py-2.5 text-[13px]"
                          style={{
                            backgroundColor: 'var(--ui-surface)',
                            border: '1px solid var(--ui-border)',
                          }}
                        >
                          <span style={{ color: 'var(--ui-fg-muted)' }}>预留信息：</span>
                          <span
                            className="whitespace-pre-wrap break-words"
                            style={{ color: 'var(--ui-fg)' }}
                          >
                            {detail.buyer_note}
                          </span>
                        </div>
                      )}

                      {detail.status === 'paid' && detail.delivery_type === 'manual' && (
                        <div className="space-y-3">
                          <div
                            className="rounded-[14px] px-4 py-3 text-[13px] leading-relaxed"
                            style={{
                              backgroundColor: 'var(--ui-warning-subtle)',
                              color: 'var(--ui-warning)',
                            }}
                          >
                            已收到付款，商家正在为您手动处理发货，完成后可在此查看交付内容。
                          </div>
                          {detail.manual_paid_note && (
                            <PostPaymentNoteCard title="使用说明" content={detail.manual_paid_note} />
                          )}
                        </div>
                      )}

                      {detail.status === 'delivered' &&
                        ((detail.cards && detail.cards.length > 0) ||
                          detail.delivery_type === 'manual' ||
                          Boolean(detail.delivery_content) ||
                          Boolean(detail.delivery_note) ||
                          Boolean(detail.manual_paid_note)) && (
                          <CardDeliveryBox
                            cards={detail.cards || []}
                            orderNo={detail.order_no}
                            deliveryType={detail.delivery_type}
                            deliveryContent={detail.delivery_content}
                            deliveryNote={detail.delivery_note}
                            manualPaidNote={detail.manual_paid_note}
                          />
                        )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
};
