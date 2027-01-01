import React, { useCallback, useEffect, useState } from 'react';
import { Search, CheckCircle2, XCircle, Eye } from 'lucide-react';
import { apiRequest, formatDateTime, formatYuan } from '../../lib/api';
import type { AdminOrder, PaginatedResult } from '../../types/api';
import { useToast } from '../../components/ui/Toast';
import {
  ConfirmModal,
  ConfirmTextButton,
  CopyMonoText,
  Modal,
  EmptyState,
  Pagination,
  SegmentedTabs,
  StatusBadge,
  TableCard,
  TableLoading,
  getOrderStatusMeta,
} from '../components/AdminUI';

const ORDER_STATUS_TABS = [
  { value: '', label: '全部' },
  { value: 'pending', label: '待支付' },
  { value: 'paid', label: '已支付' },
  { value: 'delivered', label: '已发货' },
  { value: 'expired', label: '已超时' },
  { value: 'closed', label: '已关闭' },
];

export const OrdersPage: React.FC = () => {
  const { showToast } = useToast();

  const [statusFilter, setStatusFilter] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 20;

  const [result, setResult] = useState<PaginatedResult<AdminOrder>>({
    items: [],
    total: 0,
    page: 1,
    page_size: pageSize,
  });
  const [loading, setLoading] = useState(true);
  const [selectedOrder, setSelectedOrder] = useState<AdminOrder | null>(null);
  const [deliveringNo, setDeliveringNo] = useState<string | null>(null);
  const [deliverTarget, setDeliverTarget] = useState<AdminOrder | null>(null);
  const [manualDeliveryContent, setManualDeliveryContent] = useState('');
  const [closeTarget, setCloseTarget] = useState<AdminOrder | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.set('status', statusFilter);
      if (query) params.set('q', query);
      params.set('page', String(page));
      params.set('page_size', String(pageSize));
      const res = await apiRequest<PaginatedResult<AdminOrder>>(
        `/api/v1/admin/orders?${params.toString()}`
      );
      setResult(res || { items: [], total: 0, page: 1, page_size: pageSize });
    } catch (err) {
      showToast(err instanceof Error ? err.message : '加载订单列表失败', 'error');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, query, page, showToast]);

  useEffect(() => {
    load();
  }, [load]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    setQuery(searchInput.trim());
  };

  const handleManualDeliver = async (orderNo: string, deliveryContent?: string) => {
    setDeliveringNo(orderNo);
    try {
      const trimmed = (deliveryContent || '').trim();
      await apiRequest(`/api/v1/admin/orders/${encodeURIComponent(orderNo)}/deliver`, {
        method: 'POST',
        ...(trimmed ? { body: JSON.stringify({ delivery_content: trimmed }) } : {}),
      });
      showToast(`订单 ${orderNo} 已完成发货`, 'success');
      setDeliverTarget(null);
      setManualDeliveryContent('');
      setSelectedOrder(null);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '手动发货失败', 'error');
    } finally {
      setDeliveringNo(null);
    }
  };

  const handleCloseOrder = async (orderNo: string) => {
    try {
      await apiRequest(`/api/v1/admin/orders/${encodeURIComponent(orderNo)}/close`, {
        method: 'POST',
      });
      showToast(`订单 ${orderNo} 已关闭`, 'success');
      setSelectedOrder(null);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '关闭订单失败', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1
            className="ui-serif text-[24px] sm:text-[26px] font-medium tracking-tight leading-tight"
            style={{ color: 'var(--ui-fg)' }}
          >
            订单流水
          </h1>
          <p className="text-[13px] mt-1" style={{ color: 'var(--ui-fg-muted)' }}>
            按状态与关键词检索全部交易订单，支持手动补单发货与关闭待付订单。
          </p>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedTabs
          ariaLabel="按状态筛选订单"
          value={statusFilter}
          onChange={(val) => {
            setStatusFilter(val);
            setPage(1);
          }}
          options={ORDER_STATUS_TABS}
        />

        <form onSubmit={handleSearchSubmit} className="flex items-center gap-2 w-full sm:w-auto">
          <div className="relative flex-1 sm:w-[260px]">
            <Search
              className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              style={{ color: 'var(--ui-fg-muted)' }}
            />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="搜索订单号 / 买家邮箱…"
              className="ui-input w-full h-[36px] pl-8 pr-3 text-[13px]"
            />
          </div>
          <button
            type="submit"
            className="h-[36px] px-3.5 rounded-[10px] text-[13px] font-medium shrink-0 cursor-pointer"
            style={{
              backgroundColor: 'var(--ui-primary)',
              color: 'var(--ui-fg-on-primary)',
            }}
          >
            查询
          </button>
        </form>
      </div>

      {/* Orders Table */}
      <div>
        <TableCard>
          {loading && result.items.length === 0 ? (
            <TableLoading label="正在加载订单…" />
          ) : result.items.length === 0 ? (
            <EmptyState
              illustration="orders"
              title="暂无匹配订单"
              description={
                query || statusFilter
                  ? '当前筛选条件下暂无订单记录，可清空筛选条件查看全部订单流水。'
                  : '买家在前台下单后，所有交易流水与发货状态将实时展示在这里。'
              }
              action={
                (query || statusFilter) && (
                  <button
                    type="button"
                    onClick={() => {
                      setStatusFilter('');
                      setSearchInput('');
                      setQuery('');
                      setPage(1);
                    }}
                    className="inline-flex items-center justify-center h-[36px] px-3.5 rounded-[10px] text-[13px] font-medium cursor-pointer hover:bg-[var(--ui-surface-hover)]"
                    style={{
                      border: '1px solid var(--ui-border-strong)',
                      color: 'var(--ui-fg)',
                    }}
                  >
                    清空筛选
                  </button>
                )
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] text-left border-collapse">
                <thead>
                  <tr
                    className="h-[38px] text-[11px] font-medium tracking-wider"
                    style={{
                      backgroundColor: 'var(--ui-bg-subtle)',
                      color: 'var(--ui-fg-muted)',
                      borderBottom: '1px solid var(--ui-border)',
                    }}
                  >
                    <th className="px-4 font-medium">订单号</th>
                    <th className="px-4 font-medium">商品与规格</th>
                    <th className="px-4 font-medium">买家邮箱</th>
                    <th className="px-4 font-medium">支付渠道</th>
                    <th className="px-4 font-medium text-right">金额</th>
                    <th className="px-4 font-medium">状态</th>
                    <th className="px-4 font-medium text-right">创建时间</th>
                    <th className="px-4 font-medium text-right">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--ui-border)]">
                  {result.items.map((order) => {
                    const st = getOrderStatusMeta(order.status);
                    const canDeliver = order.status === 'pending' || order.status === 'paid';
                    const canClose = order.status === 'pending';
                    return (
                      <tr
                        key={order.order_no}
                        className="text-[13px] transition-colors hover:bg-[var(--ui-surface-hover)]"
                        style={{ borderColor: 'var(--ui-border)' }}
                      >
                        <td className="py-3.5 px-4">
                          <CopyMonoText value={order.order_no} />
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-1.5 font-medium" style={{ color: 'var(--ui-fg)' }}>
                            <span>{order.product_name}</span>
                            {order.delivery_type === 'manual' && (
                              <span
                                className="inline-flex items-center px-1.5 py-0.5 rounded-[5px] text-[10.5px] leading-none font-medium shrink-0"
                                style={{
                                  backgroundColor: 'var(--ui-warning-subtle)',
                                  color: 'var(--ui-warning)',
                                }}
                              >
                                手动
                              </span>
                            )}
                          </div>
                          <div className="text-[12px]" style={{ color: 'var(--ui-fg-muted)' }}>
                            {order.sku_name ? `${order.sku_name} × ${order.quantity}` : `× ${order.quantity}`}
                          </div>
                          {order.buyer_note && (
                            <div
                              className="text-[11.5px] mt-0.5 truncate max-w-[240px]"
                              style={{ color: 'var(--ui-accent-fg)' }}
                              title={`预留信息：${order.buyer_note}`}
                            >
                              预留：{order.buyer_note}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-4" style={{ color: 'var(--ui-fg-secondary)' }}>
                          {order.buyer_email}
                        </td>
                        <td className="py-3.5 px-4 ui-mono text-[12px]" style={{ color: 'var(--ui-fg-muted)' }}>
                          {order.pay_channel}
                        </td>
                        <td className="py-3.5 px-4 text-right ui-mono ui-tabular font-medium">
                          {formatYuan(order.total_amount_fen)}
                        </td>
                        <td className="py-3.5 px-4">
                          <StatusBadge tone={st.tone} label={st.label} />
                        </td>
                        <td
                          className="py-3.5 px-4 text-right text-[12.5px] ui-mono ui-tabular whitespace-nowrap"
                          style={{ color: 'var(--ui-fg-muted)' }}
                        >
                          {formatDateTime(order.created_at)}
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {canDeliver && (
                              <button
                                type="button"
                                disabled={deliveringNo === order.order_no}
                                onClick={() => {
                                  setManualDeliveryContent('');
                                  setDeliverTarget(order);
                                }}
                                className="inline-flex items-center justify-center gap-1.5 h-[30px] px-2.5 rounded-[8px] text-[12px] font-medium transition-opacity hover:opacity-90 cursor-pointer disabled:opacity-50"
                                style={{
                                  backgroundColor: 'var(--ui-primary)',
                                  color: 'var(--ui-fg-on-primary)',
                                }}
                              >
                                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" strokeWidth={1.8} />
                                {deliveringNo === order.order_no
                                  ? '发货中…'
                                  : order.delivery_type === 'manual'
                                  ? '手动发货'
                                  : '手动补单'}
                              </button>
                            )}
                            {canClose && (
                              <button
                                type="button"
                                onClick={() => setCloseTarget(order)}
                                className="inline-flex items-center justify-center gap-1.5 h-[30px] px-2.5 rounded-[8px] text-[12px] font-medium transition-opacity hover:opacity-90 cursor-pointer"
                                style={{
                                  color: 'var(--ui-danger)',
                                  backgroundColor: 'var(--ui-danger-subtle)',
                                  border: '1px solid var(--ui-danger-border)',
                                }}
                              >
                                <XCircle className="w-3.5 h-3.5 shrink-0" strokeWidth={1.8} />
                                关闭
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setSelectedOrder(order)}
                              className="inline-flex items-center justify-center gap-1.5 h-[30px] px-2.5 rounded-[8px] text-[12px] font-medium transition-colors cursor-pointer hover:bg-[var(--ui-surface-hover)]"
                              style={{
                                border: '1px solid var(--ui-border-strong)',
                                backgroundColor: 'var(--ui-surface)',
                                color: 'var(--ui-fg)',
                              }}
                            >
                              <Eye className="w-3.5 h-3.5 shrink-0" strokeWidth={1.8} />
                              详情
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </TableCard>
        {result.items.length > 0 && (
          <Pagination
            page={page}
            pageSize={pageSize}
            total={result.total}
            onPageChange={setPage}
          />
        )}
      </div>

      <ConfirmModal
        open={Boolean(deliverTarget && deliverTarget.delivery_type !== 'manual')}
        onClose={() => setDeliverTarget(null)}
        title={deliverTarget ? `手动补单 · ${deliverTarget.order_no}` : '手动补单'}
        description={
          deliverTarget
            ? `确认为订单 ${deliverTarget.order_no}（${deliverTarget.product_name}${deliverTarget.sku_name ? ` · ${deliverTarget.sku_name}` : ''} × ${deliverTarget.quantity}）手动扣减库存并完成发货？该操作将记入审计日志。`
            : undefined
        }
        confirmLabel="确认补单发货"
        danger={false}
        onConfirm={async () => {
          if (deliverTarget) await handleManualDeliver(deliverTarget.order_no);
        }}
      />

      <Modal
        open={Boolean(deliverTarget && deliverTarget.delivery_type === 'manual')}
        onClose={() => {
          setDeliverTarget(null);
          setManualDeliveryContent('');
        }}
        title={deliverTarget ? `手动发货 · ${deliverTarget.order_no}` : '手动发货'}
        subtitle={
          deliverTarget
            ? `${deliverTarget.product_name}${deliverTarget.sku_name ? ` · ${deliverTarget.sku_name}` : ''} × ${deliverTarget.quantity}（买家：${deliverTarget.buyer_email}）`
            : undefined
        }
        width={520}
        footer={
          <>
            <span />
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setDeliverTarget(null);
                  setManualDeliveryContent('');
                }}
                className="inline-flex items-center justify-center h-[36px] px-3.5 rounded-[10px] text-[13px] font-medium cursor-pointer hover:bg-[var(--ui-surface-hover)]"
                style={{
                  border: '1px solid var(--ui-border-strong)',
                  backgroundColor: 'var(--ui-surface)',
                  color: 'var(--ui-fg)',
                }}
              >
                取消
              </button>
              <button
                type="button"
                disabled={!deliverTarget || deliveringNo === deliverTarget.order_no}
                onClick={() => {
                  if (deliverTarget) {
                    void handleManualDeliver(deliverTarget.order_no, manualDeliveryContent);
                  }
                }}
                className="inline-flex items-center justify-center gap-1.5 h-[36px] px-4 rounded-[10px] text-[13px] font-medium cursor-pointer disabled:opacity-50"
                style={{
                  backgroundColor: 'var(--ui-primary)',
                  color: 'var(--ui-fg-on-primary)',
                }}
              >
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>{deliverTarget && deliveringNo === deliverTarget.order_no ? '提交中…' : '确认发货'}</span>
              </button>
            </div>
          </>
        }
      >
        <div className="space-y-4">
          {deliverTarget?.buyer_note && (
            <div
              className="rounded-[12px] p-3.5 space-y-1.5"
              style={{
                backgroundColor: 'var(--ui-bg-subtle)',
                border: '1px solid var(--ui-border)',
                borderLeft: '3px solid var(--ui-accent)',
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-medium" style={{ color: 'var(--ui-fg-muted)' }}>
                  买家预留信息
                </span>
                <CopyMonoText value={deliverTarget.buyer_note} display="复制" />
              </div>
              <div
                className="text-[13.5px] leading-relaxed whitespace-pre-wrap break-all"
                style={{ color: 'var(--ui-fg)' }}
              >
                {deliverTarget.buyer_note}
              </div>
            </div>
          )}
          <div>
            <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
              发货内容 / 交付说明（选填）
            </label>
            <textarea
              rows={4}
              value={manualDeliveryContent}
              onChange={(e) => setManualDeliveryContent(e.target.value)}
              className="ui-input w-full px-3 py-2.5 text-[13px] leading-relaxed resize-y"
              placeholder={'可填写发给买家的账号信息、充值确认说明或兑换链接等；\n若已通过客服直接交付，也可留空直接标记「已完成发货」。'}
            />
            <p className="text-[12px] mt-1.5 leading-relaxed" style={{ color: 'var(--ui-fg-muted)' }}>
              发货内容将加密存储并展示在买家订单页与查单结果中，同时自动通过邮件通知买家（若已启用 SMTP）。
            </p>
          </div>
        </div>
      </Modal>

      <ConfirmModal
        open={Boolean(closeTarget)}
        onClose={() => setCloseTarget(null)}
        title={closeTarget ? `关闭订单 · ${closeTarget.order_no}` : '关闭订单'}
        description="关闭后买家将无法继续支付此待支付订单，此操作不可撤销。"
        confirmLabel="确认关闭"
        onConfirm={async () => {
          if (closeTarget) await handleCloseOrder(closeTarget.order_no);
        }}
      />

      {/* Order Detail Modal */}
      <Modal
        open={Boolean(selectedOrder)}
        onClose={() => setSelectedOrder(null)}
        title="订单详情"
        subtitle={selectedOrder?.order_no}
        width={560}
        footer={
          selectedOrder && (
            <>
              <div>
                {selectedOrder.status === 'pending' && (
                  <ConfirmTextButton
                    label="关闭订单"
                    confirmLabel="确认关闭"
                    title={`关闭订单 · ${selectedOrder.order_no}`}
                    description="关闭后买家将无法继续支付此待支付订单，此操作不可撤销。"
                    onConfirm={() => handleCloseOrder(selectedOrder.order_no)}
                  />
                )}
              </div>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setSelectedOrder(null)}
                  className="inline-flex items-center justify-center h-[36px] px-3.5 rounded-[10px] text-[13px] font-medium cursor-pointer hover:bg-[var(--ui-surface-hover)]"
                  style={{
                    border: '1px solid var(--ui-border-strong)',
                    backgroundColor: 'var(--ui-surface)',
                    color: 'var(--ui-fg)',
                  }}
                >
                  关闭
                </button>
                {(selectedOrder.status === 'pending' || selectedOrder.status === 'paid') &&
                  (selectedOrder.delivery_type === 'manual' ? (
                    <button
                      type="button"
                      disabled={deliveringNo === selectedOrder.order_no}
                      onClick={() => {
                        const target = selectedOrder;
                        setSelectedOrder(null);
                        setManualDeliveryContent('');
                        setDeliverTarget(target);
                      }}
                      className="inline-flex items-center justify-center gap-1.5 h-[36px] px-4 rounded-[10px] text-[13px] font-medium cursor-pointer disabled:opacity-50"
                      style={{
                        backgroundColor: 'var(--ui-primary)',
                        color: 'var(--ui-fg-on-primary)',
                      }}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>手动发货</span>
                    </button>
                  ) : (
                    <ConfirmTextButton
                      label="手动补单发货"
                      confirmLabel="确认补单发货"
                      title={`手动补单 · ${selectedOrder.order_no}`}
                      description={`确认为订单 ${selectedOrder.order_no}（${selectedOrder.product_name}${selectedOrder.sku_name ? ` · ${selectedOrder.sku_name}` : ''} × ${selectedOrder.quantity}）手动扣减库存并完成发货？该操作将记入审计日志。`}
                      danger={false}
                      variant="primary"
                      size="md"
                      disabled={deliveringNo === selectedOrder.order_no}
                      onConfirm={() => handleManualDeliver(selectedOrder.order_no)}
                    />
                  ))}
              </div>
            </>
          )
        }
      >
        {selectedOrder && (
          <dl className="divide-y divide-[var(--ui-border)] text-[13.5px]">
            {[
              { k: '订单号', v: <CopyMonoText value={selectedOrder.order_no} /> },
              {
                k: '订单状态',
                v: (() => {
                  const st = getOrderStatusMeta(selectedOrder.status);
                  return <StatusBadge tone={st.tone} label={st.label} dot={st.dot} />;
                })(),
              },
              { k: '商品名称', v: selectedOrder.product_name },
              {
                k: '发货方式',
                v:
                  selectedOrder.delivery_type === 'manual' ? (
                    <StatusBadge tone="warning" label="手动发货" />
                  ) : (
                    <StatusBadge tone="success" label="自动发货" />
                  ),
              },
              {
                k: '购买规格',
                v: selectedOrder.sku_name
                  ? `${selectedOrder.sku_name} × ${selectedOrder.quantity}`
                  : `默认规格 × ${selectedOrder.quantity}`,
              },
              ...(selectedOrder.fee_amount_fen && selectedOrder.fee_amount_fen > 0
                ? [{ k: '渠道手续费', v: formatYuan(selectedOrder.fee_amount_fen) }]
                : []),
              {
                k: '订单金额',
                v: `${formatYuan(selectedOrder.total_amount_fen)}（单价 ${formatYuan(selectedOrder.unit_price_fen)}）`,
              },
              { k: '买家邮箱', v: selectedOrder.buyer_email },
              ...(selectedOrder.buyer_note
                ? [
                    {
                      k: '预留信息',
                      v: (
                        <div className="inline-flex flex-col items-end gap-1 max-w-[340px]">
                          <span className="whitespace-pre-wrap break-all text-left">
                            {selectedOrder.buyer_note}
                          </span>
                          <CopyMonoText value={selectedOrder.buyer_note} display="复制预留信息" />
                        </div>
                      ),
                    },
                  ]
                : []),
              {
                k: '查单密码',
                v: selectedOrder.query_password ? (
                  <CopyMonoText value={selectedOrder.query_password} />
                ) : (
                  <span style={{ color: 'var(--ui-fg-muted)' }}>未记录（旧订单）</span>
                ),
              },
              { k: '支付渠道', v: `${selectedOrder.pay_channel} (${selectedOrder.pay_provider || '—'})` },
              { k: '第三方交易号', v: selectedOrder.trade_no || '—' },
              { k: '客户端 IP', v: <span className="ui-mono text-[12.5px]">{selectedOrder.client_ip || '—'}</span> },
              { k: '创建时间', v: formatDateTime(selectedOrder.created_at) },
              { k: '过期时间', v: formatDateTime(selectedOrder.expires_at) },
              { k: '支付时间', v: formatDateTime(selectedOrder.paid_at) },
              { k: '发货时间', v: formatDateTime(selectedOrder.delivered_at) },
            ].map((row) => (
              <div
                key={row.k}
                className="py-3 flex items-start justify-between gap-4"
                style={{ borderColor: 'var(--ui-border)' }}
              >
                <dt className="shrink-0" style={{ color: 'var(--ui-fg-muted)' }}>
                  {row.k}
                </dt>
                <dd className="text-right ui-tabular break-all" style={{ color: 'var(--ui-fg)' }}>
                  {row.v}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </Modal>
    </div>
  );
};
