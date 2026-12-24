import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { RefreshCw, AlertCircle, ArrowRight, PackagePlus, Eye } from 'lucide-react';
import { apiRequest, formatDateTime, formatYuan } from '../../lib/api';
import type { DashboardData } from '../../types/api';
import { useToast } from '../../components/ui/Toast';
import {
  CopyMonoText,
  EmptyState,
  StatusBadge,
  TableCard,
  getOrderStatusMeta,
} from '../components/AdminUI';

export const DashboardPage: React.FC = () => {
  const { showToast } = useToast();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<DashboardData>('/api/v1/admin/dashboard');
      setData(res);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '加载总览数据失败', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    load();
  }, [load]);

  const kpis = [
    {
      label: '今日营收',
      value: data ? formatYuan(data.today_revenue_fen) : '—',
      sub: '按已支付订单统计',
    },
    {
      label: '今日订单',
      value: data ? String(data.today_orders) : '—',
      sub: '今日成交笔数',
    },
    {
      label: '累计营收',
      value: data ? formatYuan(data.total_revenue_fen) : '—',
      sub: data ? `累计 ${data.total_orders} 笔成交` : '历史总成交额',
    },
    {
      label: '可用卡密',
      value: data ? String(data.available_cards) : '—',
      sub:
        data && data.low_stock_skus.length > 0
          ? `${data.low_stock_skus.length} 个规格库存偏低`
          : '全站库存充足',
      isWarn: Boolean(data && data.low_stock_skus.length > 0),
    },
  ];

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1
            className="ui-serif text-[24px] sm:text-[26px] font-medium tracking-tight leading-tight"
            style={{ color: 'var(--ui-fg)' }}
          >
            数据总览
          </h1>
          <p className="text-[13px] mt-1" style={{ color: 'var(--ui-fg-muted)' }}>
            实时掌握今日营收、成交订单、库存预警与最新交易动态。
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={load}
            disabled={loading}
            className="inline-flex items-center gap-1.5 h-[36px] px-3.5 rounded-[10px] text-[13px] font-medium transition-colors cursor-pointer disabled:opacity-50"
            style={{
              border: '1px solid var(--ui-border-strong)',
              backgroundColor: 'var(--ui-surface)',
              color: 'var(--ui-fg)',
            }}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            刷新数据
          </button>
          <Link
            to="/admin/cards"
            className="inline-flex items-center gap-1.5 h-[36px] px-3.5 rounded-[10px] text-[13px] font-medium transition-opacity hover:opacity-90"
            style={{
              backgroundColor: 'var(--ui-primary)',
              color: 'var(--ui-fg-on-primary)',
            }}
          >
            导入卡密
          </Link>
        </div>
      </div>

      {/* Unified 1px-Divided KPI Strip */}
      <section
        className="rounded-[18px] overflow-hidden grid grid-cols-2 lg:grid-cols-4"
        style={{
          backgroundColor: 'var(--ui-surface)',
          border: '1px solid var(--ui-border)',
          boxShadow: 'var(--ui-shadow-xs)',
        }}
      >
        {kpis.map((item, idx) => (
          <div
            key={item.label}
            className="p-4 sm:p-6 min-w-0"
            style={{
              borderRight:
                idx % 2 === 0 || idx < 3 ? '1px solid var(--ui-border)' : undefined,
              borderBottom: idx < 2 ? '1px solid var(--ui-border)' : undefined,
            }}
          >
            <div className="text-[12px] font-medium" style={{ color: 'var(--ui-fg-muted)' }}>
              {item.label}
            </div>
            <div
              className="ui-serif ui-tabular text-[20px] sm:text-[26px] font-semibold mt-2 truncate"
              style={{ color: 'var(--ui-fg)' }}
            >
              {item.value}
            </div>
            <div
              className="text-[12px] mt-1.5 flex items-center gap-1.5 truncate"
              style={{ color: item.isWarn ? 'var(--ui-warning)' : 'var(--ui-fg-muted)' }}
            >
              <span
                className="w-1.5 h-1.5 rounded-full shrink-0"
                style={{
                  backgroundColor: item.isWarn ? 'var(--ui-warning)' : 'var(--ui-olive)',
                }}
              />
              <span className="truncate">{item.sub}</span>
            </div>
          </div>
        ))}
      </section>

      {/* Low Stock Alerts */}
      {data && data.low_stock_skus.length > 0 && (
        <TableCard>
          <div
            className="px-4 py-3.5 flex items-center justify-between gap-3"
            style={{ borderBottom: '1px solid var(--ui-border)' }}
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" style={{ color: 'var(--ui-warning)' }} />
              <h2 className="ui-serif text-[15px] font-medium" style={{ color: 'var(--ui-fg)' }}>
                低库存预警
              </h2>
              <StatusBadge tone="warning" label={`${data.low_stock_skus.length}`} />
            </div>
            <Link
              to="/admin/cards"
              className="inline-flex items-center gap-1 text-[12.5px] font-medium"
              style={{ color: 'var(--ui-accent-fg)' }}
            >
              前往补货
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] text-left border-collapse">
              <thead>
                <tr
                  className="h-[38px] text-[11px] font-medium tracking-wider"
                  style={{
                    backgroundColor: 'var(--ui-bg-subtle)',
                    color: 'var(--ui-fg-muted)',
                    borderBottom: '1px solid var(--ui-border)',
                  }}
                >
                  <th className="px-4 font-medium w-[90px]">SKU ID</th>
                  <th className="px-4 font-medium">商品与规格</th>
                  <th className="px-4 font-medium text-right">当前库存</th>
                  <th className="px-4 font-medium text-right">预警阈值</th>
                  <th className="px-4 font-medium text-right w-[90px]">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--ui-border)' }}>
                {data.low_stock_skus.map((sku) => (
                  <tr
                    key={sku.sku_id}
                    className="text-[13.5px] transition-colors hover:bg-[var(--ui-surface-hover)]"
                    style={{ borderColor: 'var(--ui-border)' }}
                  >
                    <td className="py-3.5 px-4 ui-mono ui-tabular text-[12.5px]" style={{ color: 'var(--ui-fg-muted)' }}>
                      #{sku.sku_id}
                    </td>
                    <td className="py-3.5 px-4">
                      <span className="font-medium" style={{ color: 'var(--ui-fg)' }}>
                        {sku.product_name}
                      </span>
                      <span className="mx-1.5" style={{ color: 'var(--ui-fg-faint)' }}>
                        ·
                      </span>
                      <span style={{ color: 'var(--ui-fg-secondary)' }}>{sku.sku_name}</span>
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <StatusBadge
                        tone={sku.stock === 0 ? 'danger' : 'warning'}
                        label={`剩余 ${sku.stock} 件`}
                      />
                    </td>
                    <td className="py-3.5 px-4 text-right ui-mono ui-tabular text-[13px]" style={{ color: 'var(--ui-fg-muted)' }}>
                      {sku.threshold} 件
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <Link
                        to={`/admin/cards?sku_id=${sku.sku_id}`}
                        className="inline-flex items-center justify-center gap-1.5 h-[30px] px-2.5 rounded-[8px] text-[12px] font-medium transition-colors hover:bg-[var(--ui-surface-hover)]"
                        style={{
                          border: '1px solid var(--ui-border-strong)',
                          backgroundColor: 'var(--ui-surface)',
                          color: 'var(--ui-fg)',
                        }}
                      >
                        <PackagePlus className="w-3.5 h-3.5 shrink-0" strokeWidth={1.8} />
                        补货
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </TableCard>
      )}

      {/* Recent Orders */}
      <TableCard>
        <div
          className="px-4 py-3.5 flex items-center justify-between gap-3"
          style={{ borderBottom: '1px solid var(--ui-border)' }}
        >
          <h2 className="ui-serif text-[15px] font-medium" style={{ color: 'var(--ui-fg)' }}>
            最近订单
          </h2>
          <Link
            to="/admin/orders"
            className="inline-flex items-center gap-1 text-[12.5px] font-medium"
            style={{ color: 'var(--ui-fg-muted)' }}
          >
            查看全部
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        {!data || data.recent_orders.length === 0 ? (
          <EmptyState
            title={loading ? '正在加载订单…' : '暂无订单记录'}
            description={loading ? undefined : '买家下单后，最新成交流水将实时显示在这里。'}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left border-collapse">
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
                  <th className="px-4 font-medium text-right">金额</th>
                  <th className="px-4 font-medium">状态</th>
                  <th className="px-4 font-medium text-right">创建时间</th>
                  <th className="px-4 font-medium text-right w-[90px]">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--ui-border)' }}>
                {data.recent_orders.map((order) => {
                  const st = getOrderStatusMeta(order.status);
                  return (
                    <tr
                      key={order.order_no}
                      className="text-[13.5px] transition-colors hover:bg-[var(--ui-surface-hover)]"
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
                          {order.sku_name} × {order.quantity}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-[13px]" style={{ color: 'var(--ui-fg-secondary)' }}>
                        {order.buyer_email}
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
                        <Link
                          to="/admin/orders"
                          className="inline-flex items-center justify-center gap-1.5 h-[30px] px-2.5 rounded-[8px] text-[12px] font-medium transition-colors hover:bg-[var(--ui-surface-hover)]"
                          style={{
                            border: '1px solid var(--ui-border-strong)',
                            backgroundColor: 'var(--ui-surface)',
                            color: 'var(--ui-fg)',
                          }}
                        >
                          <Eye className="w-3.5 h-3.5 shrink-0" strokeWidth={1.8} />
                          查看
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </TableCard>
    </div>
  );
};
