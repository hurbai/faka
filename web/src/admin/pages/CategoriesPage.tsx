import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Pencil, Trash2 } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import type { Category } from '../../types/api';
import { useToast } from '../../components/ui/Toast';
import {
  ConfirmModal,
  CopyMonoText,
  EmptyState,
  Modal,
  SaveButton,
  TableCard,
  TableLoading,
  TagChip,
  ToggleSwitch,
} from '../components/AdminUI';

interface CategoryForm {
  name: string;
  slug: string;
  description: string;
  sort_order: number;
  is_active: boolean;
}

const EMPTY_FORM: CategoryForm = {
  name: '',
  slug: '',
  description: '',
  sort_order: 10,
  is_active: true,
};

export const CategoriesPage: React.FC = () => {
  const { showToast } = useToast();
  const [items, setItems] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Category | null>(null);
  const [form, setForm] = useState<CategoryForm>(EMPTY_FORM);
  const [initialForm, setInitialForm] = useState<CategoryForm>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Category | null>(null);
  const [sortDrafts, setSortDrafts] = useState<Record<number, string>>({});
  const [savingSortId, setSavingSortId] = useState<number | null>(null);
  const [togglingId, setTogglingId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<Category[]>('/api/v1/admin/categories');
      setItems(res || []);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '加载分类失败', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    load();
  }, [load]);

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setInitialForm(EMPTY_FORM);
    setModalOpen(true);
  };

  const openEdit = (cat: Category) => {
    const f: CategoryForm = {
      name: cat.name,
      slug: cat.slug,
      description: cat.description || '',
      sort_order: cat.sort_order ?? 0,
      is_active: cat.is_active,
    };
    setEditing(cat);
    setForm(f);
    setInitialForm(f);
    setModalOpen(true);
  };

  const isDirty = useMemo(
    () => JSON.stringify(form) !== JSON.stringify(initialForm),
    [form, initialForm]
  );

  const handleSave = async () => {
    if (!form.name.trim() || !form.slug.trim()) {
      showToast('请填写分类名称与 URL 标识 (slug)', 'error');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        slug: form.slug.trim(),
        description: form.description.trim(),
        sort_order: Number(form.sort_order) || 0,
        is_active: form.is_active,
      };
      if (editing) {
        await apiRequest(`/api/v1/admin/categories/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        showToast('分类已更新', 'success');
      } else {
        await apiRequest('/api/v1/admin/categories', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        showToast('分类已创建', 'success');
      }
      setModalOpen(false);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '保存分类失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleInlineSortSave = async (cat: Category) => {
    const raw = sortDrafts[cat.id];
    if (raw === undefined) return;
    const parsed = Number.parseInt(raw.trim(), 10);
    if (Number.isNaN(parsed) || parsed === cat.sort_order) {
      setSortDrafts((prev) => {
        const next = { ...prev };
        delete next[cat.id];
        return next;
      });
      return;
    }
    if (savingSortId === cat.id) return;
    setSavingSortId(cat.id);
    try {
      await apiRequest(`/api/v1/admin/categories/${cat.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: cat.name,
          slug: cat.slug,
          description: cat.description || '',
          sort_order: parsed,
          is_active: cat.is_active,
        }),
      });
      setSortDrafts((prev) => {
        const next = { ...prev };
        delete next[cat.id];
        return next;
      });
      showToast('排序已更新', 'success');
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '更新排序失败', 'error');
    } finally {
      setSavingSortId(null);
    }
  };

  const handleQuickToggle = async (cat: Category, nextActive: boolean) => {
    if (togglingId === cat.id) return;
    setTogglingId(cat.id);
    try {
      await apiRequest(`/api/v1/admin/categories/${cat.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: cat.name,
          slug: cat.slug,
          description: cat.description || '',
          sort_order: cat.sort_order,
          is_active: nextActive,
        }),
      });
      showToast(`${nextActive ? '已启用' : '已停用'} ${cat.name}`, 'success');
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '更新分类状态失败', 'error');
    } finally {
      setTogglingId(null);
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await apiRequest(`/api/v1/admin/categories/${id}`, { method: 'DELETE' });
      showToast('分类已删除', 'success');
      if (editing?.id === id) {
        setModalOpen(false);
      }
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '删除分类失败', 'error');
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Bar */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1
            className="ui-serif text-[24px] sm:text-[26px] font-medium tracking-tight leading-tight"
            style={{ color: 'var(--ui-fg)' }}
          >
            分类管理
          </h1>
          <p className="text-[13px] mt-1" style={{ color: 'var(--ui-fg-muted)' }}>
            组织商品陈列目录、URL 标识与前台排序权重。
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 h-[36px] px-4 rounded-[10px] text-[13px] font-medium cursor-pointer"
          style={{
            backgroundColor: 'var(--ui-primary)',
            color: 'var(--ui-fg-on-primary)',
          }}
        >
          <Plus className="w-4 h-4" />
          新增分类
        </button>
      </div>

      {/* Structured Single-Card Table */}
      <TableCard>
        {loading && items.length === 0 ? (
          <TableLoading label="正在加载分类…" />
        ) : items.length === 0 ? (
          <EmptyState
            illustration="categories"
            title="暂无商品分类"
            description="创建分类后，商品即可按分类在前台展示与筛选。"
            action={
              <button
                type="button"
                onClick={openCreate}
                className="inline-flex items-center gap-1.5 h-[40px] px-5 rounded-[10px] text-[13.5px] font-medium cursor-pointer transition-opacity hover:opacity-90"
                style={{
                  backgroundColor: 'var(--ui-primary)',
                  color: 'var(--ui-fg-on-primary)',
                }}
              >
                <Plus className="w-4 h-4 shrink-0" />
                新增第一个分类
              </button>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] table-fixed text-left border-collapse">
              <thead>
                <tr
                  className="h-[38px] text-[11px] font-medium tracking-wider"
                  style={{
                    backgroundColor: 'var(--ui-bg-subtle)',
                    color: 'var(--ui-fg-muted)',
                    borderBottom: '1px solid var(--ui-border)',
                  }}
                >
                  <th className="px-4 font-medium w-[10%]">ID</th>
                  <th className="px-4 font-medium w-[28%]">名称</th>
                  <th className="px-4 font-medium w-[24%]">SLUG</th>
                  <th
                    className="px-4 font-medium w-[10%]"
                    title="数字越小越靠前，前台同步按此顺序展示"
                  >
                    排序
                  </th>
                  <th className="px-4 font-medium w-[12%]">状态</th>
                  <th className="px-4 font-medium text-right w-[16%]">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--ui-border)' }}>
                {items.map((cat) => (
                  <tr
                    key={cat.id}
                    className="text-[13.5px] transition-colors hover:bg-[var(--ui-surface-hover)]"
                    style={{ borderColor: 'var(--ui-border)' }}
                  >
                    <td className="py-3.5 px-4" style={{ color: 'var(--ui-fg-muted)' }}>
                      <CopyMonoText value={String(cat.id)} display={`#${cat.id}`} />
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-2">
                        <span className="font-medium" style={{ color: 'var(--ui-fg)' }}>
                          {cat.name}
                        </span>
                        <TagChip
                          label={
                            typeof cat.product_count === 'number'
                              ? `${cat.product_count} 个商品`
                              : '一级'
                          }
                        />
                      </div>
                    </td>
                    <td className="py-3.5 px-4 ui-mono text-[12.5px]" style={{ color: 'var(--ui-fg-secondary)' }}>
                      {cat.slug}
                    </td>
                    <td className="py-3.5 px-4">
                      <input
                        type="number"
                        aria-label={`${cat.name} 排序`}
                        title="数字越小越靠前，回车或失焦自动保存"
                        disabled={savingSortId === cat.id}
                        value={
                          sortDrafts[cat.id] !== undefined
                            ? sortDrafts[cat.id]
                            : String(cat.sort_order)
                        }
                        onChange={(e) =>
                          setSortDrafts((prev) => ({ ...prev, [cat.id]: e.target.value }))
                        }
                        onBlur={() => handleInlineSortSave(cat)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            (e.currentTarget as HTMLInputElement).blur();
                          } else if (e.key === 'Escape') {
                            setSortDrafts((prev) => {
                              const next = { ...prev };
                              delete next[cat.id];
                              return next;
                            });
                            (e.currentTarget as HTMLInputElement).blur();
                          }
                        }}
                        className="w-[64px] h-[30px] px-2 rounded-[8px] ui-input ui-mono ui-tabular text-[13px] text-center disabled:opacity-50"
                      />
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <ToggleSwitch
                          checked={cat.is_active}
                          disabled={togglingId === cat.id}
                          onChange={(next) => handleQuickToggle(cat, next)}
                          label={`切换 ${cat.name} 启用状态`}
                        />
                        <span
                          className="text-[12px] font-medium"
                          style={{ color: cat.is_active ? 'var(--ui-fg)' : 'var(--ui-fg-muted)' }}
                        >
                          {cat.is_active ? '启用' : '停用'}
                        </span>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEdit(cat)}
                          className="inline-flex items-center justify-center gap-1.5 h-[30px] px-2.5 rounded-[8px] text-[12px] font-medium transition-colors cursor-pointer hover:bg-[var(--ui-surface-hover)]"
                          style={{
                            border: '1px solid var(--ui-border-strong)',
                            backgroundColor: 'var(--ui-surface)',
                            color: 'var(--ui-fg)',
                          }}
                        >
                          <Pencil className="w-3.5 h-3.5 shrink-0" strokeWidth={1.8} />
                          编辑
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(cat)}
                          className="inline-flex items-center justify-center gap-1.5 h-[30px] px-2.5 rounded-[8px] text-[12px] font-medium transition-opacity hover:opacity-90 cursor-pointer"
                          style={{
                            color: 'var(--ui-danger)',
                            backgroundColor: 'var(--ui-danger-subtle)',
                            border: '1px solid var(--ui-danger-border)',
                          }}
                        >
                          <Trash2 className="w-3.5 h-3.5 shrink-0" strokeWidth={1.8} />
                          删除
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </TableCard>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title={deleteTarget ? `删除分类「${deleteTarget.name}」` : '删除分类'}
        description="删除分类后不可恢复。若该分类下仍有商品，请先将商品迁移至其他分类后再删除。"
        confirmLabel="确认删除"
        onConfirm={async () => {
          if (deleteTarget) await handleDelete(deleteTarget.id);
        }}
      />

      {/* Centered Create / Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? '编辑分类' : '新增分类'}
        subtitle="排序数字越小越靠前展示"
        width={540}
        footer={
          <div className="w-full flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="inline-flex items-center justify-center h-[36px] px-3.5 rounded-[10px] text-[13px] font-medium cursor-pointer hover:bg-[var(--ui-surface-hover)]"
              style={{
                border: '1px solid var(--ui-border-strong)',
                backgroundColor: 'var(--ui-surface)',
                color: 'var(--ui-fg)',
              }}
            >
              取消
            </button>
            <SaveButton dirty={isDirty} saving={saving} onClick={handleSave} />
          </div>
        }
      >
        <div className="space-y-4">
          <div>
            <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
              分类名称 <span className="text-[var(--ui-danger)]">*</span>
            </label>
            <input
              type="text"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="ui-input w-full h-[36px] px-3 text-[13px]"
              placeholder="如：效率工具"
            />
          </div>

          <div>
            <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
              URL 标识 (Slug) <span className="text-[var(--ui-danger)]">*</span>
            </label>
            <input
              type="text"
              value={form.slug}
              onChange={(e) => setForm({ ...form, slug: e.target.value })}
              className="ui-input ui-mono w-full h-[36px] px-3 text-[13px]"
              placeholder="如：tools"
            />
          </div>

          <div>
            <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
              分类简介
            </label>
            <textarea
              rows={3}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="ui-input w-full px-3 py-2 text-[13px] resize-y"
              placeholder="简短介绍该分类下的数字商品"
            />
          </div>

          <div>
            <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
              排序权重
            </label>
            <input
              type="number"
              value={form.sort_order}
              onChange={(e) => setForm({ ...form, sort_order: Number(e.target.value) })}
              className="ui-input ui-tabular w-full h-[36px] px-3 text-[13px]"
            />
            <p className="text-[12px] mt-1.5" style={{ color: 'var(--ui-fg-muted)' }}>
              数字越小越靠前，前台同步按此顺序展示
            </p>
          </div>

          <div
            className="flex items-center justify-between py-3 px-3.5 rounded-[12px]"
            style={{ backgroundColor: 'var(--ui-bg-subtle)' }}
          >
            <div>
              <div className="text-[13.5px] font-medium" style={{ color: 'var(--ui-fg)' }}>
                前台显示此分类
              </div>
              <div className="text-[12px]" style={{ color: 'var(--ui-fg-muted)' }}>
                关闭后前台将隐藏此分类入口
              </div>
            </div>
            <ToggleSwitch
              checked={form.is_active}
              onChange={(v) => setForm({ ...form, is_active: v })}
            />
          </div>
        </div>
      </Modal>
    </div>
  );
};
