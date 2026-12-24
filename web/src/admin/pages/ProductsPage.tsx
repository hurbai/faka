import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Layers, Search, RotateCcw, ChevronLeft, ChevronRight } from 'lucide-react';
import { apiRequest, formatYuan } from '../../lib/api';
import type { Category, Product, SKU } from '../../types/api';
import { useToast } from '../../components/ui/Toast';
import {
  ConfirmTextButton,
  CopyMonoText,
  EmptyState,
  Modal,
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

function getProductStockState(prod: Product): {
  totalStock: number;
  hasLow: boolean;
  state: 'in_stock' | 'low_stock' | 'sold_out';
} {
  const skus = prod.skus || [];
  const totalStock = skus.reduce((sum, s) => sum + (s.stock || 0), 0);
  if (totalStock <= 0) {
    return { totalStock: 0, hasLow: true, state: 'sold_out' };
  }
  const hasLow = skus.some((s) => s.is_active && (s.stock || 0) <= (s.low_stock_threshold ?? 5));
  return { totalStock, hasLow, state: hasLow ? 'low_stock' : 'in_stock' };
}

function getProductPriceRange(prod: Product): string {
  const skus = prod.skus || [];
  if (skus.length === 0) return '未设规格';
  const prices = skus.map((s) => s.price_fen);
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  if (min === max) return formatYuan(min);
  return `${formatYuan(min)} ~ ${formatYuan(max)}`;
}

export const ProductsPage: React.FC = () => {
  const { showToast } = useToast();
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);

  // Filter & pagination state
  const [searchTerm, setSearchTerm] = useState('');
  const [stockFilter, setStockFilter] = useState<'all' | 'in_stock' | 'low_stock' | 'sold_out'>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Product modal state (holds product details + full SKU management)
  const [modalOpen, setModalOpen] = useState(false);
  const [editingProdId, setEditingProdId] = useState<number | null>(null);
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

  // Inline SKU editor inside the product modal
  const [skuEditorOpen, setSkuEditorOpen] = useState(false);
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
      return prods || [];
    } catch (err) {
      showToast(err instanceof Error ? err.message : '加载商品失败', 'error');
      return [];
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    load();
  }, [load]);

  const categoryNameMap = useMemo(() => {
    const m = new Map<number, string>();
    categories.forEach((c) => m.set(c.id, c.name));
    return m;
  }, [categories]);

  const filteredProducts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return products.filter((p) => {
      if (q && !p.name.toLowerCase().includes(q) && !p.slug.toLowerCase().includes(q)) {
        return false;
      }
      if (categoryFilter !== 'all' && String(p.category_id) !== categoryFilter) {
        return false;
      }
      if (statusFilter === 'active' && !p.is_active) return false;
      if (statusFilter === 'inactive' && p.is_active) return false;
      if (stockFilter !== 'all') {
        const st = getProductStockState(p).state;
        if (st !== stockFilter) return false;
      }
      return true;
    });
  }, [products, searchTerm, categoryFilter, statusFilter, stockFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredProducts.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedProducts = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredProducts.slice(start, start + pageSize);
  }, [filteredProducts, safePage, pageSize]);

  const hasFilters =
    Boolean(searchTerm.trim()) ||
    stockFilter !== 'all' ||
    categoryFilter !== 'all' ||
    statusFilter !== 'all';

  const resetFilters = () => {
    setSearchTerm('');
    setStockFilter('all');
    setCategoryFilter('all');
    setStatusFilter('all');
    setPage(1);
  };

  const editingProd = useMemo(
    () => (editingProdId ? products.find((p) => p.id === editingProdId) || null : null),
    [editingProdId, products]
  );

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
    setEditingProdId(null);
    setProdForm(f);
    setInitialProdForm(f);
    setSkuEditorOpen(false);
    setEditingSku(null);
    setModalOpen(true);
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
    setEditingProdId(p.id);
    setProdForm(f);
    setInitialProdForm(f);
    setSkuEditorOpen(false);
    setEditingSku(null);
    setModalOpen(true);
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
        setInitialProdForm(payload);
        setProdForm(payload);
        showToast('商品信息已保存', 'success');
        await load();
      } else {
        const created = await apiRequest<Product>('/api/v1/admin/products', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        showToast('商品已创建，可继续添加规格 SKU', 'success');
        await load();
        if (created?.id) {
          setEditingProdId(created.id);
          setInitialProdForm(payload);
          setProdForm(payload);
        } else {
          setModalOpen(false);
        }
      }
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
      if (editingProdId === id) {
        setModalOpen(false);
        setEditingProdId(null);
      }
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '删除商品失败', 'error');
    }
  };

  // Inline SKU editor handlers
  const openCreateSku = () => {
    const f: SkuForm = {
      name: '',
      price_yuan: '9.90',
      original_price_yuan: '0.00',
      max_per_order: 5,
      low_stock_threshold: 5,
      sort_order: (editingProd?.skus?.length || 0) * 10 + 10,
      is_active: true,
    };
    setEditingSku(null);
    setSkuForm(f);
    setInitialSkuForm(f);
    setSkuEditorOpen(true);
  };

  const openEditSku = (sku: SKU) => {
    const f: SkuForm = {
      name: sku.name,
      price_yuan: fenToYuanInput(sku.price_fen),
      original_price_yuan: fenToYuanInput(sku.original_price_fen),
      max_per_order: sku.max_per_order || 5,
      low_stock_threshold: sku.low_stock_threshold ?? 5,
      sort_order: sku.sort_order ?? 0,
      is_active: sku.is_active,
    };
    setEditingSku(sku);
    setSkuForm(f);
    setInitialSkuForm(f);
    setSkuEditorOpen(true);
  };

  const skuDirty = useMemo(
    () => JSON.stringify(skuForm) !== JSON.stringify(initialSkuForm),
    [skuForm, initialSkuForm]
  );

  const handleSaveSku = async () => {
    if (!editingProd) return;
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
        await apiRequest(`/api/v1/admin/products/${editingProd.id}/skus`, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        showToast('规格已添加', 'success');
      }
      setSkuEditorOpen(false);
      setEditingSku(null);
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
      if (editingSku?.id === skuId) {
        setSkuEditorOpen(false);
        setEditingSku(null);
      }
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '删除规格失败', 'error');
    }
  };

  return (
    <div className="space-y-4">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-1">
        <h1 className="ui-serif text-[24px] sm:text-[26px] font-semibold" style={{ color: 'var(--ui-fg)' }}>
          商品管理
        </h1>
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
          新增商品
        </button>
      </div>

      {/* Filter Toolbar Card */}
      <section
        className="rounded-[14px] p-3.5 flex flex-wrap items-center gap-2.5"
        style={{
          backgroundColor: 'var(--ui-surface)',
          border: '1px solid var(--ui-border)',
          boxShadow: 'var(--ui-shadow-xs)',
        }}
      >
        <div className="relative flex-1 min-w-[200px]">
          <Search
            className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            style={{ color: 'var(--ui-fg-muted)' }}
          />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setPage(1);
            }}
            placeholder="搜索商品名称或 Slug..."
            className="ui-input w-full h-[36px] pl-8 pr-3 text-[13px]"
          />
        </div>

        <select
          value={stockFilter}
          onChange={(e) => {
            setStockFilter(e.target.value as typeof stockFilter);
            setPage(1);
          }}
          aria-label="库存状态筛选"
          className="ui-input h-[36px] px-3 text-[13px] min-w-[136px]"
        >
          <option value="all">全部库存状态</option>
          <option value="in_stock">有库存</option>
          <option value="low_stock">低库存</option>
          <option value="sold_out">已售罄</option>
        </select>

        <select
          value={categoryFilter}
          onChange={(e) => {
            setCategoryFilter(e.target.value);
            setPage(1);
          }}
          aria-label="分类筛选"
          className="ui-input h-[36px] px-3 text-[13px] min-w-[128px]"
        >
          <option value="all">全部分类</option>
          {categories.map((c) => (
            <option key={c.id} value={String(c.id)}>
              {c.name}
            </option>
          ))}
        </select>

        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value as typeof statusFilter);
            setPage(1);
          }}
          aria-label="上架状态筛选"
          className="ui-input h-[36px] px-3 text-[13px] min-w-[116px]"
        >
          <option value="all">全部状态</option>
          <option value="active">上架</option>
          <option value="inactive">下架</option>
        </select>

        <button
          type="button"
          onClick={resetFilters}
          disabled={!hasFilters}
          className="inline-flex items-center gap-1.5 h-[36px] px-3.5 rounded-[10px] text-[13px] font-medium transition-opacity cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          style={{
            border: '1px solid var(--ui-border-strong)',
            backgroundColor: 'var(--ui-surface)',
            color: 'var(--ui-fg)',
          }}
        >
          <RotateCcw className="w-3.5 h-3.5" />
          重置
        </button>
      </section>

      {/* Main Structured Table Card */}
      <section
        className="rounded-[16px] overflow-hidden"
        style={{
          backgroundColor: 'var(--ui-surface)',
          border: '1px solid var(--ui-border)',
          boxShadow: 'var(--ui-shadow-xs)',
        }}
      >
        {pagedProducts.length === 0 ? (
          <EmptyState
            title={
              loading
                ? '正在加载商品…'
                : hasFilters
                  ? '没有匹配筛选条件的商品'
                  : '暂无商品'
            }
            description={
              loading
                ? undefined
                : hasFilters
                  ? '可尝试调整搜索词或点击「重置」查看全部商品。'
                  : '创建商品并在编辑弹窗中配置多规格 SKU，即可导入卡密对外售卖。'
            }
            action={
              !loading &&
              (hasFilters ? (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="h-[36px] px-4 rounded-[10px] text-[13px] font-medium cursor-pointer"
                  style={{
                    border: '1px solid var(--ui-border-strong)',
                    color: 'var(--ui-fg)',
                  }}
                >
                  重置筛选
                </button>
              ) : (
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
                  新增商品
                </button>
              ))
            }
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[860px] text-left border-collapse">
                <thead>
                  <tr
                    className="text-[12px] font-medium tracking-wide"
                    style={{
                      backgroundColor: 'var(--ui-bg-subtle)',
                      color: 'var(--ui-fg-muted)',
                      borderBottom: '1px solid var(--ui-border)',
                    }}
                  >
                    <th className="py-3 px-5 font-medium w-[100px]">ID</th>
                    <th className="py-3 px-4 font-medium">名称</th>
                    <th className="py-3 px-4 font-medium w-[150px]">价格</th>
                    <th className="py-3 px-4 font-medium w-[130px]">分类</th>
                    <th className="py-3 px-4 font-medium w-[86px]">排序</th>
                    <th className="py-3 px-4 font-medium w-[96px]">状态</th>
                    <th className="py-3 px-5 font-medium text-right w-[166px]">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--ui-border)' }}>
                  {pagedProducts.map((prod) => {
                    const toneObj =
                      TONE_OPTIONS.find((t) => t.value === prod.cover_tone) || TONE_OPTIONS[0];
                    const stockInfo = getProductStockState(prod);
                    const skuCount = prod.skus?.length || 0;
                    const catName =
                      prod.category_name || categoryNameMap.get(prod.category_id) || '未分类';
                    const stockTone =
                      stockInfo.state === 'sold_out'
                        ? { bg: 'var(--ui-danger-subtle)', color: 'var(--ui-danger)' }
                        : stockInfo.state === 'low_stock'
                          ? { bg: 'var(--ui-warning-subtle)', color: 'var(--ui-warning)' }
                          : { bg: 'var(--ui-success-subtle)', color: 'var(--ui-success)' };

                    return (
                      <tr
                        key={prod.id}
                        className="text-[13.5px]"
                        style={{ borderColor: 'var(--ui-border)' }}
                      >
                        <td className="py-4 px-5 align-middle" style={{ color: 'var(--ui-fg-muted)' }}>
                          <CopyMonoText value={String(prod.id)} display={`#${prod.id}`} />
                        </td>
                        <td className="py-4 px-4 align-middle">
                          <div className="flex items-center gap-3.5 min-w-0">
                            <span
                              className="w-[44px] h-[44px] rounded-[10px] shrink-0 flex items-center justify-center ui-serif text-[16px] font-semibold select-none"
                              style={{
                                backgroundColor: toneObj.varName,
                                color: 'var(--ui-fg)',
                                border: '1px solid var(--ui-border)',
                              }}
                            >
                              {prod.name.slice(0, 1)}
                            </span>
                            <div className="min-w-0 space-y-1">
                              <div className="flex items-center gap-2 min-w-0">
                                <span
                                  className="font-semibold text-[14px] truncate"
                                  style={{ color: 'var(--ui-fg)' }}
                                >
                                  {prod.name}
                                </span>
                                {prod.badge && <StatusBadge tone="accent" label={prod.badge} />}
                              </div>
                              <div
                                className="ui-mono text-[12px] truncate"
                                style={{ color: 'var(--ui-fg-muted)' }}
                              >
                                {prod.slug}
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                <span
                                  className="inline-flex items-center px-2 py-0.5 rounded-[6px] text-[11px] font-medium"
                                  style={{
                                    backgroundColor: 'var(--ui-bg-subtle)',
                                    color: 'var(--ui-fg-secondary)',
                                  }}
                                >
                                  自动发卡
                                </span>
                                <span
                                  className="inline-flex items-center px-2 py-0.5 rounded-[6px] text-[11px] font-medium ui-tabular"
                                  style={{
                                    backgroundColor: 'var(--ui-bg-subtle)',
                                    color: 'var(--ui-fg-secondary)',
                                  }}
                                >
                                  {skuCount} 个规格
                                </span>
                                <span
                                  className="inline-flex items-center px-2 py-0.5 rounded-[6px] text-[11px] font-medium ui-tabular"
                                  style={{
                                    backgroundColor: stockTone.bg,
                                    color: stockTone.color,
                                  }}
                                >
                                  库存 {stockInfo.totalStock}
                                </span>
                              </div>
                            </div>
                          </div>
                        </td>
                        <td
                          className="py-4 px-4 align-middle ui-tabular font-medium whitespace-nowrap"
                          style={{ color: 'var(--ui-fg)' }}
                        >
                          {getProductPriceRange(prod)}
                        </td>
                        <td className="py-4 px-4 align-middle">
                          <span
                            className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[12px] font-medium whitespace-nowrap"
                            style={{
                              backgroundColor: 'var(--ui-bg-subtle)',
                              border: '1px solid var(--ui-border)',
                              color: 'var(--ui-fg-secondary)',
                            }}
                          >
                            {catName}
                          </span>
                        </td>
                        <td className="py-4 px-4 align-middle">
                          <span
                            className="inline-flex items-center justify-center min-w-[28px] h-[24px] px-2 rounded-full text-[12px] ui-mono ui-tabular"
                            style={{
                              backgroundColor: 'var(--ui-bg-subtle)',
                              color: 'var(--ui-fg-secondary)',
                            }}
                          >
                            {prod.sort_order}
                          </span>
                        </td>
                        <td className="py-4 px-4 align-middle">
                          <StatusBadge
                            tone={prod.is_active ? 'success' : 'neutral'}
                            label={prod.is_active ? '上架' : '下架'}
                          />
                        </td>
                        <td className="py-4 px-5 align-middle text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => openEditProduct(prod)}
                              className="inline-flex items-center justify-center h-[32px] px-3 rounded-[10px] text-[12.5px] font-medium cursor-pointer"
                              style={{
                                border: '1px solid var(--ui-border-strong)',
                                backgroundColor: 'var(--ui-surface)',
                                color: 'var(--ui-fg)',
                              }}
                            >
                              编辑
                            </button>
                            <ConfirmTextButton
                              label="删除"
                              confirmLabel="确认删除？"
                              variant="soft"
                              onConfirm={() => handleDeleteProduct(prod.id)}
                            />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Table Footer Bar */}
            <div
              className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-[12.5px]"
              style={{
                borderTop: '1px solid var(--ui-border)',
                color: 'var(--ui-fg-muted)',
              }}
            >
              <span className="ui-tabular">
                共 {filteredProducts.length} 条记录，当前第 {safePage}/{totalPages} 页
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setPage(1);
                  }}
                  aria-label="每页条数"
                  className="ui-input h-[32px] px-2.5 text-[12.5px] ui-tabular"
                >
                  <option value={10}>10 条/页</option>
                  <option value={20}>20 条/页</option>
                  <option value={50}>50 条/页</option>
                </select>
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-1 h-[32px] px-2.5 rounded-[10px] text-[12.5px] font-medium cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  style={{
                    border: '1px solid var(--ui-border-strong)',
                    backgroundColor: 'var(--ui-surface)',
                    color: 'var(--ui-fg)',
                  }}
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  上一页
                </button>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="inline-flex items-center gap-1 h-[32px] px-2.5 rounded-[10px] text-[12.5px] font-medium cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  style={{
                    border: '1px solid var(--ui-border-strong)',
                    backgroundColor: 'var(--ui-surface)',
                    color: 'var(--ui-fg)',
                  }}
                >
                  下一页
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </>
        )}
      </section>

      {/* Centered Product + SKU Management Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingProd ? `编辑商品 · ${editingProd.name}` : '新增商品'}
        subtitle="商品基础信息、详情说明与多规格 SKU 库存配置"
        width={760}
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
                onClick={() => setModalOpen(false)}
                className="h-[38px] px-3.5 rounded-[10px] text-[13.5px] font-medium cursor-pointer"
                style={{ color: 'var(--ui-fg-secondary)' }}
              >
                关闭
              </button>
              <SaveButton
                dirty={prodDirty}
                saving={savingProd}
                onClick={handleSaveProduct}
                label={editingProd ? '保存商品信息' : '创建商品'}
              />
            </div>
          </>
        }
      >
        <div className="space-y-6">
          {/* Section 1: Product Basic & Detail Fields */}
          <div className="space-y-4">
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

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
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
              <div>
                <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
                  角标文字
                </label>
                <input
                  type="text"
                  value={prodForm.badge}
                  onChange={(e) => setProdForm({ ...prodForm, badge: e.target.value })}
                  className="ui-input w-full h-[38px] px-3 text-[13.5px]"
                  placeholder="如：热销（选填）"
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

            <div>
              <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
                卡片矿物色调
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {TONE_OPTIONS.map((t) => {
                  const selected = prodForm.cover_tone === t.value;
                  return (
                    <button
                      key={t.value}
                      type="button"
                      onClick={() => setProdForm({ ...prodForm, cover_tone: t.value })}
                      className="h-[36px] rounded-[10px] text-[12.5px] font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-all"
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
                rows={4}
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

          {/* Section 2: Full SKU Management inside the same centered modal */}
          <div className="pt-5" style={{ borderTop: '1px solid var(--ui-border)' }}>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4" style={{ color: 'var(--ui-accent)' }} />
                <h3 className="ui-serif text-[16px] font-semibold" style={{ color: 'var(--ui-fg)' }}>
                  商品规格 (SKU) 管理
                </h3>
                {editingProd && (
                  <span
                    className="px-2 py-0.5 rounded-full text-[11.5px] ui-tabular"
                    style={{
                      backgroundColor: 'var(--ui-bg-subtle)',
                      color: 'var(--ui-fg-muted)',
                    }}
                  >
                    {editingProd.skus?.length || 0} 个规格
                  </span>
                )}
              </div>
              {editingProd && !skuEditorOpen && (
                <button
                  type="button"
                  onClick={openCreateSku}
                  className="inline-flex items-center gap-1 h-[32px] px-3 rounded-[10px] text-[12.5px] font-medium cursor-pointer"
                  style={{
                    border: '1px solid var(--ui-border-strong)',
                    backgroundColor: 'var(--ui-surface)',
                    color: 'var(--ui-fg)',
                  }}
                >
                  <Plus className="w-3.5 h-3.5" />
                  添加规格
                </button>
              )}
            </div>

            {!editingProd ? (
              <div
                className="rounded-[12px] px-4 py-4 text-[13px]"
                style={{
                  backgroundColor: 'var(--ui-bg-subtle)',
                  color: 'var(--ui-fg-muted)',
                }}
              >
                请先点击下方「创建商品」保存基础信息，保存后即可在此处添加并管理该商品的多个规格 SKU。
              </div>
            ) : (
              <div className="space-y-3.5">
                {/* Inline SKU Create/Edit Form */}
                {skuEditorOpen && (
                  <div
                    className="rounded-[14px] p-4 space-y-3.5"
                    style={{
                      backgroundColor: 'var(--ui-bg-subtle)',
                      border: '1px solid var(--ui-border-strong)',
                    }}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[13.5px] font-semibold" style={{ color: 'var(--ui-fg)' }}>
                        {editingSku ? `编辑规格 · ${editingSku.name}` : '添加新规格'}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setSkuEditorOpen(false);
                          setEditingSku(null);
                        }}
                        className="text-[12.5px] cursor-pointer"
                        style={{ color: 'var(--ui-fg-muted)' }}
                      >
                        取消
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="sm:col-span-1">
                        <label className="block text-[12px] font-medium mb-1" style={{ color: 'var(--ui-fg-secondary)' }}>
                          规格名称 *
                        </label>
                        <input
                          type="text"
                          value={skuForm.name}
                          onChange={(e) => setSkuForm({ ...skuForm, name: e.target.value })}
                          className="ui-input w-full h-[36px] px-3 text-[13px]"
                          placeholder="如：月卡 30 天"
                        />
                      </div>
                      <div>
                        <label className="block text-[12px] font-medium mb-1" style={{ color: 'var(--ui-fg-secondary)' }}>
                          售价 (元) *
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0.01"
                          value={skuForm.price_yuan}
                          onChange={(e) => setSkuForm({ ...skuForm, price_yuan: e.target.value })}
                          className="ui-input ui-tabular w-full h-[36px] px-3 text-[13px]"
                          placeholder="15.00"
                        />
                      </div>
                      <div>
                        <label className="block text-[12px] font-medium mb-1" style={{ color: 'var(--ui-fg-secondary)' }}>
                          划线原价 (元)
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={skuForm.original_price_yuan}
                          onChange={(e) =>
                            setSkuForm({ ...skuForm, original_price_yuan: e.target.value })
                          }
                          className="ui-input ui-tabular w-full h-[36px] px-3 text-[13px]"
                          placeholder="0.00"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-3">
                      <div>
                        <label className="block text-[12px] font-medium mb-1" style={{ color: 'var(--ui-fg-secondary)' }}>
                          单笔限购
                        </label>
                        <input
                          type="number"
                          min="1"
                          value={skuForm.max_per_order}
                          onChange={(e) =>
                            setSkuForm({ ...skuForm, max_per_order: Number(e.target.value) })
                          }
                          className="ui-input ui-tabular w-full h-[36px] px-3 text-[13px]"
                        />
                      </div>
                      <div>
                        <label className="block text-[12px] font-medium mb-1" style={{ color: 'var(--ui-fg-secondary)' }}>
                          低库存阈值
                        </label>
                        <input
                          type="number"
                          min="0"
                          value={skuForm.low_stock_threshold}
                          onChange={(e) =>
                            setSkuForm({
                              ...skuForm,
                              low_stock_threshold: Number(e.target.value),
                            })
                          }
                          className="ui-input ui-tabular w-full h-[36px] px-3 text-[13px]"
                        />
                      </div>
                      <div>
                        <label className="block text-[12px] font-medium mb-1" style={{ color: 'var(--ui-fg-secondary)' }}>
                          排序
                        </label>
                        <input
                          type="number"
                          value={skuForm.sort_order}
                          onChange={(e) =>
                            setSkuForm({ ...skuForm, sort_order: Number(e.target.value) })
                          }
                          className="ui-input ui-tabular w-full h-[36px] px-3 text-[13px]"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <div className="flex items-center gap-2.5">
                        <ToggleSwitch
                          checked={skuForm.is_active}
                          onChange={(v) => setSkuForm({ ...skuForm, is_active: v })}
                          label="启用规格"
                        />
                        <span className="text-[12.5px]" style={{ color: 'var(--ui-fg-secondary)' }}>
                          启用此规格（存储为 {yuanInputToFen(skuForm.price_yuan)} 分）
                        </span>
                      </div>
                      <SaveButton
                        dirty={skuDirty}
                        saving={savingSku}
                        onClick={handleSaveSku}
                        label={editingSku ? '保存规格' : '确认添加'}
                      />
                    </div>
                  </div>
                )}

                {/* SKU Table */}
                {!editingProd.skus || editingProd.skus.length === 0 ? (
                  <div
                    className="rounded-[12px] px-4 py-5 text-center text-[13px]"
                    style={{
                      backgroundColor: 'var(--ui-bg-subtle)',
                      color: 'var(--ui-fg-muted)',
                    }}
                  >
                    暂无规格 SKU，请点击右上角「添加规格」创建。
                  </div>
                ) : (
                  <div
                    className="rounded-[14px] overflow-hidden"
                    style={{ border: '1px solid var(--ui-border)' }}
                  >
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[540px] text-left border-collapse">
                        <thead>
                          <tr
                            className="text-[12px] font-medium"
                            style={{
                              backgroundColor: 'var(--ui-bg-subtle)',
                              color: 'var(--ui-fg-muted)',
                              borderBottom: '1px solid var(--ui-border)',
                            }}
                          >
                            <th className="py-2.5 px-3.5 font-medium">规格名称</th>
                            <th className="py-2.5 px-3 font-medium text-right">售价</th>
                            <th className="py-2.5 px-3 font-medium text-right">库存</th>
                            <th className="py-2.5 px-3 font-medium">状态</th>
                            <th className="py-2.5 px-3.5 font-medium text-right">操作</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y" style={{ borderColor: 'var(--ui-border)' }}>
                          {editingProd.skus.map((sku) => {
                            const low = sku.low_stock_threshold ?? 5;
                            const isLow = sku.stock <= low;
                            return (
                              <tr key={sku.id} className="text-[13px]" style={{ borderColor: 'var(--ui-border)' }}>
                                <td className="py-2.5 px-3.5 font-medium" style={{ color: 'var(--ui-fg)' }}>
                                  <div>{sku.name}</div>
                                  <div className="text-[11.5px] ui-tabular" style={{ color: 'var(--ui-fg-muted)' }}>
                                    限购 {sku.max_per_order} 件
                                  </div>
                                </td>
                                <td className="py-2.5 px-3 text-right ui-tabular">
                                  <div className="font-medium">{formatYuan(sku.price_fen)}</div>
                                  {sku.original_price_fen > 0 && (
                                    <div
                                      className="text-[11.5px] line-through"
                                      style={{ color: 'var(--ui-fg-faint)' }}
                                    >
                                      {formatYuan(sku.original_price_fen)}
                                    </div>
                                  )}
                                </td>
                                <td className="py-2.5 px-3 text-right ui-tabular font-medium">
                                  <span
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
                                </td>
                                <td className="py-2.5 px-3">
                                  <StatusBadge
                                    tone={sku.is_active ? 'success' : 'neutral'}
                                    label={sku.is_active ? '启用' : '停用'}
                                    dot
                                  />
                                </td>
                                <td className="py-2.5 px-3.5 text-right whitespace-nowrap">
                                  <div className="inline-flex items-center gap-1.5">
                                    <Link
                                      to={`/admin/cards?sku_id=${sku.id}`}
                                      onClick={() => setModalOpen(false)}
                                      className="inline-flex items-center h-[28px] px-2.5 rounded-[8px] text-[12px] font-medium"
                                      style={{
                                        border: '1px solid var(--ui-border-strong)',
                                        color: 'var(--ui-fg-secondary)',
                                      }}
                                    >
                                      卡密
                                    </Link>
                                    <button
                                      type="button"
                                      onClick={() => openEditSku(sku)}
                                      className="inline-flex items-center h-[28px] px-2.5 rounded-[8px] text-[12px] font-medium cursor-pointer"
                                      style={{
                                        border: '1px solid var(--ui-border-strong)',
                                        color: 'var(--ui-fg)',
                                      }}
                                    >
                                      编辑
                                    </button>
                                    <ConfirmTextButton
                                      label="删除"
                                      confirmLabel="确认？"
                                      onConfirm={() => handleDeleteSku(sku.id)}
                                    />
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </Modal>
    </div>
  );
};
