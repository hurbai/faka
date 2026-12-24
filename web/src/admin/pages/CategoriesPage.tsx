import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, RefreshCw } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import type { Category } from '../../types/api';
import { useToast } from '../../components/ui/Toast';
import {
  ConfirmTextButton,
  Modal,
  EmptyState,
  SaveButton,
  StatusBadge,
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

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<Category | null>(null);
  const [form, setForm] = useState<CategoryForm>(EMPTY_FORM);
  const [initialForm, setInitialForm] = useState<CategoryForm>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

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
    setDrawerOpen(true);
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
    setDrawerOpen(true);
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
      setDrawerOpen(false);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '保存分类失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (cat: Category, next: boolean) => {
    try {
      await apiRequest(`/api/v1/admin/categories/${cat.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: cat.name,
          slug: cat.slug,
          description: cat.description,
          sort_order: cat.sort_order,
          is_active: next,
        }),
      });
      setItems((prev) => prev.map((c) => (c.id === cat.id ? { ...c, is_active: next } : c)));
      showToast(next ? '分类已启用' : '分类已停用', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '更新状态失败', 'error');
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await apiRequest(`/api/v1/admin/categories/${id}`, { method: 'DELETE' });
      showToast('分类已删除', 'success');
      setDrawerOpen(false);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '删除分类失败', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="ui-serif text-[24px] sm:text-[26px] font-semibold" style={{ color: 'var(--ui-fg)' }}>
          分类管理
        </h1>
        <div className="flex items-center gap-2">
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
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 h-[36px] px-3.5 rounded-[10px] text-[13px] font-medium cursor-pointer"
            style={{
              backgroundColor: 'var(--ui-primary)',
              color: 'var(--ui-fg-on-primary)',
            }}
          >
            <Plus className="w-4 h-4" />
            新建分类
          </button>
        </div>
      </div>

      <section
        className="rounded-[18px] overflow-hidden"
        style={{
          backgroundColor: 'var(--ui-surface)',
          border: '1px solid var(--ui-border)',
        }}
      >
        {items.length === 0 ? (
          <EmptyState
            title={loading ? '正在加载分类…' : '暂无商品分类'}
            description={loading ? undefined : '创建分类后，商品即可按分类在前台展示与筛选。'}
            action={
              !loading && (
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
                  新建分类
                </button>
              )
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left border-collapse">
              <thead>
                <tr
                  className="text-[12px] font-medium"
                  style={{
                    color: 'var(--ui-fg-muted)',
                    borderBottom: '1px solid var(--ui-border)',
                  }}
                >
                  <th className="py-3 px-5 font-medium">分类名称</th>
                  <th className="py-3 px-4 font-medium">标识 (Slug)</th>
                  <th className="py-3 px-4 font-medium">简介</th>
                  <th className="py-3 px-4 font-medium text-right">排序</th>
                  <th className="py-3 px-4 font-medium">启用状态</th>
                  <th className="py-3 px-5 font-medium text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--ui-border)' }}>
                {items.map((cat) => (
                  <tr key={cat.id} className="text-[13.5px]" style={{ borderColor: 'var(--ui-border)' }}>
                    <td className="py-3.5 px-5 font-medium" style={{ color: 'var(--ui-fg)' }}>
                      {cat.name}
                    </td>
                    <td className="py-3.5 px-4 ui-mono text-[12.5px]" style={{ color: 'var(--ui-fg-secondary)' }}>
                      {cat.slug}
                    </td>
                    <td className="py-3.5 px-4 text-[13px] max-w-[260px] truncate" style={{ color: 'var(--ui-fg-muted)' }}>
                      {cat.description || '—'}
                    </td>
                    <td className="py-3.5 px-4 text-right ui-tabular" style={{ color: 'var(--ui-fg-secondary)' }}>
                      {cat.sort_order}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-2.5">
                        <ToggleSwitch
                          checked={cat.is_active}
                          onChange={(next) => handleToggleActive(cat, next)}
                          label={`切换${cat.name}启用状态`}
                        />
                        <StatusBadge
                          tone={cat.is_active ? 'success' : 'neutral'}
                          label={cat.is_active ? '启用' : '停用'}
                          dot
                        />
                      </div>
                    </td>
                    <td className="py-3.5 px-5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openEdit(cat)}
                        className="h-[30px] px-3 rounded-full text-[12.5px] font-medium cursor-pointer"
                        style={{
                          border: '1px solid var(--ui-border-strong)',
                          color: 'var(--ui-fg)',
                        }}
                      >
                        编辑
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Modal
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={editing ? '编辑分类' : '新建分类'}
        subtitle="排序数字越小越靠前展示"
        width={540}
        footer={
          <>
            <div>
              {editing && (
                <ConfirmTextButton
                  label="删除分类"
                  confirmLabel="确认删除？"
                  onConfirm={() => handleDelete(editing.id)}
                />
              )}
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="h-[38px] px-3.5 rounded-[10px] text-[13.5px] font-medium cursor-pointer"
                style={{ color: 'var(--ui-fg-secondary)' }}
              >
                取消
              </button>
              <SaveButton dirty={isDirty} saving={saving} onClick={handleSave} />
            </div>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
              分类名称 *
            </label>
            <input
              type="text"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="ui-input w-full h-[38px] px-3 text-[13.5px]"
              placeholder="如：效率工具"
            />
          </div>

          <div>
            <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
              URL 标识 (Slug) *
            </label>
            <input
              type="text"
              value={form.slug}
              onChange={(e) => setForm({ ...form, slug: e.target.value })}
              className="ui-input ui-mono w-full h-[38px] px-3 text-[13px]"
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
              className="ui-input w-full px-3 py-2 text-[13.5px] resize-y"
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
              className="ui-input ui-tabular w-full h-[38px] px-3 text-[13.5px]"
            />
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
