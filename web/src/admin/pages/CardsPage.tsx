import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Upload, Eye, EyeOff, Ban, Search, X, Trash2, Copy } from 'lucide-react';
import { apiRequest, copyToClipboard, formatDateTime } from '../../lib/api';
import type { AdminCardItem, PaginatedResult, Product } from '../../types/api';
import { useToast } from '../../components/ui/Toast';
import {
  Button,
  ConfirmModal,
  ConfirmTextButton,
  CopyMonoText,
  Modal,
  EmptyState,
  Pagination,
  SegmentedTabs,
  Select,
  StatusBadge,
  TableCard,
  TableLoading,
  ToggleSwitch,
  getCardStatusMeta,
} from '../components/AdminUI';

interface ImportResult {
  imported: number;
  duplicates: number;
  skipped_empty: number;
  duplicate_keys?: string[];
}

const STATUS_TABS = [
  { value: '', label: '全部' },
  { value: 'available', label: '可用' },
  { value: 'locked', label: '锁定中' },
  { value: 'sold', label: '已售出' },
  { value: 'void', label: '已作废' },
];

function formatNowBatchNote(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

export const CardsPage: React.FC = () => {
  const { showToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const [products, setProducts] = useState<Product[]>([]);
  const [skuFilter, setSkuFilter] = useState<string>(() => searchParams.get('sku_id') || '');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [searchInput, setSearchInput] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [page, setPage] = useState(1);
  const pageSize = 20;

  const [result, setResult] = useState<PaginatedResult<AdminCardItem>>({
    items: [],
    total: 0,
    page: 1,
    page_size: pageSize,
  });
  const [loading, setLoading] = useState(true);

  // Revealed plaintext map (card id -> plaintext)
  const [revealed, setRevealed] = useState<Record<number, string>>({});
  const [revealingId, setRevealingId] = useState<number | null>(null);
  const [voidTarget, setVoidTarget] = useState<AdminCardItem | null>(null);

  // Batch import drawer
  const [importOpen, setImportOpen] = useState(false);
  const [importSkuId, setImportSkuId] = useState<string>('');
  const [importRawText, setImportRawText] = useState('');
  const [importBatchNote, setImportBatchNote] = useState('');
  const [allowDuplicates, setAllowDuplicates] = useState(false);
  const [importing, setImporting] = useState(false);
  const [duplicateKeys, setDuplicateKeys] = useState<string[]>([]);

  const skuOptions = useMemo(() => {
    const list: Array<{ id: number; label: string; stock: number }> = [];
    products.forEach((p) => {
      const skus = p.skus || [];
      skus.forEach((s) => {
        const isSingleDefault = skus.length === 1 && !s.name.trim();
        list.push({
          id: s.id,
          label: isSingleDefault ? p.name : `${p.name} · ${s.name.trim() || '默认规格'}`,
          stock: s.stock,
        });
      });
    });
    return list;
  }, [products]);

  const productsWithoutSku = useMemo(
    () => products.filter((p) => !p.skus || p.skus.length === 0),
    [products]
  );

  const loadProducts = useCallback(async () => {
    try {
      const prods = await apiRequest<Product[]>('/api/v1/admin/products');
      setProducts(prods || []);
    } catch {
      // ignore secondary error
    }
  }, []);

  // Debounced search (~300ms)
  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === searchQuery) return;
    const timer = window.setTimeout(() => {
      setSearchQuery(trimmed);
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput, searchQuery]);

  const loadCards = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (skuFilter) params.set('sku_id', skuFilter);
      if (statusFilter) params.set('status', statusFilter);
      if (searchQuery) params.set('q', searchQuery);
      params.set('page', String(page));
      params.set('page_size', String(pageSize));
      const res = await apiRequest<PaginatedResult<AdminCardItem>>(
        `/api/v1/admin/cards?${params.toString()}`
      );
      setResult(res || { items: [], total: 0, page: 1, page_size: pageSize });
    } catch (err) {
      showToast(err instanceof Error ? err.message : '加载卡密列表失败', 'error');
    } finally {
      setLoading(false);
    }
  }, [skuFilter, statusFilter, searchQuery, page, showToast]);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  useEffect(() => {
    loadCards();
  }, [loadCards]);

  const handleSkuFilterChange = (val: string) => {
    setSkuFilter(val);
    setPage(1);
    if (val) {
      setSearchParams({ sku_id: val });
    } else {
      setSearchParams({});
    }
  };

  const openImportDrawer = () => {
    setImportSkuId(skuFilter || (skuOptions[0] ? String(skuOptions[0].id) : ''));
    setImportRawText('');
    setImportBatchNote(formatNowBatchNote());
    setAllowDuplicates(false);
    setImportOpen(true);
  };

  const handleImport = async () => {
    if (!importSkuId) {
      showToast('请选择目标规格 SKU', 'error');
      return;
    }
    if (!importRawText.trim()) {
      showToast('请输入要导入的卡密内容（每行一条）', 'error');
      return;
    }
    setImporting(true);
    try {
      const res = await apiRequest<ImportResult>('/api/v1/admin/cards/import', {
        method: 'POST',
        body: JSON.stringify({
          sku_id: Number(importSkuId),
          raw_text: importRawText,
          batch_note: importBatchNote.trim(),
          allow_duplicates: allowDuplicates,
        }),
      });
      setImportRawText('');
      setImportOpen(false);
      if (Array.isArray(res.duplicate_keys) && res.duplicate_keys.length > 0) {
        setDuplicateKeys(res.duplicate_keys);
      }
      const summary =
        res.duplicates > 0
          ? `成功入库 ${res.imported} 条，重复跳过 ${res.duplicates} 条`
          : `成功入库 ${res.imported} 条卡密`;
      showToast(summary, 'success');
      await Promise.all([loadCards(), loadProducts()]);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '导入卡密失败', 'error');
    } finally {
      setImporting(false);
    }
  };

  const handleReveal = async (card: AdminCardItem) => {
    if (revealed[card.id]) {
      setRevealed((prev) => {
        const next = { ...prev };
        delete next[card.id];
        return next;
      });
      return;
    }
    setRevealingId(card.id);
    try {
      const res = await apiRequest<{ id: number; plaintext: string }>(
        `/api/v1/admin/cards/${card.id}/reveal`,
        { method: 'POST' }
      );
      setRevealed((prev) => ({ ...prev, [card.id]: res.plaintext }));
    } catch (err) {
      showToast(err instanceof Error ? err.message : '查看明文失败', 'error');
    } finally {
      setRevealingId(null);
    }
  };

  const handleVoid = async (card: AdminCardItem) => {
    try {
      await apiRequest(`/api/v1/admin/cards/${card.id}/void`, { method: 'POST' });
      showToast('卡密已作废', 'success');
      await Promise.all([loadCards(), loadProducts()]);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '作废卡密失败', 'error');
    }
  };

  const handlePurgeVoid = async () => {
    try {
      const params = new URLSearchParams({ status: 'void' });
      if (skuFilter) params.set('sku_id', skuFilter);
      await apiRequest(`/api/v1/admin/cards/purge?${params.toString()}`, {
        method: 'DELETE',
      });
      showToast('已清理作废卡密', 'success');
      setPage(1);
      await loadCards();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '清理作废卡密失败', 'error');
    }
  };

  const handleCopyDuplicateKeys = async () => {
    const ok = await copyToClipboard(duplicateKeys.join('\n'));
    if (ok) {
      showToast('已复制全部重复卡密', 'success');
    } else {
      showToast('复制失败，请手动复制', 'error');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1
            className="ui-serif text-[24px] sm:text-[26px] font-medium tracking-tight leading-tight"
            style={{ color: 'var(--ui-fg)' }}
          >
            卡密库存
          </h1>
          <p className="text-[13px] mt-1" style={{ color: 'var(--ui-fg-muted)' }}>
            按商品规格批量加密入库、安全查看明文、作废与清理历史卡密。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ConfirmTextButton
            label="清理作废卡密"
            confirmLabel="确认清理"
            title="清理全部已作废卡密"
            description="将永久删除当前筛选范围内所有状态为「已作废」的卡密记录，此操作不可撤销并会记入审计日志。"
            variant="soft"
            size="md"
            icon={<Trash2 className="w-3.5 h-3.5 shrink-0" />}
            onConfirm={handlePurgeVoid}
          />
          <button
            type="button"
            onClick={openImportDrawer}
            className="inline-flex items-center gap-1.5 h-[36px] px-3.5 rounded-[10px] text-[13px] font-medium cursor-pointer"
            style={{
              backgroundColor: 'var(--ui-primary)',
              color: 'var(--ui-fg-on-primary)',
            }}
          >
            <Upload className="w-3.5 h-3.5" />
            批量导入
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <Select
            ariaLabel="按规格筛选"
            value={skuFilter}
            onChange={handleSkuFilterChange}
            options={[
              { value: '', label: '全部商品规格' },
              ...skuOptions.map((opt) => ({
                value: String(opt.id),
                label: `${opt.label}（可用 ${opt.stock}）`,
              })),
            ]}
            className="min-w-[220px] max-w-full"
          />

          <SegmentedTabs
            ariaLabel="按状态筛选卡密"
            value={statusFilter}
            onChange={(val) => {
              setStatusFilter(val);
              setPage(1);
            }}
            options={STATUS_TABS}
          />
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            setSearchQuery(searchInput.trim());
            setPage(1);
          }}
          className="relative w-full sm:w-[270px]"
        >
          <Search
            className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            style={{ color: 'var(--ui-fg-muted)' }}
          />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="搜索卡密、订单号、备注或 #ID..."
            aria-label="搜索卡密"
            className="ui-input w-full h-[36px] pl-8 pr-8 text-[13px]"
          />
          {searchInput && (
            <button
              type="button"
              onClick={() => {
                setSearchInput('');
                setSearchQuery('');
                setPage(1);
              }}
              aria-label="清空搜索"
              className="absolute right-2 top-1/2 -translate-y-1/2 w-5 h-5 rounded-[6px] inline-flex items-center justify-center cursor-pointer hover:bg-[var(--ui-surface-hover)]"
              style={{ color: 'var(--ui-fg-muted)' }}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </form>
      </div>

      {/* Cards Table */}
      <div>
        <TableCard>
          {loading && result.items.length === 0 ? (
            <TableLoading label="正在加载卡密…" />
          ) : result.items.length === 0 ? (
            <EmptyState
              illustration="cards"
              title="暂无匹配卡密"
              description={
                skuFilter || statusFilter || searchQuery
                  ? '当前筛选条件下没有卡密记录，可清空筛选查看全部库存。'
                  : '为商品规格批量加密入库卡密后，买家付款完成即可自动发货。'
              }
              action={
                skuFilter || statusFilter || searchQuery ? (
                  <button
                    type="button"
                    onClick={() => {
                      handleSkuFilterChange('');
                      setStatusFilter('');
                      setSearchInput('');
                      setSearchQuery('');
                      setPage(1);
                    }}
                    className="inline-flex items-center justify-center h-[38px] px-4 rounded-[10px] text-[13px] font-medium cursor-pointer hover:bg-[var(--ui-surface-hover)]"
                    style={{
                      border: '1px solid var(--ui-border-strong)',
                      backgroundColor: 'var(--ui-surface)',
                      color: 'var(--ui-fg)',
                    }}
                  >
                    清空筛选
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={openImportDrawer}
                    className="inline-flex items-center gap-1.5 h-[40px] px-5 rounded-[10px] text-[13.5px] font-medium cursor-pointer transition-opacity hover:opacity-90"
                    style={{
                      backgroundColor: 'var(--ui-primary)',
                      color: 'var(--ui-fg-on-primary)',
                    }}
                  >
                    <Upload className="w-4 h-4 shrink-0" />
                    批量导入卡密
                  </button>
                )
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left border-collapse">
                <thead>
                  <tr
                    className="h-[38px] text-[11px] font-medium tracking-wider"
                    style={{
                      backgroundColor: 'var(--ui-bg-subtle)',
                      color: 'var(--ui-fg-muted)',
                      borderBottom: '1px solid var(--ui-border)',
                    }}
                  >
                    <th className="px-4 font-medium w-[90px]">ID</th>
                    <th className="px-4 font-medium">商品与规格</th>
                    <th className="px-4 font-medium w-[280px] min-w-[280px]">卡密内容</th>
                    <th className="px-4 font-medium w-[96px]">状态</th>
                    <th className="px-4 font-medium">批次备注 / 关联订单</th>
                    <th className="px-4 font-medium text-right w-[170px]">入库时间</th>
                    <th className="px-4 font-medium text-right w-[164px]">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--ui-border)' }}>
                  {result.items.map((card) => {
                    const st = getCardStatusMeta(card.status);
                    const plain = revealed[card.id];
                    return (
                      <tr
                        key={card.id}
                        className="text-[13px] transition-colors hover:bg-[var(--ui-surface-hover)]"
                        style={{ borderColor: 'var(--ui-border)' }}
                      >
                        <td className="py-3.5 px-4" style={{ color: 'var(--ui-fg-muted)' }}>
                          <CopyMonoText value={String(card.id)} display={`#${card.id}`} />
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="font-medium" style={{ color: 'var(--ui-fg)' }}>
                            {card.product_name}
                          </div>
                          <div className="text-[12px]" style={{ color: 'var(--ui-fg-muted)' }}>
                            {card.sku_name || '默认规格'}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 w-[280px] min-w-[280px] max-w-[280px]">
                          {plain ? (
                            <CopyMonoText value={plain} className="max-w-[252px]" />
                          ) : (
                            <span
                              className="inline-block ui-mono text-[12.5px] max-w-[252px] truncate align-middle"
                              style={{ color: 'var(--ui-fg-secondary)' }}
                            >
                              {card.masked_key}
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-4">
                          <StatusBadge tone={st.tone} label={st.label} />
                        </td>
                        <td className="py-3.5 px-4 text-[12.5px]" style={{ color: 'var(--ui-fg-muted)' }}>
                          <div>{card.batch_note || '—'}</div>
                          {card.order_no && (
                            <div className="mt-0.5">
                              <CopyMonoText value={card.order_no} />
                            </div>
                          )}
                        </td>
                        <td
                          className="py-3.5 px-4 text-right text-[12.5px] ui-mono ui-tabular whitespace-nowrap"
                          style={{ color: 'var(--ui-fg-muted)' }}
                        >
                          {formatDateTime(card.created_at)}
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={revealingId === card.id}
                              onClick={() => handleReveal(card)}
                              className="inline-flex items-center justify-center gap-1.5 h-[30px] px-2.5 rounded-[8px] text-[12px] font-medium transition-colors cursor-pointer disabled:opacity-50 hover:bg-[var(--ui-surface-hover)]"
                              style={{
                                border: '1px solid var(--ui-border-strong)',
                                backgroundColor: 'var(--ui-surface)',
                                color: 'var(--ui-fg)',
                              }}
                            >
                              {plain ? (
                                <EyeOff className="w-3.5 h-3.5 shrink-0" strokeWidth={1.8} />
                              ) : (
                                <Eye className="w-3.5 h-3.5 shrink-0" strokeWidth={1.8} />
                              )}
                              {plain ? '隐藏' : '查看'}
                            </button>
                            {card.status === 'available' && (
                              <button
                                type="button"
                                onClick={() => setVoidTarget(card)}
                                className="inline-flex items-center justify-center gap-1.5 h-[30px] px-2.5 rounded-[8px] text-[12px] font-medium transition-opacity hover:opacity-90 cursor-pointer"
                                style={{
                                  color: 'var(--ui-danger)',
                                  backgroundColor: 'var(--ui-danger-subtle)',
                                  border: '1px solid var(--ui-danger-border)',
                                }}
                              >
                                <Ban className="w-3.5 h-3.5 shrink-0" strokeWidth={1.8} />
                                作废
                              </button>
                            )}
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
        open={Boolean(voidTarget)}
        onClose={() => setVoidTarget(null)}
        title={voidTarget ? `作废卡密 #${voidTarget.id}` : '作废卡密'}
        description={
          voidTarget
            ? `作废后该卡密（${voidTarget.masked_key}）将不再参与自动发货，操作将记入审计日志且不可恢复为可用状态。`
            : undefined
        }
        confirmLabel="确认作废"
        onConfirm={async () => {
          if (voidTarget) await handleVoid(voidTarget);
        }}
      />

      {/* Batch Import Modal */}
      <Modal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="批量导入卡密"
        subtitle="每行一条卡密，系统将自动去重、过滤空行并使用 AES-256-GCM 加密入库"
        width={580}
        footer={
          <>
            <span className="text-[12px]" style={{ color: 'var(--ui-fg-muted)' }}>
              当前输入 {importRawText.split('\n').filter((l) => l.trim()).length} 行非空卡密
            </span>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="inline-flex items-center justify-center h-[36px] px-3.5 rounded-[10px] text-[13px] font-medium cursor-pointer hover:bg-[var(--ui-surface-hover)]"
                style={{
                  border: '1px solid var(--ui-border-strong)',
                  backgroundColor: 'var(--ui-surface)',
                  color: 'var(--ui-fg)',
                }}
              >
                关闭
              </button>
              <button
                type="button"
                disabled={importing || !importSkuId || !importRawText.trim()}
                onClick={handleImport}
                className="inline-flex items-center justify-center h-[36px] px-3.5 rounded-[10px] text-[13px] font-medium transition-colors cursor-pointer disabled:cursor-not-allowed"
                style={{
                  backgroundColor:
                    importSkuId && importRawText.trim()
                      ? 'var(--ui-primary)'
                      : 'var(--ui-disabled-bg)',
                  color:
                    importSkuId && importRawText.trim()
                      ? 'var(--ui-fg-on-primary)'
                      : 'var(--ui-disabled-fg)',
                }}
              >
                {importing ? '正在加密入库…' : '确认导入'}
              </button>
            </div>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
              目标商品规格 (SKU) <span className="text-[var(--ui-danger)]">*</span>
            </label>
            <Select
              ariaLabel="目标商品规格"
              value={importSkuId}
              onChange={setImportSkuId}
              options={[
                { value: '', label: '请选择规格' },
                ...skuOptions.map((opt) => ({
                  value: String(opt.id),
                  label: `${opt.label}（当前可用 ${opt.stock}）`,
                })),
              ]}
              className="w-full"
            />
            {productsWithoutSku.length > 0 && (
              <p className="text-[12px] mt-1.5 leading-relaxed" style={{ color: 'var(--ui-fg-muted)' }}>
                以下商品尚未设置售价规格，请先前往
                <Link
                  to="/admin/products"
                  onClick={() => setImportOpen(false)}
                  className="mx-1 underline underline-offset-2 font-medium"
                  style={{ color: 'var(--ui-accent-fg)' }}
                >
                  商品管理
                </Link>
                编辑添加价格后再导入卡密：{productsWithoutSku.map((p) => p.name).join('、')}
              </p>
            )}
          </div>

          <div>
            <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
              批次备注（选填）
            </label>
            <input
              type="text"
              value={importBatchNote}
              onChange={(e) => setImportBatchNote(e.target.value)}
              className="ui-input w-full h-[36px] px-3 text-[13px]"
              placeholder="如：2026年12月首批进货"
            />
          </div>

          <div
            className="flex items-center justify-between gap-4 py-3 px-3.5 rounded-[12px]"
            style={{ backgroundColor: 'var(--ui-bg-subtle)' }}
          >
            <div className="min-w-0">
              <div className="text-[13px] font-medium" style={{ color: 'var(--ui-fg)' }}>
                允许重复卡密
              </div>
              <div className="text-[12px] mt-0.5 leading-relaxed" style={{ color: 'var(--ui-fg-muted)' }}>
                开启后跳过去重检查，允许同规格入库相同内容（适合共享链接或通用激活码）。
              </div>
            </div>
            <ToggleSwitch
              checked={allowDuplicates}
              onChange={setAllowDuplicates}
              label="允许重复卡密"
            />
          </div>

          <div>
            <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
              卡密列表（每行一条）<span className="text-[var(--ui-danger)]">*</span>
            </label>
            <textarea
              rows={9}
              value={importRawText}
              onChange={(e) => setImportRawText(e.target.value)}
              className="ui-input ui-mono w-full px-3 py-2.5 text-[12.5px] leading-relaxed resize-y"
              placeholder={'CARD-AAAA-BBBB-0001\nCARD-AAAA-BBBB-0002\nCARD-AAAA-BBBB-0003'}
            />
          </div>
        </div>
      </Modal>

      {/* Duplicate Keys Detail Modal */}
      <Modal
        open={duplicateKeys.length > 0}
        onClose={() => setDuplicateKeys([])}
        title={`重复卡密明细（已跳过 ${duplicateKeys.length} 条）`}
        subtitle="以下卡密与当前规格库存或本批次内容重复，系统已自动跳过，未重复入库。"
        width={500}
        footer={
          <div className="w-full flex items-center justify-end gap-2.5">
            <Button variant="secondary" size="md" onClick={handleCopyDuplicateKeys}>
              <Copy className="w-3.5 h-3.5 shrink-0" strokeWidth={1.8} />
              复制全部重复项
            </Button>
            <Button variant="primary" size="md" onClick={() => setDuplicateKeys([])}>
              我知道了
            </Button>
          </div>
        }
      >
        <div
          className="rounded-[10px] p-3.5 max-h-[260px] overflow-y-auto ui-mono text-[12.5px] space-y-1"
          style={{
            backgroundColor: 'var(--ui-sunken)',
            border: '1px solid var(--ui-border)',
            color: 'var(--ui-fg)',
          }}
        >
          {duplicateKeys.map((key, idx) => (
            <div key={`${idx}-${key}`} className="break-all leading-relaxed">
              {key}
            </div>
          ))}
        </div>
      </Modal>
    </div>
  );
};
