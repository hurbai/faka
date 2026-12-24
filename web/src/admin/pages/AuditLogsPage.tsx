import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { apiRequest, formatDateTime } from '../../lib/api';
import type { AuditLogItem, PaginatedResult } from '../../types/api';
import { useToast } from '../../components/ui/Toast';
import { CopyMonoText, EmptyState, Pagination, StatusBadge } from '../components/AdminUI';

const ACTION_FILTERS = [
  { value: '', label: '全部操作' },
  { value: 'login', label: '管理员登录' },
  { value: 'password_change', label: '修改密码' },
  { value: 'card_view', label: '查看卡密明文' },
  { value: 'card_void', label: '作废卡密' },
  { value: 'card_purge', label: '清理卡密' },
  { value: 'order_manual_deliver', label: '手动补单' },
  { value: 'backup_download', label: '下载备份' },
];

function getActionTone(action: string): 'danger' | 'warning' | 'accent' | 'info' | 'neutral' {
  if (action.includes('void') || action.includes('purge') || action.includes('delete')) return 'danger';
  if (action.includes('view') || action.includes('reveal') || action.includes('password')) return 'warning';
  if (action.includes('deliver') || action.includes('payment')) return 'accent';
  if (action.includes('login') || action.includes('backup')) return 'info';
  return 'neutral';
}

export const AuditLogsPage: React.FC = () => {
  const { showToast } = useToast();
  const [actionFilter, setActionFilter] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 30;

  const [result, setResult] = useState<PaginatedResult<AuditLogItem>>({
    items: [],
    total: 0,
    page: 1,
    page_size: pageSize,
  });
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (actionFilter) params.set('action', actionFilter);
      params.set('page', String(page));
      params.set('page_size', String(pageSize));
      const res = await apiRequest<PaginatedResult<AuditLogItem>>(
        `/api/v1/admin/audit-logs?${params.toString()}`
      );
      setResult(res || { items: [], total: 0, page: 1, page_size: pageSize });
    } catch (err) {
      showToast(err instanceof Error ? err.message : '加载审计日志失败', 'error');
    } finally {
      setLoading(false);
    }
  }, [actionFilter, page, showToast]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1
            className="ui-serif text-[24px] sm:text-[26px] font-medium tracking-tight leading-tight"
            style={{ color: 'var(--ui-fg)' }}
          >
            审计日志
          </h1>
          <p className="text-[13px] mt-1" style={{ color: 'var(--ui-fg-muted)' }}>
            只读安全审计台账，记录登录、明文查看、作废、补单与数据备份操作。
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          disabled={loading}
          className="inline-flex items-center gap-1.5 h-[36px] px-3.5 rounded-[10px] text-[13px] font-medium cursor-pointer"
          style={{
            border: '1px solid var(--ui-border-strong)',
            backgroundColor: 'var(--ui-surface)',
            color: 'var(--ui-fg)',
          }}
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          刷新
        </button>
      </div>

      {/* Action Filter Pills */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="inline-flex items-center h-[36px] p-[3px] rounded-[10px] overflow-x-auto no-scrollbar max-w-full"
          style={{
            backgroundColor: 'var(--ui-bg-subtle)',
            border: '1px solid var(--ui-border-strong)',
          }}
        >
          {ACTION_FILTERS.map((f) => {
            const active = actionFilter === f.value;
            return (
              <button
                key={f.value || 'all'}
                type="button"
                onClick={() => {
                  setActionFilter(f.value);
                  setPage(1);
                }}
                className="inline-flex items-center h-full px-3 rounded-[7px] text-[13px] font-medium whitespace-nowrap transition-colors cursor-pointer"
                style={{
                  backgroundColor: active ? 'var(--ui-surface)' : 'transparent',
                  color: active ? 'var(--ui-fg)' : 'var(--ui-fg-muted)',
                  boxShadow: active ? 'var(--ui-shadow-xs)' : 'none',
                }}
              >
                {f.label}
              </button>
            );
          })}
        </div>
        <span className="text-[12.5px] ui-tabular" style={{ color: 'var(--ui-fg-muted)' }}>
          共 {result.total} 条记录
        </span>
      </div>

      <section
        className="rounded-[16px] overflow-hidden"
        style={{
          backgroundColor: 'var(--ui-surface)',
          border: '1px solid var(--ui-border)',
          boxShadow: 'var(--ui-shadow-xs)',
        }}
      >
        {result.items.length === 0 ? (
          <EmptyState
            title={loading ? '正在加载审计日志…' : '暂无匹配审计记录'}
            description={actionFilter ? '可切换为「全部操作」查看完整安全记录。' : undefined}
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left border-collapse">
                <thead>
                  <tr
                    className="text-[12px] font-medium bg-[var(--ui-bg-subtle)]/70"
                    style={{
                      color: 'var(--ui-fg-muted)',
                      borderBottom: '1px solid var(--ui-border)',
                    }}
                  >
                    <th className="py-3 px-4 font-medium w-[86px]">ID</th>
                    <th className="py-3 px-4 font-medium">时间</th>
                    <th className="py-3 px-4 font-medium">操作人</th>
                    <th className="py-3 px-4 font-medium">动作</th>
                    <th className="py-3 px-4 font-medium">目标对象</th>
                    <th className="py-3 px-4 font-medium">详情说明</th>
                    <th className="py-3 px-4 font-medium text-right">来源 IP</th>
                  </tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--ui-border)' }}>
                  {result.items.map((log) => (
                    <tr
                      key={log.id}
                      className="text-[13px] transition-colors hover:bg-[var(--ui-surface-hover)]"
                      style={{ borderColor: 'var(--ui-border)' }}
                    >
                      <td className="py-3.5 px-4" style={{ color: 'var(--ui-fg-muted)' }}>
                        <CopyMonoText value={String(log.id)} display={`#${log.id}`} />
                      </td>
                      <td
                        className="py-3.5 px-4 text-[12.5px] ui-mono ui-tabular whitespace-nowrap"
                        style={{ color: 'var(--ui-fg-muted)' }}
                      >
                        {formatDateTime(log.created_at)}
                      </td>
                      <td className="py-3.5 px-4 font-medium" style={{ color: 'var(--ui-fg)' }}>
                        {log.actor}
                      </td>
                      <td className="py-3.5 px-4">
                        <StatusBadge tone={getActionTone(log.action)} label={log.action} />
                      </td>
                      <td className="py-3.5 px-4 ui-mono text-[12px]" style={{ color: 'var(--ui-fg-secondary)' }}>
                        {log.target || '—'}
                      </td>
                      <td className="py-3.5 px-4 text-[12.5px] max-w-[300px] break-words" style={{ color: 'var(--ui-fg-secondary)' }}>
                        {log.detail || '—'}
                      </td>
                      <td
                        className="py-3.5 px-4 text-right ui-mono ui-tabular text-[12px] whitespace-nowrap"
                        style={{ color: 'var(--ui-fg-muted)' }}
                      >
                        {log.ip || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination
              page={page}
              pageSize={pageSize}
              total={result.total}
              onPageChange={setPage}
            />
          </>
        )}
      </section>
    </div>
  );
};
