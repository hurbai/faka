import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Copy, Eye, Loader2, Trash2, Upload } from 'lucide-react';
import { apiRequest, formatDateTime } from '../../lib/api';
import type { UploadedImageItem } from '../../types/api';
import { useToast } from '../../components/ui/Toast';
import {
  Button,
  ConfirmModal,
  EmptyState,
  Modal,
  SegmentedTabs,
  StatusBadge,
  TableCard,
  TableLoading,
  TagChip,
} from '../components/AdminUI';

type UsageFilter = 'all' | 'used' | 'unused';

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatShortDate(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export const ImagesPage: React.FC = () => {
  const { showToast } = useToast();
  const [images, setImages] = useState<UploadedImageItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<UsageFilter>('all');
  const [uploading, setUploading] = useState(false);
  const [previewItem, setPreviewItem] = useState<UploadedImageItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<UploadedImageItem | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const list = await apiRequest<UploadedImageItem[]>('/api/v1/admin/uploads');
      setImages(Array.isArray(list) ? list : []);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '加载图片列表失败', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    load();
  }, [load]);

  const filteredImages = useMemo(() => {
    if (filter === 'used') {
      return images.filter((img) => Array.isArray(img.used_by) && img.used_by.length > 0);
    }
    if (filter === 'unused') {
      return images.filter((img) => !img.used_by || img.used_by.length === 0);
    }
    return images;
  }, [images, filter]);

  const totalBytes = useMemo(
    () => filteredImages.reduce((acc, img) => acc + (img.size_bytes || 0), 0),
    [filteredImages]
  );

  const handleUploadFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    const oversized = files.find((f) => f.size > 5 * 1024 * 1024);
    if (oversized) {
      showToast(`图片「${oversized.name}」超过 5MB 限制`, 'error');
      return;
    }

    setUploading(true);
    let successCount = 0;
    let lastErr = '';
    try {
      for (const file of files) {
        const formData = new FormData();
        formData.append('file', file);
        try {
          await apiRequest<{ url: string }>('/api/v1/admin/uploads/image', {
            method: 'POST',
            body: formData,
          });
          successCount += 1;
        } catch (err) {
          lastErr = err instanceof Error ? err.message : '上传失败';
        }
      }
      if (successCount > 0) {
        showToast(
          successCount === files.length
            ? `已成功上传 ${successCount} 张图片`
            : `已上传 ${successCount} / ${files.length} 张图片${lastErr ? `（${lastErr}）` : ''}`,
          successCount === files.length ? 'success' : 'info'
        );
        await load();
      } else if (lastErr) {
        showToast(lastErr, 'error');
      }
    } finally {
      setUploading(false);
    }
  };

  const handleCopy = async (text: string, label: string) => {
    const ok = await copyTextToClipboard(text);
    if (ok) {
      showToast(`${label}已复制`, 'success');
    } else {
      showToast('复制失败，请手动复制', 'error');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await apiRequest(`/api/v1/admin/uploads/${encodeURIComponent(deleteTarget.filename)}`, {
        method: 'DELETE',
      });
      showToast('图片已删除', 'success');
      if (previewItem?.filename === deleteTarget.filename) {
        setPreviewItem(null);
      }
      setDeleteTarget(null);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '删除图片失败', 'error');
    }
  };

  const deleteDescription = useMemo(() => {
    if (!deleteTarget) return '';
    const refs = deleteTarget.used_by || [];
    if (refs.length > 0) {
      return `该图片正被「${refs.join('、')}」使用，删除后对应位置将无法显示，确认仍要删除吗？`;
    }
    return `确认删除图片「${deleteTarget.filename}」？删除后文件将从服务器永久移除且不可恢复。`;
  }, [deleteTarget]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1
            className="ui-serif text-[24px] sm:text-[26px] font-medium tracking-tight leading-tight"
            style={{ color: 'var(--ui-fg)' }}
          >
            图片管理
          </h1>
          <p className="text-[13px] mt-1" style={{ color: 'var(--ui-fg-muted)' }}>
            集中管理所有已上传的商品封面、详情插图与收款码图片。
          </p>
        </div>

        <div>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp,image/gif"
            onChange={handleUploadFiles}
            className="hidden"
          />
          <Button
            variant="primary"
            size="md"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
          >
            {uploading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            ) : (
              <Upload className="w-3.5 h-3.5 shrink-0" strokeWidth={1.8} />
            )}
            {uploading ? '上传中…' : '上传图片'}
          </Button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedTabs
          ariaLabel="图片使用状态筛选"
          value={filter}
          onChange={(v) => setFilter(v)}
          options={[
            { value: 'all', label: '全部' },
            { value: 'used', label: '使用中' },
            { value: 'unused', label: '未使用' },
          ]}
        />
        <div className="text-[12.5px] ui-tabular" style={{ color: 'var(--ui-fg-muted)' }}>
          共 {filteredImages.length} 张 · 总计 {formatBytes(totalBytes)}
        </div>
      </div>

      {/* Content */}
      {loading ? (
        <TableCard>
          <TableLoading label="正在加载已上传图片…" />
        </TableCard>
      ) : filteredImages.length === 0 ? (
        <TableCard>
          <EmptyState
            title={filter === 'all' ? '暂无已上传图片' : '当前筛选下暂无图片'}
            description={
              filter === 'all'
                ? '点击右上角「上传图片」或在商品管理、支付配置中上传图片后，将在此集中展示。'
                : '可切换「全部」查看所有已上传的图片文件。'
            }
            action={
              filter === 'all' ? (
                <Button
                  variant="primary"
                  size="md"
                  disabled={uploading}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Upload className="w-3.5 h-3.5 shrink-0" strokeWidth={1.8} />
                  上传图片
                </Button>
              ) : (
                <Button variant="secondary" size="md" onClick={() => setFilter('all')}>
                  查看全部图片
                </Button>
              )
            }
          />
        </TableCard>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
          {filteredImages.map((img) => {
            const refs = img.used_by || [];
            const isUsed = refs.length > 0;
            const usageCaption =
              refs.length > 1 ? `${refs[0]} 等 ${refs.length} 处` : refs[0] || '';

            return (
              <div
                key={img.filename}
                className="rounded-[10px] overflow-hidden flex flex-col transition-colors"
                style={{
                  backgroundColor: 'var(--ui-surface)',
                  border: '1px solid var(--ui-border-strong)',
                }}
              >
                {/* Clickable Preview */}
                <button
                  type="button"
                  onClick={() => setPreviewItem(img)}
                  className="aspect-[4/3] w-full flex items-center justify-center p-3 cursor-pointer transition-opacity hover:opacity-90"
                  style={{
                    backgroundColor: 'var(--ui-bg-subtle)',
                    borderBottom: '1px solid var(--ui-border)',
                  }}
                  title="点击查看大图预览"
                >
                  <img
                    src={img.url}
                    alt={img.filename}
                    className="max-w-full max-h-full object-contain rounded-[6px]"
                    loading="lazy"
                  />
                </button>

                {/* Info */}
                <div className="p-3 flex-1 flex flex-col gap-2 min-w-0">
                  <div className="min-w-0">
                    <div
                      className="ui-mono text-[12px] font-medium truncate"
                      style={{ color: 'var(--ui-fg)' }}
                      title={img.filename}
                    >
                      {img.filename}
                    </div>
                    <div
                      className="text-[11.5px] ui-tabular mt-0.5 truncate"
                      style={{ color: 'var(--ui-fg-muted)' }}
                    >
                      {formatBytes(img.size_bytes)} · {formatShortDate(img.created_at)}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 min-w-0">
                    <StatusBadge
                      tone={isUsed ? 'success' : 'neutral'}
                      label={isUsed ? '使用中' : '未使用'}
                    />
                    {isUsed && (
                      <span
                        className="text-[11.5px] truncate min-w-0 flex-1"
                        style={{ color: 'var(--ui-fg-muted)' }}
                        title={refs.join('、')}
                      >
                        {usageCaption}
                      </span>
                    )}
                  </div>

                  {/* Action Row */}
                  <div
                    className="flex items-center gap-1.5 pt-2 mt-auto"
                    style={{ borderTop: '1px solid var(--ui-border)' }}
                  >
                    <button
                      type="button"
                      onClick={() => handleCopy(img.url, '图片链接')}
                      className="flex-1 min-w-0 inline-flex items-center justify-center gap-1 h-[30px] px-2 rounded-[8px] text-[12px] font-medium cursor-pointer transition-colors hover:bg-[var(--ui-surface-hover)]"
                      style={{
                        border: '1px solid var(--ui-border-strong)',
                        backgroundColor: 'var(--ui-surface)',
                        color: 'var(--ui-fg)',
                      }}
                      title="复制图片链接"
                    >
                      <Copy className="w-3.5 h-3.5 shrink-0" strokeWidth={1.8} />
                      <span className="truncate">复制链接</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewItem(img)}
                      className="inline-flex items-center justify-center gap-1 h-[30px] px-2 rounded-[8px] text-[12px] font-medium cursor-pointer transition-colors hover:bg-[var(--ui-surface-hover)] shrink-0"
                      style={{
                        border: '1px solid var(--ui-border-strong)',
                        backgroundColor: 'var(--ui-surface)',
                        color: 'var(--ui-fg)',
                      }}
                      title="预览图片详情"
                    >
                      <Eye className="w-3.5 h-3.5 shrink-0" strokeWidth={1.8} />
                      预览
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(img)}
                      className="inline-flex items-center justify-center gap-1 h-[30px] px-2 rounded-[8px] text-[12px] font-medium cursor-pointer transition-opacity hover:opacity-85 shrink-0"
                      style={{
                        backgroundColor: 'var(--ui-danger-subtle)',
                        color: 'var(--ui-danger)',
                        border: '1px solid var(--ui-danger-border)',
                      }}
                      title="删除图片"
                    >
                      <Trash2 className="w-3.5 h-3.5 shrink-0" strokeWidth={1.8} />
                      删除
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Centered Image Preview Modal */}
      <Modal
        open={Boolean(previewItem)}
        onClose={() => setPreviewItem(null)}
        title="图片详情"
        subtitle={
          previewItem
            ? `${previewItem.filename} · ${formatBytes(previewItem.size_bytes)} · ${formatDateTime(previewItem.created_at)}`
            : undefined
        }
        width={640}
        footer={
          previewItem ? (
            <>
              <Button
                variant="danger"
                size="md"
                onClick={() => setDeleteTarget(previewItem)}
              >
                <Trash2 className="w-3.5 h-3.5 shrink-0" strokeWidth={1.8} />
                删除图片
              </Button>
              <Button variant="secondary" size="md" onClick={() => setPreviewItem(null)}>
                关闭
              </Button>
            </>
          ) : undefined
        }
      >
        {previewItem && (
          <div className="space-y-4">
            <div
              className="rounded-[10px] p-4 flex items-center justify-center min-h-[200px] max-h-[360px]"
              style={{
                backgroundColor: 'var(--ui-bg-subtle)',
                border: '1px solid var(--ui-border)',
              }}
            >
              <img
                src={previewItem.url}
                alt={previewItem.filename}
                className="max-w-full max-h-[320px] object-contain rounded-[6px]"
              />
            </div>

            <div className="space-y-3">
              {/* Direct URL */}
              <div>
                <div className="text-[12.5px] font-medium mb-1" style={{ color: 'var(--ui-fg-secondary)' }}>
                  图片地址
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={previewItem.url}
                    className="ui-input ui-mono flex-1 min-w-0 h-[36px] px-3 text-[12.5px]"
                  />
                  <Button
                    variant="secondary"
                    size="md"
                    onClick={() => handleCopy(previewItem.url, '图片链接')}
                  >
                    <Copy className="w-3.5 h-3.5 shrink-0" strokeWidth={1.8} />
                    复制
                  </Button>
                </div>
              </div>

              {/* Markdown Snippet */}
              <div>
                <div className="text-[12.5px] font-medium mb-1" style={{ color: 'var(--ui-fg-secondary)' }}>
                  Markdown 引用
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={`![图片](${previewItem.url})`}
                    className="ui-input ui-mono flex-1 min-w-0 h-[36px] px-3 text-[12.5px]"
                  />
                  <Button
                    variant="secondary"
                    size="md"
                    onClick={() => handleCopy(`![图片](${previewItem.url})`, 'Markdown 代码')}
                  >
                    <Copy className="w-3.5 h-3.5 shrink-0" strokeWidth={1.8} />
                    复制
                  </Button>
                </div>
              </div>

              {/* Usage Details */}
              <div>
                <div className="text-[12.5px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
                  引用情况
                </div>
                {previewItem.used_by && previewItem.used_by.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {previewItem.used_by.map((refLabel, idx) => (
                      <TagChip key={`${refLabel}-${idx}`} label={refLabel} />
                    ))}
                  </div>
                ) : (
                  <div className="text-[12.5px]" style={{ color: 'var(--ui-fg-muted)' }}>
                    当前未被任何商品封面、商品详情或支付配置引用，可安全清理。
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Delete Confirmation Modal */}
      <ConfirmModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="删除图片"
        description={deleteDescription}
        confirmLabel="确认删除"
        danger
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
};
