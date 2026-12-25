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

  const handleManualDeliver = async (orderNo: string) => {
    setDeliveringNo(orderNo);
    try {
      await apiRequest(`/api/v1/admin/orders/${encodeURIComponent(orderNo)}/deliver`, {
        method: 'POST',
      });
      showToast(`订单 ${orderNo} 已手动补单发货`, 'success');
      setSelectedOrder(null);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '手动补单失败', 'error');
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
        <div
          className="inline-flex items-center h-[36px] p-[3px] rounded-[8px] overflow-x-auto max-w-full no-scrollbar"
          style={{
            backgroundColor: 'var(--ui-tab-track)',
            border: '1px solid var(--ui-border-strong)',
          }}
        >
          {ORDER_STATUS_TABS.map((tab) => {
            const active = statusFilter === tab.value;
            return (
              <button
                key={tab.value || 'all'}
                type="button"
                onClick={() => {
                  setStatusFilter(tab.value);
                  setPage(1);
                }}
                className={`inline-flex items-center h-full px-3 rounded-[6px] text-[13px] whitespace-nowrap transition-all cursor-pointer ${
                  active
                    ? 'font-medium'
                    : 'text-[var(--ui-fg-muted)] hover:text-[var(--ui-fg)]'
                }`}
                style={
                  active
                    ? {
                        backgroundColor: 'var(--ui-tab-active)',
                        color: 'var(--ui-fg)',
                        boxShadow: '0 0 0 1px var(--ui-tab-active-border), var(--ui-shadow-xs)',
                      }
                    : undefined
                }
              >
                {tab.label}
              </button>
            );
          })}
        </div>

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
            className="h-[36px] px-3.5 rounded-[8px] text-[13px] font-medium shrink-0 cursor-pointer"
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
              title="暂无匹配订单"
              description={
                query || statusFilter ? '可尝试清空筛选条件查看全部订单流水。' : undefined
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
                    className="inline-flex items-center justify-center h-[36px] px-3.5 rounded-[8px] text-[13px] font-medium cursor-pointer hover:bg-[var(--ui-surface-hover)]"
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
                <tbody className="divide-y" style={{ borderColor: 'var(--ui-border)' }}>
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
                          <div className="font-medium" style={{ color: 'var(--ui-fg)' }}>
                            {order.product_name}
                          </div>
                          <div className="text-[12px]" style={{ color: 'var(--ui-fg-muted)' }}>
                            {order.sku_name ? `${order.sku_name} × ${order.quantity}` : `× ${order.quantity}`}
                          </div>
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
                                onClick={() => setDeliverTarget(order)}
                                className="inline-flex items-center justify-center gap-1.5 h-[30px] px-2.5 rounded-[8px] text-[12px] font-medium transition-opacity hover:opacity-90 cursor-pointer disabled:opacity-50"
                                style={{
                                  backgroundColor: 'var(--ui-primary)',
                                  color: 'var(--ui-fg-on-primary)',
                                }}
                              >
                                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" strokeWidth={1.8} />
                                {deliveringNo === order.order_no ? '补单中…' : '手动补单'}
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
        open={Boolean(deliverTarget)}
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
                  className="inline-flex items-center justify-center h-[36px] px-3.5 rounded-[8px] text-[13px] font-medium cursor-pointer hover:bg-[var(--ui-surface-hover)]"
                  style={{
                    border: '1px solid var(--ui-border-strong)',
                    backgroundColor: 'var(--ui-surface)',
                    color: 'var(--ui-fg)',
                  }}
                >
                  关闭
                </button>
                {(selectedOrder.status === 'pending' || selectedOrder.status === 'paid') && (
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
                )}
              </div>
            </>
          )
        }
      >
        {selectedOrder && (
          <dl className="divide-y text-[13.5px]" style={{ borderColor: 'var(--ui-border)' }}>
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
                k: '购买规格',
                v: selectedOrder.sku_name
                  ? `${selectedOrder.sku_name} × ${selectedOrder.quantity}`
                  : `默认规格 × ${selectedOrder.quantity}`,
              },
              { k: '单价 / 总价', v: `${formatYuan(selectedOrder.unit_price_fen)} / ${formatYuan(selectedOrder.total_amount_fen)}` },
              { k: '买家邮箱', v: selectedOrder.buyer_email },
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
