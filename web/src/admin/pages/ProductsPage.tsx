import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, RefreshCw, Layers, Pencil } from 'lucide-react';
import { apiRequest, formatYuan } from '../../lib/api';
import type { Category, Product, SKU } from '../../types/api';
import { useToast } from '../../components/ui/Toast';
import {
  ConfirmTextButton,
  Drawer,
  EmptyState,
  SaveButton,
  StatusBadge,
  ToggleSwitch,
} from '../components/AdminUI';

interface ProductForm {
  category_id: number;
  name: string;
  slug: string;
  summary: string;
  description_md: string;
  cover_tone: 'oat' | 'clay' | 'sage' | 'heather';
  badge: string;
  sort_order: number;
  is_active: boolean;
}

interface SkuForm {
  name: string;
  price_yuan: string;
  original_price_yuan: string;
  max_per_order: number;
  low_stock_threshold: number;
  sort_order: number;
  is_active: boolean;
}

const TONE_OPTIONS: Array<{ value: ProductForm['cover_tone']; label: string; varName: string }> = [
  { value: 'oat', label: '暖燕麦', varName: 'var(--ui-tone-oat)' },
  { value: 'clay', label: '浅陶土', varName: 'var(--ui-tone-clay)' },
  { value: 'sage', label: '鼠尾草', varName: 'var(--ui-tone-sage)' },
  { value: 'heather', label: '灰薰衣草', varName: 'var(--ui-tone-heather)' },
];

function fenToYuanInput(fen: number): string {
  return ((fen || 0) / 100).toFixed(2);
}

function yuanInputToFen(yuan: string): number {
  const num = Number.parseFloat(yuan);
  if (Number.isNaN(num) || num < 0) return 0;
  return Math.round(num * 100);
}

export const ProductsPage: React.FC = () => {
  const { showToast } = useToast();
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);

  // Product drawer state
  const [prodDrawerOpen, setProdDrawerOpen] = useState(false);
  const [editingProd, setEditingProd] = useState<Product | null>(null);
  const [prodForm, setProdForm] = useState<ProductForm>({
    category_id: 0,
    name: '',
    slug: '',
    summary: '',
    description_md: '',
    cover_tone: 'oat',
    badge: '',
    sort_order: 10,
    is_active: true,
  });
  const [initialProdForm, setInitialProdForm] = useState<ProductForm>(prodForm);
  const [savingProd, setSavingProd] = useState(false);

  // SKU drawer state
  const [skuDrawerOpen, setSkuDrawerOpen] = useState(false);
  const [skuProduct, setSkuProduct] = useState<Product | null>(null);
  const [editingSku, setEditingSku] = useState<SKU | null>(null);
  const [skuForm, setSkuForm] = useState<SkuForm>({
    name: '',
    price_yuan: '9.90',
    original_price_yuan: '0.00',
    max_per_order: 5,
    low_stock_threshold: 5,
    sort_order: 10,
    is_active: true,
  });
  const [initialSkuForm, setInitialSkuForm] = useState<SkuForm>(skuForm);
  const [savingSku, setSavingSku] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [prods, cats] = await Promise.all([
        apiRequest<Product[]>('/api/v1/admin/products'),
        apiRequest<Category[]>('/api/v1/admin/categories'),
      ]);
      setProducts(prods || []);
      setCategories(cats || []);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '加载商品失败', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    load();
  }, [load]);

  const openCreateProduct = () => {
    const defaultCatId = categories[0]?.id || 0;
    const f: ProductForm = {
      category_id: defaultCatId,
      name: '',
      slug: '',
      summary: '',
      description_md: '',
      cover_tone: 'oat',
      badge: '',
      sort_order: 10,
      is_active: true,
    };
    setEditingProd(null);
    setProdForm(f);
    setInitialProdForm(f);
    setProdDrawerOpen(true);
  };

  const openEditProduct = (p: Product) => {
    const f: ProductForm = {
      category_id: p.category_id,
      name: p.name,
      slug: p.slug,
      summary: p.summary || '',
      description_md: p.description_md || '',
      cover_tone: p.cover_tone || 'oat',
      badge: p.badge || '',
      sort_order: p.sort_order ?? 0,
      is_active: p.is_active,
    };
    setEditingProd(p);
    setProdForm(f);
    setInitialProdForm(f);
    setProdDrawerOpen(true);
  };

  const prodDirty = useMemo(
    () => JSON.stringify(prodForm) !== JSON.stringify(initialProdForm),
    [prodForm, initialProdForm]
  );

  const handleSaveProduct = async () => {
    if (!prodForm.name.trim() || !prodForm.slug.trim()) {
      showToast('请填写商品名称与 URL 标识', 'error');
      return;
    }
    if (!prodForm.category_id) {
      showToast('请先选择所属分类', 'error');
      return;
    }
    setSavingProd(true);
    try {
      const payload = {
        ...prodForm,
        name: prodForm.name.trim(),
        slug: prodForm.slug.trim(),
        summary: prodForm.summary.trim(),
        badge: prodForm.badge.trim(),
        category_id: Number(prodForm.category_id),
        sort_order: Number(prodForm.sort_order) || 0,
      };
      if (editingProd) {
        await apiRequest(`/api/v1/admin/products/${editingProd.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        showToast('商品已更新', 'success');
      } else {
        await apiRequest('/api/v1/admin/products', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        showToast('商品已创建', 'success');
      }
      setProdDrawerOpen(false);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '保存商品失败', 'error');
    } finally {
      setSavingProd(false);
    }
  };

  const handleDeleteProduct = async (id: number) => {
    try {
      await apiRequest(`/api/v1/admin/products/${id}`, { method: 'DELETE' });
      showToast('商品已删除', 'success');
      setProdDrawerOpen(false);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '删除商品失败', 'error');
    }
  };

  // SKU Drawer handlers
  const openCreateSku = (p: Product) => {
    const f: SkuForm = {
      name: '',
      price_yuan: '9.90',
      original_price_yuan: '0.00',
      max_per_order: 5,
      low_stock_threshold: 5,
      sort_order: (p.skus?.length || 0) * 10 + 10,
      is_active: true,
    };
    setSkuProduct(p);
    setEditingSku(null);
    setSkuForm(f);
    setInitialSkuForm(f);
    setSkuDrawerOpen(true);
  };

  const openEditSku = (p: Product, sku: SKU) => {
    const f: SkuForm = {
      name: sku.name,
      price_yuan: fenToYuanInput(sku.price_fen),
      original_price_yuan: fenToYuanInput(sku.original_price_fen),
      max_per_order: sku.max_per_order || 5,
      low_stock_threshold: sku.low_stock_threshold ?? 5,
      sort_order: sku.sort_order ?? 0,
      is_active: sku.is_active,
    };
    setSkuProduct(p);
    setEditingSku(sku);
    setSkuForm(f);
    setInitialSkuForm(f);
    setSkuDrawerOpen(true);
  };

  const skuDirty = useMemo(
    () => JSON.stringify(skuForm) !== JSON.stringify(initialSkuForm),
    [skuForm, initialSkuForm]
  );

  const handleSaveSku = async () => {
    if (!skuProduct) return;
    if (!skuForm.name.trim()) {
      showToast('请填写规格名称', 'error');
      return;
    }
    const priceFen = yuanInputToFen(skuForm.price_yuan);
    if (priceFen <= 0) {
      showToast('售价必须大于 0 元', 'error');
      return;
    }
    setSavingSku(true);
    try {
      const payload = {
        name: skuForm.name.trim(),
        price_fen: priceFen,
        original_price_fen: yuanInputToFen(skuForm.original_price_yuan),
        max_per_order: Math.max(1, Number(skuForm.max_per_order) || 1),
        low_stock_threshold: Math.max(0, Number(skuForm.low_stock_threshold) || 0),
        sort_order: Number(skuForm.sort_order) || 0,
        is_active: skuForm.is_active,
      };
      if (editingSku) {
        await apiRequest(`/api/v1/admin/skus/${editingSku.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        showToast('规格已更新', 'success');
      } else {
        await apiRequest(`/api/v1/admin/products/${skuProduct.id}/skus`, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        showToast('规格已添加', 'success');
      }
      setSkuDrawerOpen(false);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '保存规格失败', 'error');
    } finally {
      setSavingSku(false);
    }
  };

  const handleDeleteSku = async (skuId: number) => {
    try {
      await apiRequest(`/api/v1/admin/skus/${skuId}`, { method: 'DELETE' });
      showToast('规格已删除', 'success');
      setSkuDrawerOpen(false);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '删除规格失败', 'error');
    }
  };

  const categoryNameMap = useMemo(() => {
    const m = new Map<number, string>();
    categories.forEach((c) => m.set(c.id, c.name));
    return m;
  }, [categories]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="ui-serif text-[24px] sm:text-[26px] font-semibold" style={{ color: 'var(--ui-fg)' }}>
          商品管理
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
            onClick={openCreateProduct}
            className="inline-flex items-center gap-1.5 h-[36px] px-3.5 rounded-[10px] text-[13px] font-medium cursor-pointer"
            style={{
              backgroundColor: 'var(--ui-primary)',
              color: 'var(--ui-fg-on-primary)',
            }}
          >
            <Plus className="w-4 h-4" />
            新建商品
          </button>
        </div>
      </div>

      {products.length === 0 ? (
        <section
          className="rounded-[18px]"
          style={{
            backgroundColor: 'var(--ui-surface)',
            border: '1px solid var(--ui-border)',
          }}
        >
          <EmptyState
            title={loading ? '正在加载商品…' : '暂无商品'}
            description={loading ? undefined : '创建商品并配置多规格 SKU，即可导入卡密对外售卖。'}
            action={
              !loading && (
                <button
                  type="button"
                  onClick={openCreateProduct}
                  className="inline-flex items-center gap-1.5 h-[36px] px-4 rounded-[10px] text-[13px] font-medium cursor-pointer"
                  style={{
                    backgroundColor: 'var(--ui-primary)',
                    color: 'var(--ui-fg-on-primary)',
                  }}
                >
                  <Plus className="w-4 h-4" />
                  新建商品
                </button>
              )
            }
          />
        </section>
      ) : (
        <div className="space-y-4">
          {products.map((prod) => {
            const totalStock = (prod.skus || []).reduce((acc, s) => acc + (s.stock || 0), 0);
            const toneObj = TONE_OPTIONS.find((t) => t.value === prod.cover_tone) || TONE_OPTIONS[0];
            return (
              <section
                key={prod.id}
                className="rounded-[18px] overflow-hidden"
                style={{
                  backgroundColor: 'var(--ui-surface)',
                  border: '1px solid var(--ui-border)',
                }}
              >
                {/* Product Header Row */}
                <div
                  className="px-5 py-4 flex flex-wrap items-center justify-between gap-3"
                  style={{ borderBottom: '1px solid var(--ui-border)' }}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className="w-9 h-9 rounded-[10px] shrink-0 flex items-center justify-center text-[13px] font-semibold"
                      style={{
                        backgroundColor: toneObj.varName,
                        color: 'var(--ui-fg)',
                      }}
                    >
                      {prod.name.slice(0, 1)}
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-[15px]" style={{ color: 'var(--ui-fg)' }}>
                          {prod.name}
                        </span>
                        {prod.badge && <StatusBadge tone="accent" label={prod.badge} />}
                        <StatusBadge
                          tone={prod.is_active ? 'success' : 'neutral'}
                          label={prod.is_active ? '上架中' : '已下架'}
                          dot
                        />
                      </div>
                      <div className="text-[12.5px] mt-0.5 flex flex-wrap items-center gap-2" style={{ color: 'var(--ui-fg-muted)' }}>
                        <span>{prod.category_name || categoryNameMap.get(prod.category_id) || '未分类'}</span>
                        <span>·</span>
                        <span className="ui-mono">{prod.slug}</span>
                        <span>·</span>
                        <span className="ui-tabular">总库存 {totalStock} 件</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => openCreateSku(prod)}
                      className="inline-flex items-center gap-1.5 h-[32px] px-3 rounded-[10px] text-[12.5px] font-medium cursor-pointer"
                      style={{
                        border: '1px solid var(--ui-border-strong)',
                        backgroundColor: 'var(--ui-surface)',
                        color: 'var(--ui-fg)',
                      }}
                    >
                      <Layers className="w-3.5 h-3.5" />
                      添加规格
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditProduct(prod)}
                      className="inline-flex items-center gap-1.5 h-[32px] px-3 rounded-[10px] text-[12.5px] font-medium cursor-pointer"
                      style={{
                        border: '1px solid var(--ui-border-strong)',
                        backgroundColor: 'var(--ui-surface)',
                        color: 'var(--ui-fg)',
                      }}
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      编辑商品
                    </button>
                  </div>
                </div>

                {/* SKUs Table */}
                {!prod.skus || prod.skus.length === 0 ? (
                  <div className="px-5 py-6 text-[13px] flex items-center justify-between" style={{ color: 'var(--ui-fg-muted)' }}>
                    <span>该商品暂无规格 SKU，请先添加规格后再导入卡密。</span>
                    <button
                      type="button"
                      onClick={() => openCreateSku(prod)}
                      className="text-[12.5px] font-medium cursor-pointer"
                      style={{ color: 'var(--ui-accent-fg)' }}
                    >
                      + 立即添加
                    </button>
                  </div>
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
                          <th className="py-2.5 px-5 font-medium">规格名称</th>
                          <th className="py-2.5 px-4 font-medium text-right">售价</th>
                          <th className="py-2.5 px-4 font-medium text-right">划线原价</th>
                          <th className="py-2.5 px-4 font-medium text-right">单笔限购</th>
                          <th className="py-2.5 px-4 font-medium text-right">实时库存</th>
                          <th className="py-2.5 px-4 font-medium">状态</th>
                          <th className="py-2.5 px-5 font-medium text-right">操作</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y" style={{ borderColor: 'var(--ui-border)' }}>
                        {prod.skus.map((sku) => {
                          const low = sku.low_stock_threshold ?? 5;
                          const isLow = sku.stock <= low;
                          return (
                            <tr key={sku.id} className="text-[13px]" style={{ borderColor: 'var(--ui-border)' }}>
                              <td className="py-3 px-5 font-medium" style={{ color: 'var(--ui-fg)' }}>
                                {sku.name}
                              </td>
                              <td className="py-3 px-4 text-right ui-tabular font-medium">
                                {formatYuan(sku.price_fen)}
                              </td>
                              <td className="py-3 px-4 text-right ui-tabular" style={{ color: 'var(--ui-fg-muted)' }}>
                                {sku.original_price_fen > 0 ? formatYuan(sku.original_price_fen) : '—'}
                              </td>
                              <td className="py-3 px-4 text-right ui-tabular" style={{ color: 'var(--ui-fg-secondary)' }}>
                                {sku.max_per_order} 件
                              </td>
                              <td className="py-3 px-4 text-right ui-tabular">
                                <span
                                  className="font-medium"
                                  style={{
                                    color:
                                      sku.stock === 0
                                        ? 'var(--ui-danger)'
                                        : isLow
                                          ? 'var(--ui-warning)'
                                          : 'var(--ui-fg)',
                                  }}
                                >
                                  {sku.stock}
                                </span>
                                <span className="text-[11.5px] ml-1" style={{ color: 'var(--ui-fg-faint)' }}>
                                  (阈值 {low})
                                </span>
                              </td>
                              <td className="py-3 px-4">
                                <StatusBadge
                                  tone={sku.is_active ? 'success' : 'neutral'}
                                  label={sku.is_active ? '启用' : '停用'}
                                  dot
                                />
                              </td>
                              <td className="py-3 px-5 text-right whitespace-nowrap space-x-2">
                                <Link
                                  to={`/admin/cards?sku_id=${sku.id}`}
                                  className="inline-flex items-center h-[28px] px-2.5 rounded-full text-[12px] font-medium"
                                  style={{
                                    border: '1px solid var(--ui-border-strong)',
                                    color: 'var(--ui-fg-secondary)',
                                  }}
                                >
                                  卡密
                                </Link>
                                <button
                                  type="button"
                                  onClick={() => openEditSku(prod, sku)}
                                  className="inline-flex items-center h-[28px] px-2.5 rounded-full text-[12px] font-medium cursor-pointer"
                                  style={{
                                    border: '1px solid var(--ui-border-strong)',
                                    color: 'var(--ui-fg)',
                                  }}
                                >
                                  编辑
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      {/* Product Create / Edit Drawer */}
      <Drawer
        open={prodDrawerOpen}
        onClose={() => setProdDrawerOpen(false)}
        title={editingProd ? '编辑商品' : '新建商品'}
        subtitle="商品基础信息与详情说明（支持 Markdown）"
        width={520}
        footer={
          <>
            <div>
              {editingProd && (
                <ConfirmTextButton
                  label="删除商品"
                  confirmLabel="确认删除？"
                  onConfirm={() => handleDeleteProduct(editingProd.id)}
                />
              )}
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setProdDrawerOpen(false)}
                className="h-[38px] px-3.5 rounded-[10px] text-[13.5px] font-medium cursor-pointer"
                style={{ color: 'var(--ui-fg-secondary)' }}
              >
                取消
              </button>
              <SaveButton dirty={prodDirty} saving={savingProd} onClick={handleSaveProduct} />
            </div>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
              所属分类 *
            </label>
            <select
              value={prodForm.category_id}
              onChange={(e) => setProdForm({ ...prodForm, category_id: Number(e.target.value) })}
              className="ui-input w-full h-[38px] px-3 text-[13.5px]"
            >
              <option value={0}>请选择分类</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
                商品名称 *
              </label>
              <input
                type="text"
                value={prodForm.name}
                onChange={(e) => setProdForm({ ...prodForm, name: e.target.value })}
                className="ui-input w-full h-[38px] px-3 text-[13.5px]"
                placeholder="如：云端笔记专业版"
              />
            </div>
            <div>
              <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
                URL 标识 (Slug) *
              </label>
              <input
                type="text"
                value={prodForm.slug}
                onChange={(e) => setProdForm({ ...prodForm, slug: e.target.value })}
                className="ui-input ui-mono w-full h-[38px] px-3 text-[13px]"
                placeholder="如：cloud-notes-pro"
              />
            </div>
          </div>

          <div>
            <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
              一句话摘要
            </label>
            <input
              type="text"
              value={prodForm.summary}
              onChange={(e) => setProdForm({ ...prodForm, summary: e.target.value })}
              className="ui-input w-full h-[38px] px-3 text-[13.5px]"
              placeholder="展示在商品卡片上的简短卖点"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
                角标文字
              </label>
              <input
                type="text"
                value={prodForm.badge}
                onChange={(e) => setProdForm({ ...prodForm, badge: e.target.value })}
                className="ui-input w-full h-[38px] px-3 text-[13.5px]"
                placeholder="如：热销 / 推荐（选填）"
              />
            </div>
            <div>
              <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
                排序权重
              </label>
              <input
                type="number"
                value={prodForm.sort_order}
                onChange={(e) => setProdForm({ ...prodForm, sort_order: Number(e.target.value) })}
                className="ui-input ui-tabular w-full h-[38px] px-3 text-[13.5px]"
              />
            </div>
          </div>

          <div>
            <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
              卡片矿物色调
            </label>
            <div className="grid grid-cols-4 gap-2">
              {TONE_OPTIONS.map((t) => {
                const selected = prodForm.cover_tone === t.value;
                return (
                  <button
                    key={t.value}
                    type="button"
                    onClick={() => setProdForm({ ...prodForm, cover_tone: t.value })}
                    className="h-[38px] rounded-[10px] text-[12.5px] font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-all"
                    style={{
                      backgroundColor: t.varName,
                      color: 'var(--ui-fg)',
                      border: selected
                        ? '2px solid var(--ui-focus-border)'
                        : '1px solid var(--ui-border-strong)',
                    }}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
              商品详情 (Markdown)
            </label>
            <textarea
              rows={6}
              value={prodForm.description_md}
              onChange={(e) => setProdForm({ ...prodForm, description_md: e.target.value })}
              className="ui-input ui-mono w-full px-3 py-2.5 text-[12.5px] leading-relaxed resize-y"
              placeholder={'## 使用说明\n- 支付完成后页面自动展示激活码\n- 支持邮箱+查询密码随时找回'}
            />
          </div>

          <div
            className="flex items-center justify-between py-3 px-3.5 rounded-[12px]"
            style={{ backgroundColor: 'var(--ui-bg-subtle)' }}
          >
            <div>
              <div className="text-[13.5px] font-medium" style={{ color: 'var(--ui-fg)' }}>
                上架对外销售
              </div>
              <div className="text-[12px]" style={{ color: 'var(--ui-fg-muted)' }}>
                关闭后商品将从前台商城隐藏
              </div>
            </div>
            <ToggleSwitch
              checked={prodForm.is_active}
              onChange={(v) => setProdForm({ ...prodForm, is_active: v })}
            />
          </div>
        </div>
      </Drawer>

      {/* SKU Create / Edit Drawer */}
      <Drawer
        open={skuDrawerOpen}
        onClose={() => setSkuDrawerOpen(false)}
        title={editingSku ? '编辑规格 SKU' : '添加规格 SKU'}
        subtitle={skuProduct ? `所属商品：${skuProduct.name}` : undefined}
        footer={
          <>
            <div>
              {editingSku && (
                <ConfirmTextButton
                  label="删除规格"
                  confirmLabel="确认删除？"
                  onConfirm={() => handleDeleteSku(editingSku.id)}
                />
              )}
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setSkuDrawerOpen(false)}
                className="h-[38px] px-3.5 rounded-[10px] text-[13.5px] font-medium cursor-pointer"
                style={{ color: 'var(--ui-fg-secondary)' }}
              >
                取消
              </button>
              <SaveButton dirty={skuDirty} saving={savingSku} onClick={handleSaveSku} />
            </div>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
              规格名称 *
            </label>
            <input
              type="text"
              value={skuForm.name}
              onChange={(e) => setSkuForm({ ...skuForm, name: e.target.value })}
              className="ui-input w-full h-[38px] px-3 text-[13.5px]"
              placeholder="如：月卡 30 天 / 年卡 365 天"
            />
          </div>

          <div className="grid grid-cols-2 gap-3.5">
            <div>
              <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
                售价 (元) *
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                value={skuForm.price_yuan}
                onChange={(e) => setSkuForm({ ...skuForm, price_yuan: e.target.value })}
                className="ui-input ui-tabular w-full h-[38px] px-3 text-[13.5px]"
                placeholder="15.00"
              />
              <p className="text-[11.5px] mt-1 ui-tabular" style={{ color: 'var(--ui-fg-muted)' }}>
                存储为 {yuanInputToFen(skuForm.price_yuan)} 分
              </p>
            </div>
            <div>
              <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
                划线原价 (元)
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={skuForm.original_price_yuan}
                onChange={(e) => setSkuForm({ ...skuForm, original_price_yuan: e.target.value })}
                className="ui-input ui-tabular w-full h-[38px] px-3 text-[13.5px]"
                placeholder="0.00（留 0 不显示）"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3.5">
            <div>
              <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
                单笔限购数量
              </label>
              <input
                type="number"
                min="1"
                value={skuForm.max_per_order}
                onChange={(e) => setSkuForm({ ...skuForm, max_per_order: Number(e.target.value) })}
                className="ui-input ui-tabular w-full h-[38px] px-3 text-[13.5px]"
              />
            </div>
            <div>
              <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
                低库存预警阈值
              </label>
              <input
                type="number"
                min="0"
                value={skuForm.low_stock_threshold}
                onChange={(e) =>
                  setSkuForm({ ...skuForm, low_stock_threshold: Number(e.target.value) })
                }
                className="ui-input ui-tabular w-full h-[38px] px-3 text-[13.5px]"
              />
            </div>
          </div>

          <div>
            <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
              排序权重
            </label>
            <input
              type="number"
              value={skuForm.sort_order}
              onChange={(e) => setSkuForm({ ...skuForm, sort_order: Number(e.target.value) })}
              className="ui-input ui-tabular w-full h-[38px] px-3 text-[13.5px]"
            />
          </div>

          <div
            className="flex items-center justify-between py-3 px-3.5 rounded-[12px]"
            style={{ backgroundColor: 'var(--ui-bg-subtle)' }}
          >
            <div>
              <div className="text-[13.5px] font-medium" style={{ color: 'var(--ui-fg)' }}>
                启用此规格
              </div>
              <div className="text-[12px]" style={{ color: 'var(--ui-fg-muted)' }}>
                停用后买家无法选择此规格下单
              </div>
            </div>
            <ToggleSwitch
              checked={skuForm.is_active}
              onChange={(v) => setSkuForm({ ...skuForm, is_active: v })}
            />
          </div>
        </div>
      </Drawer>
    </div>
  );
};
