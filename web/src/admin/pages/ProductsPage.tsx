import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Layers, Pencil, Trash2, Upload, ImagePlus, Images, Check, Loader2, X } from 'lucide-react';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { apiRequest, formatYuan } from '../../lib/api';
import type { Category, DeliveryType, Product, SKU, StockDisplayMode } from '../../types/api';
import { useToast } from '../../components/ui/Toast';
import {
  ConfirmModal,
  ConfirmTextButton,
  CopyMonoText,
  EmptyState,
  Modal,
  Pagination,
  SaveButton,
  SegmentedTabs,
  Select,
  StatusBadge,
  TableCard,
  TableLoading,
  TagChip,
  ToggleSwitch,
} from '../components/AdminUI';

interface ProductForm {
  category_id: number;
  name: string;
  slug: string;
  summary: string;
  description_md: string;
  delivery_note: string;
  delivery_type: DeliveryType;
  manual_note_prompt: string;
  manual_paid_note: string;
  stock_display_mode: StockDisplayMode;
  seo_keywords: string;
  seo_description: string;
  cover_tone: string;
  cover_image: string;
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

interface GalleryImageItem {
  filename: string;
  url: string;
  size_bytes: number;
  created_at: string;
  used_by: string[];
}

function formatImageSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const TONE_OPTIONS: Array<{ value: 'oat' | 'clay' | 'sage' | 'heather'; label: string; varName: string }> = [
  { value: 'oat', label: '燕麦', varName: 'var(--ui-tone-oat)' },
  { value: 'clay', label: '浅陶', varName: 'var(--ui-tone-clay)' },
  { value: 'sage', label: '鼠尾草', varName: 'var(--ui-tone-sage)' },
  { value: 'heather', label: '灰薰衣草', varName: 'var(--ui-tone-heather)' },
];

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function resolveCoverBg(tone?: string): string {
  switch (tone) {
    case 'oat':
      return 'var(--ui-tone-oat)';
    case 'clay':
      return 'var(--ui-tone-clay)';
    case 'sage':
      return 'var(--ui-tone-sage)';
    case 'heather':
      return 'var(--ui-tone-heather)';
    default:
      if (tone && HEX_COLOR_RE.test(tone)) return tone;
      return 'var(--ui-tone-oat)';
  }
}

function isPresetTone(tone?: string): boolean {
  return tone === 'oat' || tone === 'clay' || tone === 'sage' || tone === 'heather';
}

const BADGE_PRESETS = ['热销', '新品', '推荐', '限时', '特惠'] as const;

const BADGE_SELECT_OPTIONS = [
  { value: '', label: '无角标' },
  ...BADGE_PRESETS.map((b) => ({ value: b, label: b })),
  { value: '__custom__', label: '自定义' },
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

  // Pagination & inline sort state
  const [page, setPage] = useState(1);
  const pageSize = 10;
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);
  const [sortDrafts, setSortDrafts] = useState<Record<number, string>>({});
  const [savingSortId, setSavingSortId] = useState<number | null>(null);

  // Product modal state (holds product details + full SKU management)
  const [modalOpen, setModalOpen] = useState(false);
  const [editingProdId, setEditingProdId] = useState<number | null>(null);
  const [prodForm, setProdForm] = useState<ProductForm>({
    category_id: 0,
    name: '',
    slug: '',
    summary: '',
    description_md: '',
    delivery_note: '',
    delivery_type: 'auto',
    manual_note_prompt: '',
    manual_paid_note: '',
    stock_display_mode: 'exact',
    seo_keywords: '',
    seo_description: '',
    cover_tone: 'oat',
    cover_image: '',
    badge: '',
    sort_order: 10,
    is_active: true,
  });
  const [initialProdForm, setInitialProdForm] = useState<ProductForm>(prodForm);
  const [savingProd, setSavingProd] = useState(false);
  const [togglingId, setTogglingId] = useState<number | null>(null);
  const [badgeCustomMode, setBadgeCustomMode] = useState(false);
  const [customHexDraft, setCustomHexDraft] = useState('#E8F4FD');
  const [defaultPriceYuan, setDefaultPriceYuan] = useState('');
  const [defaultOrigPriceYuan, setDefaultOrigPriceYuan] = useState('');
  const [uploadingImage, setUploadingImage] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [galleryTarget, setGalleryTarget] = useState<'cover' | 'markdown' | null>(null);
  const [galleryLoading, setGalleryLoading] = useState(false);
  const [galleryImages, setGalleryImages] = useState<GalleryImageItem[]>([]);

  // Markdown editor state (image insert, paste/drop, preview)
  const [mdMode, setMdMode] = useState<'edit' | 'preview'>('edit');
  const [uploadingMdImage, setUploadingMdImage] = useState(false);
  const [mdDragging, setMdDragging] = useState(false);
  const mdTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const mdFileInputRef = useRef<HTMLInputElement | null>(null);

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

  const totalPages = Math.max(1, Math.ceil(products.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedProducts = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return products.slice(start, start + pageSize);
  }, [products, safePage, pageSize]);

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
      delivery_note: '',
      delivery_type: 'auto',
      manual_note_prompt: '',
      manual_paid_note: '',
      stock_display_mode: 'exact',
      seo_keywords: '',
      seo_description: '',
      cover_tone: 'oat',
      cover_image: '',
      badge: '',
      sort_order: 10,
      is_active: true,
    };
    setEditingProdId(null);
    setProdForm(f);
    setInitialProdForm(f);
    setBadgeCustomMode(false);
    setCustomHexDraft('#E8F4FD');
    setDefaultPriceYuan('');
    setDefaultOrigPriceYuan('');
    setSkuEditorOpen(false);
    setEditingSku(null);
    setMdMode('edit');
    setModalOpen(true);
  };

  const openEditProduct = (p: Product) => {
    const existingBadge = (p.badge || '').trim();
    const isCustom =
      Boolean(existingBadge) &&
      !(BADGE_PRESETS as readonly string[]).includes(existingBadge);
    const existingTone = (p.cover_tone || 'oat').trim() || 'oat';
    const f: ProductForm = {
      category_id: p.category_id,
      name: p.name,
      slug: p.slug,
      summary: p.summary || '',
      description_md: p.description_md || '',
      delivery_note: p.delivery_note || '',
      delivery_type: p.delivery_type === 'manual' ? 'manual' : 'auto',
      manual_note_prompt: p.manual_note_prompt || '',
      manual_paid_note: p.manual_paid_note || '',
      stock_display_mode:
        p.stock_display_mode === 'status' || p.stock_display_mode === 'hidden'
          ? p.stock_display_mode
          : 'exact',
      seo_keywords: p.seo_keywords || '',
      seo_description: p.seo_description || '',
      cover_tone: existingTone,
      cover_image: p.cover_image || '',
      badge: existingBadge,
      sort_order: p.sort_order ?? 0,
      is_active: p.is_active,
    };
    setEditingProdId(p.id);
    setProdForm(f);
    setInitialProdForm(f);
    setBadgeCustomMode(isCustom);
    setCustomHexDraft(HEX_COLOR_RE.test(existingTone) ? existingTone.toUpperCase() : '#E8F4FD');
    setSkuEditorOpen(false);
    setEditingSku(null);
    setMdMode('edit');
    setModalOpen(true);
  };

  const handleUploadImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      showToast('图片大小不能超过 5MB', 'error');
      return;
    }
    const formData = new FormData();
    formData.append('file', file);
    setUploadingImage(true);
    try {
      const res = await apiRequest<{ url: string }>('/api/v1/admin/uploads/image', {
        method: 'POST',
        body: formData,
      });
      if (res?.url) {
        setProdForm((prev) => ({ ...prev, cover_image: res.url }));
        showToast('图片上传成功', 'success');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '图片上传失败', 'error');
    } finally {
      setUploadingImage(false);
    }
  };

  const openImageGallery = async (target: 'cover' | 'markdown') => {
    setGalleryTarget(target);
    setGalleryLoading(true);
    try {
      const list = await apiRequest<GalleryImageItem[]>('/api/v1/admin/uploads');
      setGalleryImages(list || []);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '加载图片库失败', 'error');
    } finally {
      setGalleryLoading(false);
    }
  };

  const handleSelectGalleryImage = (img: GalleryImageItem) => {
    if (galleryTarget === 'markdown') {
      const textarea = mdTextareaRef.current;
      const cur = prodForm.description_md || '';
      const start = textarea ? textarea.selectionStart : cur.length;
      const end = textarea ? textarea.selectionEnd : cur.length;
      const safeStart = Math.min(start, cur.length);
      const safeEnd = Math.min(end, cur.length);
      const insertion = `\n![图片说明](${img.url})\n`;
      setMdMode('edit');
      setProdForm((prev) => ({
        ...prev,
        description_md:
          (prev.description_md || '').slice(0, safeStart) +
          insertion +
          (prev.description_md || '').slice(safeEnd),
      }));
      setGalleryTarget(null);
      showToast('图片已插入商品详情', 'success');
      return;
    }

    setProdForm((prev) => ({ ...prev, cover_image: img.url }));
    setGalleryTarget(null);
    showToast('已选择封面图', 'success');
  };

  const uploadAndInsertMdImages = async (rawFiles: File[]) => {
    const imageFiles = rawFiles.filter((f) => f.type.startsWith('image/'));
    if (imageFiles.length === 0) return;

    const oversized = imageFiles.find((f) => f.size > 5 * 1024 * 1024);
    if (oversized) {
      showToast(`图片「${oversized.name}」超过 5MB 限制`, 'error');
      return;
    }

    const textarea = mdTextareaRef.current;
    const start = textarea ? textarea.selectionStart : prodForm.description_md.length;
    const end = textarea ? textarea.selectionEnd : prodForm.description_md.length;

    setUploadingMdImage(true);
    try {
      const snippets: string[] = [];
      for (const file of imageFiles) {
        const formData = new FormData();
        formData.append('file', file);
        const res = await apiRequest<{ url: string }>('/api/v1/admin/uploads/image', {
          method: 'POST',
          body: formData,
        });
        if (res?.url) {
          snippets.push(`![图片说明](${res.url})`);
        }
      }
      if (snippets.length > 0) {
        const insertion = `\n${snippets.join('\n')}\n`;
        setProdForm((prev) => {
          const cur = prev.description_md || '';
          const safeStart = Math.min(start, cur.length);
          const safeEnd = Math.min(end, cur.length);
          return {
            ...prev,
            description_md: cur.slice(0, safeStart) + insertion + cur.slice(safeEnd),
          };
        });
        showToast(
          snippets.length > 1 ? `已插入 ${snippets.length} 张图片` : '图片已插入详情',
          'success'
        );
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '上传图片失败', 'error');
    } finally {
      setUploadingMdImage(false);
    }
  };

  const handleMdFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (files.length > 0) {
      setMdMode('edit');
      await uploadAndInsertMdImages(files);
    }
  };

  const handleMdPaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = Array.from(e.clipboardData?.items || []);
    const files: File[] = [];
    for (const item of items) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) files.push(file);
      }
    }
    if (files.length > 0) {
      e.preventDefault();
      await uploadAndInsertMdImages(files);
    }
  };

  const handleMdDrop = async (e: React.DragEvent<HTMLTextAreaElement>) => {
    setMdDragging(false);
    const files = Array.from(e.dataTransfer?.files || []).filter((f) =>
      f.type.startsWith('image/')
    );
    if (files.length > 0) {
      e.preventDefault();
      await uploadAndInsertMdImages(files);
    }
  };

  const mdPreviewHtml = useMemo(() => {
    if (mdMode !== 'preview') return '';
    const raw = prodForm.description_md || '';
    if (!raw.trim()) return '';
    const parsed = marked.parse(raw, { async: false });
    return DOMPurify.sanitize(typeof parsed === 'string' ? parsed : '', {
      FORBID_TAGS: ['style', 'script', 'iframe', 'object', 'embed'],
    });
  }, [mdMode, prodForm.description_md]);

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
        delivery_note: prodForm.delivery_note.trim(),
        manual_note_prompt: prodForm.manual_note_prompt.trim(),
        manual_paid_note: prodForm.manual_paid_note.trim(),
        seo_keywords: prodForm.seo_keywords.trim(),
        seo_description: prodForm.seo_description.trim(),
        cover_image: prodForm.cover_image.trim(),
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
        const defPriceFen = yuanInputToFen(defaultPriceYuan);
        if (created?.id && defPriceFen > 0) {
          await apiRequest(`/api/v1/admin/products/${created.id}/skus`, {
            method: 'POST',
            body: JSON.stringify({
              name: '',
              price_fen: defPriceFen,
              original_price_fen: yuanInputToFen(defaultOrigPriceYuan),
              max_per_order: 10,
              low_stock_threshold: 5,
              sort_order: 0,
              is_active: true,
            }),
          });
          showToast('商品及默认规格已创建，可直接导入卡密', 'success');
        } else {
          showToast('商品已创建，可继续添加规格 SKU', 'success');
        }
        setDefaultPriceYuan('');
        setDefaultOrigPriceYuan('');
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

  const handleInlineSortSave = async (prod: Product) => {
    const raw = sortDrafts[prod.id];
    if (raw === undefined) return;
    const parsed = Number.parseInt(raw.trim(), 10);
    if (Number.isNaN(parsed) || parsed === prod.sort_order) {
      setSortDrafts((prev) => {
        const next = { ...prev };
        delete next[prod.id];
        return next;
      });
      return;
    }
    if (savingSortId === prod.id) return;
    setSavingSortId(prod.id);
    try {
      await apiRequest(`/api/v1/admin/products/${prod.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          category_id: prod.category_id,
          name: prod.name,
          slug: prod.slug,
          summary: prod.summary || '',
          description_md: prod.description_md || '',
          delivery_note: prod.delivery_note || '',
          delivery_type: prod.delivery_type === 'manual' ? 'manual' : 'auto',
          manual_note_prompt: prod.manual_note_prompt || '',
          manual_paid_note: prod.manual_paid_note || '',
          stock_display_mode: prod.stock_display_mode || 'exact',
          seo_keywords: prod.seo_keywords || '',
          seo_description: prod.seo_description || '',
          cover_tone: prod.cover_tone || 'oat',
          cover_image: prod.cover_image || '',
          badge: prod.badge || '',
          sort_order: parsed,
          is_active: prod.is_active,
        }),
      });
      setSortDrafts((prev) => {
        const next = { ...prev };
        delete next[prod.id];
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

  const handleQuickToggle = async (prod: Product, nextActive: boolean) => {
    if (togglingId === prod.id) return;
    setTogglingId(prod.id);
    try {
      await apiRequest(`/api/v1/admin/products/${prod.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          category_id: prod.category_id,
          name: prod.name,
          slug: prod.slug,
          summary: prod.summary || '',
          description_md: prod.description_md || '',
          delivery_note: prod.delivery_note || '',
          delivery_type: prod.delivery_type === 'manual' ? 'manual' : 'auto',
          manual_note_prompt: prod.manual_note_prompt || '',
          manual_paid_note: prod.manual_paid_note || '',
          stock_display_mode: prod.stock_display_mode || 'exact',
          seo_keywords: prod.seo_keywords || '',
          seo_description: prod.seo_description || '',
          cover_tone: prod.cover_tone || 'oat',
          cover_image: prod.cover_image || '',
          badge: prod.badge || '',
          sort_order: prod.sort_order,
          is_active: nextActive,
        }),
      });
      showToast(`${nextActive ? '已上架' : '已下架'} ${prod.name}`, 'success');
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '更新商品状态失败', 'error');
    } finally {
      setTogglingId(null);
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
    <div className="space-y-6">
      {/* Top Bar */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1
            className="ui-serif text-[24px] sm:text-[26px] font-medium tracking-tight leading-tight"
            style={{ color: 'var(--ui-fg)' }}
          >
            商品管理
          </h1>
          <p className="text-[13px] mt-1" style={{ color: 'var(--ui-fg-muted)' }}>
            管理在售数字商品、价格区间、上架状态与多规格 SKU 库存配置。
          </p>
        </div>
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

      {/* Main Structured Table Card */}
      <div>
        <TableCard>
          {loading && pagedProducts.length === 0 ? (
            <TableLoading label="正在加载商品…" />
          ) : pagedProducts.length === 0 ? (
            <EmptyState
              illustration="products"
              title="暂无商品"
              description="创建商品并在编辑弹窗中配置多规格 SKU，即可导入卡密对外售卖。"
              action={
                <button
                  type="button"
                  onClick={openCreateProduct}
                  className="inline-flex items-center gap-1.5 h-[40px] px-5 rounded-[10px] text-[13.5px] font-medium cursor-pointer transition-opacity hover:opacity-90"
                  style={{
                    backgroundColor: 'var(--ui-primary)',
                    color: 'var(--ui-fg-on-primary)',
                  }}
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  添加第一个商品
                </button>
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] table-fixed text-left border-collapse">
                <thead>
                  <tr
                    className="h-[38px] text-[11px] font-medium tracking-wider"
                    style={{
                      backgroundColor: 'var(--ui-bg-subtle)',
                      color: 'var(--ui-fg-muted)',
                      borderBottom: '1px solid var(--ui-border)',
                    }}
                  >
                    <th className="px-4 font-medium w-[7%]">ID</th>
                    <th className="px-4 font-medium w-[25%]">名称</th>
                    <th className="px-4 font-medium w-[15%]">价格</th>
                    <th className="px-4 font-medium w-[14%]">库存</th>
                    <th className="px-4 font-medium w-[12%]">分类</th>
                    <th
                      className="px-4 font-medium w-[8%]"
                      title="数字越小越靠前，前台同步按此顺序展示"
                    >
                      排序
                    </th>
                    <th className="px-4 font-medium w-[9%]">状态</th>
                    <th className="px-4 font-medium text-right w-[10%]">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--ui-border)]">
                  {pagedProducts.map((prod) => {
                    const coverBg = resolveCoverBg(prod.cover_tone);
                    const stockInfo = getProductStockState(prod);
                    const skuCount = prod.skus?.length || 0;
                    const catName =
                      prod.category_name || categoryNameMap.get(prod.category_id) || '未分类';

                    return (
                      <tr
                        key={prod.id}
                        className="text-[13.5px] transition-colors hover:bg-[var(--ui-surface-hover)]"
                        style={{ borderColor: 'var(--ui-border)' }}
                      >
                        <td className="py-3 px-4 align-middle" style={{ color: 'var(--ui-fg-muted)' }}>
                          <CopyMonoText value={String(prod.id)} display={`#${prod.id}`} />
                        </td>
                        <td className="py-3 px-4 align-middle">
                          <div className="flex items-center gap-3 min-w-0">
                            <span
                              className="w-[38px] h-[38px] rounded-[8px] shrink-0 flex items-center justify-center overflow-hidden select-none"
                              style={{
                                backgroundColor: coverBg,
                                color: 'var(--ui-fg)',
                                border: '1px solid var(--ui-border)',
                              }}
                            >
                              {prod.cover_image ? (
                                <img
                                  src={prod.cover_image}
                                  alt={prod.name}
                                  className="w-7 h-7 rounded-[6px] object-contain"
                                />
                              ) : (
                                <span className="ui-serif text-[14px] font-semibold">
                                  {prod.name.slice(0, 1)}
                                </span>
                              )}
                            </span>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span
                                  className="font-medium text-[13.5px] leading-snug truncate"
                                  style={{ color: 'var(--ui-fg)' }}
                                >
                                  {prod.name}
                                </span>
                                {prod.badge && <StatusBadge tone="accent" label={prod.badge} />}
                              </div>
                              <div
                                className="ui-mono text-[12px] leading-snug truncate mt-0.5"
                                style={{ color: 'var(--ui-fg-muted)' }}
                              >
                                {prod.slug}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td
                          className="py-3 px-4 align-middle ui-mono ui-tabular font-medium whitespace-nowrap text-[13px]"
                          style={{ color: 'var(--ui-fg)' }}
                        >
                          {getProductPriceRange(prod)}
                        </td>
                        <td className="py-3 px-4 align-middle whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {skuCount === 0 ? (
                              <StatusBadge tone="neutral" label="未设规格" />
                            ) : prod.delivery_type === 'manual' ? (
                              <StatusBadge tone="warning" label="手动发货" />
                            ) : stockInfo.totalStock === 0 ? (
                              <StatusBadge tone="danger" label="缺货 0" />
                            ) : (
                              <StatusBadge
                                tone={stockInfo.state === 'low_stock' ? 'warning' : 'success'}
                                label={`有货 ${stockInfo.totalStock}`}
                              />
                            )}
                            {skuCount > 1 && (
                              <span
                                className="text-[12px] ui-tabular"
                                style={{ color: 'var(--ui-fg-muted)' }}
                              >
                                · {skuCount} 规格
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-4 align-middle">
                          <TagChip label={catName} />
                        </td>
                        <td className="py-3 px-4 align-middle">
                          <input
                            type="number"
                            aria-label={`${prod.name} 排序`}
                            title="数字越小越靠前，回车或失焦自动保存"
                            disabled={savingSortId === prod.id}
                            value={
                              sortDrafts[prod.id] !== undefined
                                ? sortDrafts[prod.id]
                                : String(prod.sort_order)
                            }
                            onChange={(e) =>
                              setSortDrafts((prev) => ({ ...prev, [prod.id]: e.target.value }))
                            }
                            onBlur={() => handleInlineSortSave(prod)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                (e.currentTarget as HTMLInputElement).blur();
                              } else if (e.key === 'Escape') {
                                setSortDrafts((prev) => {
                                  const next = { ...prev };
                                  delete next[prod.id];
                                  return next;
                                });
                                (e.currentTarget as HTMLInputElement).blur();
                              }
                            }}
                            className="w-[64px] h-[30px] px-2 rounded-[8px] ui-input ui-mono ui-tabular text-[13px] text-center disabled:opacity-50"
                          />
                        </td>
                        <td className="py-3 px-4 align-middle whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            <ToggleSwitch
                              checked={prod.is_active}
                              disabled={togglingId === prod.id}
                              onChange={(next) => handleQuickToggle(prod, next)}
                              label={`切换 ${prod.name} 上架状态`}
                            />
                            <span
                              className="text-[12px] font-medium"
                              style={{ color: prod.is_active ? 'var(--ui-fg)' : 'var(--ui-fg-muted)' }}
                            >
                              {prod.is_active ? '上架' : '下架'}
                            </span>
                          </div>
                        </td>
                        <td className="py-3 px-4 align-middle text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditProduct(prod)}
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
                              onClick={() => setDeleteTarget(prod)}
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
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </TableCard>
        {products.length > 0 && (
          <Pagination
            page={safePage}
            pageSize={pageSize}
            total={products.length}
            onPageChange={setPage}
          />
        )}
      </div>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title={deleteTarget ? `删除商品「${deleteTarget.name}」` : '删除商品'}
        description="删除后该商品及其规格配置将从商城移除且无法恢复。若商品存在历史订单或卡密，请确认后再操作。"
        confirmLabel="确认删除"
        onConfirm={async () => {
          if (deleteTarget) await handleDeleteProduct(deleteTarget.id);
        }}
      />

      {/* Centered Product + SKU Management Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingProd ? `编辑商品 · ${editingProd.name}` : '新增商品'}
        subtitle="商品基础信息、详情说明与多规格 SKU 库存配置"
        width={880}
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
              关闭
            </button>
            <SaveButton
              dirty={prodDirty}
              saving={savingProd}
              onClick={handleSaveProduct}
              label={editingProd ? '保存商品信息' : '创建商品'}
            />
          </div>
        }
      >
        <div className="space-y-6">
          {/* Section 1: Product Basic & Detail Fields */}
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
                  商品名称 <span className="text-[var(--ui-danger)]">*</span>
                </label>
                <input
                  type="text"
                  value={prodForm.name}
                  onChange={(e) => setProdForm({ ...prodForm, name: e.target.value })}
                  className="ui-input w-full h-[36px] px-3 text-[13px]"
                  placeholder="如：云端笔记专业版"
                />
              </div>
              <div>
                <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
                  URL 标识 (Slug) <span className="text-[var(--ui-danger)]">*</span>
                </label>
                <input
                  type="text"
                  value={prodForm.slug}
                  onChange={(e) => setProdForm({ ...prodForm, slug: e.target.value })}
                  className="ui-input ui-mono w-full h-[36px] px-3 text-[13px]"
                  placeholder="如：cloud-notes-pro"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div>
                <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
                  所属分类 <span className="text-[var(--ui-danger)]">*</span>
                </label>
                <Select
                  ariaLabel="所属分类"
                  value={String(prodForm.category_id)}
                  onChange={(val) => setProdForm({ ...prodForm, category_id: Number(val) })}
                  options={[
                    { value: '0', label: '请选择分类' },
                    ...categories.map((c) => ({ value: String(c.id), label: c.name })),
                  ]}
                  className="w-full"
                />
              </div>
              <div>
                <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
                  角标文字
                </label>
                <div className="space-y-2">
                  <Select
                    ariaLabel="选择角标文字"
                    value={badgeCustomMode ? '__custom__' : prodForm.badge}
                    onChange={(val) => {
                      if (val === '__custom__') {
                        setBadgeCustomMode(true);
                        if ((BADGE_PRESETS as readonly string[]).includes(prodForm.badge)) {
                          setProdForm({ ...prodForm, badge: '' });
                        }
                      } else {
                        setBadgeCustomMode(false);
                        setProdForm({ ...prodForm, badge: val });
                      }
                    }}
                    options={BADGE_SELECT_OPTIONS}
                    className="w-full"
                  />
                  {badgeCustomMode && (
                    <input
                      type="text"
                      maxLength={12}
                      value={prodForm.badge}
                      onChange={(e) => setProdForm({ ...prodForm, badge: e.target.value })}
                      className="ui-input w-full h-[36px] px-3 text-[13px]"
                      placeholder="输入自定义角标，如 限量、独家…"
                    />
                  )}
                </div>
              </div>
              <div>
                <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
                  排序权重
                  <span className="font-normal text-[11.5px]" style={{ color: 'var(--ui-fg-muted)' }}>
                    （数字越小越靠前）
                  </span>
                </label>
                <input
                  type="number"
                  value={prodForm.sort_order}
                  onChange={(e) => setProdForm({ ...prodForm, sort_order: Number(e.target.value) })}
                  className="ui-input ui-tabular w-full h-[36px] px-3 text-[13px]"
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
                className="ui-input w-full h-[36px] px-3 text-[13px]"
                placeholder="展示在商品卡片上的简短卖点"
              />
            </div>

            <div>
              <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
                SEO 关键词
                <span className="font-normal text-[11.5px]" style={{ color: 'var(--ui-fg-muted)' }}>
                  （选填）
                </span>
              </label>
              <input
                type="text"
                value={prodForm.seo_keywords}
                onChange={(e) => setProdForm({ ...prodForm, seo_keywords: e.target.value })}
                className="ui-input w-full h-[36px] px-3 text-[13px]"
                placeholder="多个关键词请用英文逗号分隔，如：云端笔记,激活码,正版授权"
              />
            </div>

            <div>
              <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
                SEO 描述
                <span className="font-normal text-[11.5px]" style={{ color: 'var(--ui-fg-muted)' }}>
                  （选填）
                </span>
              </label>
              <textarea
                rows={2}
                value={prodForm.seo_description}
                onChange={(e) => setProdForm({ ...prodForm, seo_description: e.target.value })}
                className="ui-input w-full px-3 py-2 text-[13px] leading-relaxed resize-y"
                placeholder="建议 50-160 字，留空时自动沿用商品摘要"
              />
            </div>

            <div>
              <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
                商品封面图
              </label>
              <div className="flex items-center gap-4">
                <div
                  className="w-[72px] h-[72px] rounded-[10px] shrink-0 flex items-center justify-center overflow-hidden"
                  style={{
                    backgroundColor: resolveCoverBg(prodForm.cover_tone),
                    border: prodForm.cover_image
                      ? '1px solid var(--ui-border-strong)'
                      : '1px dashed var(--ui-border-strong)',
                    color: 'var(--ui-fg-muted)',
                  }}
                >
                  {prodForm.cover_image ? (
                    <img
                      src={prodForm.cover_image}
                      alt={prodForm.name || '商品封面'}
                      className="w-12 h-12 rounded-[10px] object-contain"
                    />
                  ) : (
                    <ImagePlus className="w-5 h-5" />
                  )}
                </div>

                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/gif"
                      onChange={handleUploadImage}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={uploadingImage}
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center justify-center gap-1.5 h-[36px] px-3.5 rounded-[10px] text-[13px] font-medium transition-colors cursor-pointer disabled:opacity-50 hover:bg-[var(--ui-surface-hover)]"
                      style={{
                        border: '1px solid var(--ui-border-strong)',
                        backgroundColor: 'var(--ui-surface)',
                        color: 'var(--ui-fg)',
                      }}
                    >
                      {uploadingImage ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Upload className="w-3.5 h-3.5" />
                      )}
                      {uploadingImage
                        ? '上传中…'
                        : prodForm.cover_image
                          ? '更换图片'
                          : '上传图片'}
                    </button>

                    <button
                      type="button"
                      disabled={uploadingImage}
                      onClick={() => void openImageGallery('cover')}
                      className="inline-flex items-center justify-center gap-1.5 h-[36px] px-3.5 rounded-[10px] text-[13px] font-medium transition-colors cursor-pointer disabled:opacity-50 hover:bg-[var(--ui-surface-hover)]"
                      style={{
                        border: '1px solid var(--ui-border-strong)',
                        backgroundColor: 'var(--ui-surface)',
                        color: 'var(--ui-fg)',
                      }}
                    >
                      <Images className="w-3.5 h-3.5" />
                      从图片库选择
                    </button>

                    {prodForm.cover_image && (
                      <button
                        type="button"
                        disabled={uploadingImage}
                        onClick={() => setProdForm((prev) => ({ ...prev, cover_image: '' }))}
                        className="inline-flex items-center justify-center gap-1.5 h-[36px] px-3.5 rounded-[10px] text-[13px] font-medium transition-opacity hover:opacity-90 cursor-pointer disabled:opacity-50"
                        style={{
                          color: 'var(--ui-danger)',
                          backgroundColor: 'var(--ui-danger-subtle)',
                          border: '1px solid var(--ui-danger-border)',
                        }}
                      >
                        <X className="w-3.5 h-3.5" />
                        移除
                      </button>
                    )}
                  </div>
                  <p className="text-[12px] leading-relaxed" style={{ color: 'var(--ui-fg-muted)' }}>
                    支持 JPG、PNG、WebP、GIF，不超过 5MB；未上传时自动显示矿物色插画。
                  </p>
                </div>
              </div>
            </div>

            <div>
              <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
                封面背景色
              </label>
              <div className="flex flex-wrap items-center gap-2">
                {TONE_OPTIONS.map((t) => {
                  const selected = prodForm.cover_tone === t.value;
                  return (
                    <button
                      key={t.value}
                      type="button"
                      onClick={() => setProdForm({ ...prodForm, cover_tone: t.value })}
                      className="h-[36px] px-3.5 rounded-[10px] text-[12.5px] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer transition-all"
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

                <div
                  className="inline-flex items-center gap-1.5 h-[36px] pl-2 pr-2.5 rounded-[10px] transition-all"
                  style={{
                    backgroundColor: 'var(--ui-surface)',
                    border: !isPresetTone(prodForm.cover_tone)
                      ? '2px solid var(--ui-focus-border)'
                      : '1px solid var(--ui-border-strong)',
                  }}
                >
                  <label className="inline-flex items-center gap-1.5 cursor-pointer text-[12.5px] font-medium" style={{ color: 'var(--ui-fg-secondary)' }}>
                    <input
                      type="color"
                      aria-label="选择自定义背景色"
                      value={HEX_COLOR_RE.test(customHexDraft) ? customHexDraft : '#E8F4FD'}
                      onChange={(e) => {
                        const hex = e.target.value.toUpperCase();
                        setCustomHexDraft(hex);
                        setProdForm({ ...prodForm, cover_tone: hex });
                      }}
                      className="w-5 h-5 rounded-[4px] border-0 p-0 bg-transparent cursor-pointer shrink-0"
                    />
                    <span>自定义</span>
                  </label>
                  <input
                    type="text"
                    maxLength={7}
                    aria-label="自定义十六进制背景色"
                    value={customHexDraft}
                    onFocus={() => {
                      if (isPresetTone(prodForm.cover_tone) && HEX_COLOR_RE.test(customHexDraft)) {
                        setProdForm({ ...prodForm, cover_tone: customHexDraft });
                      }
                    }}
                    onChange={(e) => {
                      const val = e.target.value.toUpperCase();
                      setCustomHexDraft(val);
                      if (HEX_COLOR_RE.test(val)) {
                        setProdForm({ ...prodForm, cover_tone: val });
                      }
                    }}
                    placeholder="#E8F4FD"
                    className="ui-mono w-[70px] bg-transparent text-[12px] focus:outline-none"
                    style={{ color: 'var(--ui-fg)' }}
                  />
                </div>
              </div>
            </div>

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <label className="text-[13px] font-medium" style={{ color: 'var(--ui-fg-secondary)' }}>
                  商品详情 (Markdown)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    ref={mdFileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    multiple
                    onChange={handleMdFileSelect}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={uploadingMdImage}
                    onClick={() => mdFileInputRef.current?.click()}
                    className="inline-flex items-center justify-center gap-1.5 h-[30px] px-2.5 rounded-[8px] text-[12px] font-medium transition-colors cursor-pointer disabled:opacity-50 hover:bg-[var(--ui-surface-hover)]"
                    style={{
                      border: '1px solid var(--ui-border-strong)',
                      backgroundColor: 'var(--ui-surface)',
                      color: 'var(--ui-fg)',
                    }}
                  >
                    {uploadingMdImage ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <ImagePlus className="w-3.5 h-3.5" />
                    )}
                    {uploadingMdImage ? '上传中…' : '插入图片'}
                  </button>

                  <button
                    type="button"
                    disabled={uploadingMdImage}
                    onClick={() => void openImageGallery('markdown')}
                    className="inline-flex items-center justify-center gap-1.5 h-[30px] px-2.5 rounded-[8px] text-[12px] font-medium transition-colors cursor-pointer disabled:opacity-50 hover:bg-[var(--ui-surface-hover)]"
                    style={{
                      border: '1px solid var(--ui-border-strong)',
                      backgroundColor: 'var(--ui-surface)',
                      color: 'var(--ui-fg)',
                    }}
                  >
                    <Images className="w-3.5 h-3.5" />
                    图库选择
                  </button>

                  <SegmentedTabs
                    size="sm"
                    ariaLabel="Markdown 视图切换"
                    value={mdMode}
                    onChange={setMdMode}
                    options={[
                      { value: 'edit', label: '编辑' },
                      { value: 'preview', label: '预览' },
                    ]}
                  />
                </div>
              </div>

              {mdMode === 'edit' ? (
                <textarea
                  ref={mdTextareaRef}
                  rows={6}
                  value={prodForm.description_md}
                  onChange={(e) => setProdForm({ ...prodForm, description_md: e.target.value })}
                  onPaste={handleMdPaste}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setMdDragging(true);
                  }}
                  onDragLeave={() => setMdDragging(false)}
                  onDrop={handleMdDrop}
                  className="ui-input ui-mono w-full px-3 py-2.5 text-[12.5px] leading-relaxed resize-y"
                  style={
                    mdDragging
                      ? {
                          borderColor: 'var(--ui-focus-border)',
                          boxShadow: '0 0 0 3.5px var(--ui-ring)',
                        }
                      : undefined
                  }
                  placeholder={'## 使用说明\n- 支付完成后页面自动展示激活码\n- 支持邮箱+查询密码随时找回'}
                />
              ) : (
                <div
                  className="min-h-[148px] max-h-[320px] overflow-y-auto rounded-[10px] px-3.5 py-3 text-[13.5px] leading-relaxed [&_img]:max-w-full [&_img]:h-auto [&_img]:rounded-[10px] [&_img]:my-3 [&_img]:border [&_img]:border-[var(--ui-border)] [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_h2]:font-semibold [&_h2]:text-[15px] [&_h2]:mt-3 [&_h2]:mb-1.5 [&_h3]:font-semibold [&_h3]:mt-2.5 [&_h3]:mb-1 [&_p]:my-1.5 [&_code]:font-mono [&_code]:text-[12px] [&_code]:px-1 [&_code]:py-0.5 [&_code]:rounded [&_code]:bg-[var(--ui-bg-subtle)]"
                  style={{
                    backgroundColor: 'var(--ui-surface)',
                    border: '1px solid var(--ui-border-strong)',
                    color: 'var(--ui-fg)',
                  }}
                >
                  {mdPreviewHtml ? (
                    <div dangerouslySetInnerHTML={{ __html: mdPreviewHtml }} />
                  ) : (
                    <span className="text-[13px]" style={{ color: 'var(--ui-fg-muted)' }}>
                      暂无详情内容
                    </span>
                  )}
                </div>
              )}

              <p className="text-[12px] mt-1.5" style={{ color: 'var(--ui-fg-muted)' }}>
                支持点击「插入图片」、拖拽或直接粘贴截图（Ctrl/Cmd+V）上传。
              </p>
            </div>

            {prodForm.delivery_type === 'auto' && (
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label className="block text-[13px] font-medium" style={{ color: 'var(--ui-fg-secondary)' }}>
                    使用说明（选填）
                  </label>
                  <span
                    className="inline-flex items-center px-2 py-0.5 rounded-[6px] text-[11.5px] font-medium"
                    style={{
                      backgroundColor: 'var(--ui-accent-wash)',
                      color: 'var(--ui-accent-fg)',
                    }}
                  >
                    仅付款成功后可见
                  </span>
                </div>
                <textarea
                  rows={3}
                  value={prodForm.delivery_note}
                  onChange={(e) => setProdForm({ ...prodForm, delivery_note: e.target.value })}
                  className="ui-input w-full px-3 py-2.5 text-[13px] leading-relaxed resize-y"
                  placeholder={'例如：兑换地址 https://redeem.example.com\n操作步骤：登录账号 → 粘贴上方卡密 → 立即激活'}
                />
                <p className="text-[12px] mt-1.5 leading-relaxed" style={{ color: 'var(--ui-fg-muted)' }}>
                  买家付款成功发卡后，会展示在卡密下方及发货邮件中（其中的 http/https 链接将自动可点击）；未付款前不会在前台任何位置暴露。
                </p>
              </div>
            )}

            {!editingProd && (
              <div
                className="rounded-[12px] p-4 space-y-3"
                style={{
                  backgroundColor: 'var(--ui-bg-subtle)',
                  border: '1px solid var(--ui-border)',
                }}
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label
                      className="block text-[13px] font-medium mb-1.5"
                      style={{ color: 'var(--ui-fg-secondary)' }}
                    >
                      默认售价（元）
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={defaultPriceYuan}
                      onChange={(e) => setDefaultPriceYuan(e.target.value)}
                      className="ui-input ui-tabular w-full h-[36px] px-3 text-[13px]"
                      placeholder="如：19.90（选填）"
                    />
                  </div>
                  <div>
                    <label
                      className="block text-[13px] font-medium mb-1.5"
                      style={{ color: 'var(--ui-fg-secondary)' }}
                    >
                      划线原价（元）
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={defaultOrigPriceYuan}
                      onChange={(e) => setDefaultOrigPriceYuan(e.target.value)}
                      className="ui-input ui-tabular w-full h-[36px] px-3 text-[13px]"
                      placeholder="0.00（选填）"
                    />
                  </div>
                </div>
                <p className="text-[12px] leading-relaxed" style={{ color: 'var(--ui-fg-muted)' }}>
                  填写后创建商品时自动生成默认单规格，可直接导入卡密；多规格商品可留空并在创建后添加。
                </p>
              </div>
            )}

            <div
              className="rounded-[12px] p-3.5 space-y-2.5"
              style={{ backgroundColor: 'var(--ui-bg-subtle)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div>
                  <div className="text-[13.5px] font-medium" style={{ color: 'var(--ui-fg)' }}>
                    发货方式
                  </div>
                  <div className="text-[12px]" style={{ color: 'var(--ui-fg-muted)' }}>
                    {prodForm.delivery_type === 'manual'
                      ? '买家付款后进入待发货，由管理员在订单流水手动处理并填写发货内容'
                      : '买家付款后系统自动从卡密库存提取并即时交付'}
                  </div>
                </div>
                <SegmentedTabs<DeliveryType>
                  size="sm"
                  value={prodForm.delivery_type}
                  onChange={(v) => setProdForm({ ...prodForm, delivery_type: v })}
                  options={[
                    { value: 'auto', label: '自动发货' },
                    { value: 'manual', label: '手动发货' },
                  ]}
                />
              </div>
              {prodForm.delivery_type === 'manual' && (
                <div className="pt-2.5 space-y-3" style={{ borderTop: '1px solid var(--ui-border)' }}>
                  <div>
                    <label className="block text-[12.5px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
                      买家预留信息提示（选填）
                    </label>
                    <input
                      type="text"
                      value={prodForm.manual_note_prompt}
                      onChange={(e) => setProdForm({ ...prodForm, manual_note_prompt: e.target.value })}
                      className="ui-input w-full h-[36px] px-3 text-[13px]"
                      placeholder="例如：请填写需要开通会员的 Telegram @用户名（留空使用默认提示）"
                    />
                    <p className="text-[11.5px] mt-1" style={{ color: 'var(--ui-fg-muted)' }}>
                      买家下单手动发货商品时必须填写预留信息，方便您在后台核对并交付。
                    </p>
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <label className="block text-[12.5px] font-medium" style={{ color: 'var(--ui-fg-secondary)' }}>
                        付款后可见信息（选填）
                      </label>
                      <span
                        className="inline-flex items-center px-2 py-0.5 rounded-[6px] text-[11px] font-medium"
                        style={{
                          backgroundColor: 'var(--ui-accent-wash)',
                          color: 'var(--ui-accent-fg)',
                        }}
                      >
                        付款成功立即可见
                      </span>
                    </div>
                    <textarea
                      rows={3}
                      value={prodForm.manual_paid_note}
                      onChange={(e) => setProdForm({ ...prodForm, manual_paid_note: e.target.value })}
                      className="ui-input w-full px-3 py-2 text-[13px] leading-relaxed resize-y"
                      placeholder={'例如：付款后请添加客服 TG @example 发送订单号，预计 5-15 分钟内完成处理。\n也可放售后群链接或自助提交地址（http/https 链接自动可点击）。'}
                    />
                    <p className="text-[11.5px] mt-1" style={{ color: 'var(--ui-fg-muted)' }}>
                      买家付款成功后会立即展示在等待发货页面与查单页（未付款前不会暴露）。
                    </p>
                  </div>
                </div>
              )}
            </div>

            <div
              className="rounded-[12px] p-3.5"
              style={{ backgroundColor: 'var(--ui-bg-subtle)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="min-w-0">
                  <div className="text-[13.5px] font-medium" style={{ color: 'var(--ui-fg)' }}>
                    前台库存显示
                  </div>
                  <div className="text-[12px] mt-0.5" style={{ color: 'var(--ui-fg-muted)' }}>
                    「库存状态」超过 10 件显示有库存、10 件及以下显示库存紧张，且公开接口隐藏真实库存数字
                  </div>
                </div>
                <SegmentedTabs<StockDisplayMode>
                  size="sm"
                  value={prodForm.stock_display_mode}
                  onChange={(v) => setProdForm({ ...prodForm, stock_display_mode: v })}
                  options={[
                    { value: 'exact', label: '真实库存' },
                    { value: 'status', label: '库存状态' },
                    { value: 'hidden', label: '隐藏库存' },
                  ]}
                />
              </div>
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
                  className="inline-flex items-center gap-1.5 h-[30px] px-2.5 rounded-[8px] text-[12px] font-medium cursor-pointer hover:bg-[var(--ui-surface-hover)]"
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
                        {editingSku ? `编辑规格 · ${editingSku.name || '默认规格'}` : '添加新规格'}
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
                          规格名称（可选）
                        </label>
                        <input
                          type="text"
                          value={skuForm.name}
                          onChange={(e) => setSkuForm({ ...skuForm, name: e.target.value })}
                          className="ui-input w-full h-[36px] px-3 text-[13px]"
                          placeholder="留空表示默认单规格"
                        />
                      </div>
                      <div>
                        <label className="block text-[12px] font-medium mb-1" style={{ color: 'var(--ui-fg-secondary)' }}>
                          售价 (元) <span className="text-[var(--ui-danger)]">*</span>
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
                        <tbody className="divide-y divide-[var(--ui-border)]">
                          {editingProd.skus.map((sku) => {
                            const low = sku.low_stock_threshold ?? 5;
                            const isLow = sku.stock <= low;
                            return (
                              <tr key={sku.id} className="text-[13px]" style={{ borderColor: 'var(--ui-border)' }}>
                                <td className="py-2.5 px-3.5 font-medium" style={{ color: 'var(--ui-fg)' }}>
                                  {sku.name.trim() ? (
                                    <div>{sku.name}</div>
                                  ) : (
                                    <div className="font-normal" style={{ color: 'var(--ui-fg-muted)' }}>
                                      默认规格
                                    </div>
                                  )}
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
                                      className="inline-flex items-center justify-center h-[30px] px-2.5 rounded-[8px] text-[12px] font-medium hover:bg-[var(--ui-surface-hover)]"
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
                                      className="inline-flex items-center justify-center h-[30px] px-2.5 rounded-[8px] text-[12px] font-medium cursor-pointer hover:bg-[var(--ui-surface-hover)]"
                                      style={{
                                        border: '1px solid var(--ui-border-strong)',
                                        color: 'var(--ui-fg)',
                                      }}
                                    >
                                      编辑
                                    </button>
                                    <ConfirmTextButton
                                      label="删除"
                                      confirmLabel="确认删除"
                                      title={`删除规格「${sku.name || '默认规格'}」`}
                                      description="删除后买家将无法购买此规格，且该操作不可撤销。若该规格下仍有未售卡密，请先妥善处理。"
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

      {/* Uploaded Image Library Picker Modal (Cover + Markdown Detail) */}
      <Modal
        open={Boolean(galleryTarget)}
        onClose={() => setGalleryTarget(null)}
        title={galleryTarget === 'markdown' ? '从图片库插入详情图片' : '从图片库选择封面图'}
        subtitle={
          galleryTarget === 'markdown'
            ? '点击任意已上传图片即可插入到商品详情光标处'
            : '点击任意已上传图片即可应用为当前商品封面'
        }
        width={680}
        footer={
          <>
            <button
              type="button"
              disabled={uploadingImage || uploadingMdImage}
              onClick={() => {
                const target = galleryTarget;
                setGalleryTarget(null);
                if (target === 'markdown') {
                  mdFileInputRef.current?.click();
                } else {
                  fileInputRef.current?.click();
                }
              }}
              className="inline-flex items-center justify-center gap-1.5 h-[36px] px-3.5 rounded-[10px] text-[13px] font-medium transition-colors cursor-pointer hover:bg-[var(--ui-surface-hover)]"
              style={{
                border: '1px solid var(--ui-border-strong)',
                backgroundColor: 'var(--ui-surface)',
                color: 'var(--ui-fg)',
              }}
            >
              <Upload className="w-3.5 h-3.5" />
              上传新图片
            </button>
            <button
              type="button"
              onClick={() => setGalleryTarget(null)}
              className="inline-flex items-center justify-center h-[36px] px-3.5 rounded-[10px] text-[13px] font-medium cursor-pointer hover:bg-[var(--ui-surface-hover)]"
              style={{
                border: '1px solid var(--ui-border-strong)',
                backgroundColor: 'var(--ui-surface)',
                color: 'var(--ui-fg)',
              }}
            >
              取消
            </button>
          </>
        }
      >
        {galleryLoading ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
            {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
              <div
                key={i}
                className="rounded-[10px] overflow-hidden border"
                style={{
                  backgroundColor: 'var(--ui-surface)',
                  borderColor: 'var(--ui-border)',
                }}
              >
                <div
                  className="aspect-[4/3] animate-pulse"
                  style={{ backgroundColor: 'var(--ui-bg-subtle)' }}
                />
                <div className="p-2.5 space-y-1.5">
                  <div
                    className="h-3 w-3/4 rounded-[4px] animate-pulse"
                    style={{ backgroundColor: 'var(--ui-sunken-strong)' }}
                  />
                  <div
                    className="h-2.5 w-1/2 rounded-[4px] animate-pulse"
                    style={{ backgroundColor: 'var(--ui-bg-subtle)' }}
                  />
                </div>
              </div>
            ))}
          </div>
        ) : galleryImages.length === 0 ? (
          <EmptyState
            illustration="images"
            title="图片库暂无图片"
            description="上传过的商品封面、详情配图与支付图标都会统一归档在这里，可随时复用。"
            action={
              <button
                type="button"
                onClick={() => {
                  const target = galleryTarget;
                  setGalleryTarget(null);
                  if (target === 'markdown') {
                    mdFileInputRef.current?.click();
                  } else {
                    fileInputRef.current?.click();
                  }
                }}
                className="inline-flex items-center justify-center gap-1.5 h-[36px] px-4 rounded-[10px] text-[13px] font-medium cursor-pointer"
                style={{
                  backgroundColor: 'var(--ui-primary)',
                  color: 'var(--ui-fg-on-primary)',
                }}
              >
                <Upload className="w-3.5 h-3.5" />
                上传第一张图片
              </button>
            }
          />
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 max-h-[55vh] overflow-y-auto pr-0.5">
            {galleryImages.map((img) => {
              const selected =
                galleryTarget === 'cover'
                  ? prodForm.cover_image === img.url
                  : (prodForm.description_md || '').includes(img.url);
              return (
                <button
                  key={img.filename}
                  type="button"
                  onClick={() => handleSelectGalleryImage(img)}
                  className="group text-left rounded-[10px] overflow-hidden transition-all cursor-pointer focus:outline-none focus-visible:outline-none"
                  style={{
                    backgroundColor: 'var(--ui-surface)',
                    border: selected
                      ? '1px solid var(--ui-accent)'
                      : '1px solid var(--ui-border-strong)',
                    boxShadow: selected ? '0 0 0 1px var(--ui-accent)' : 'none',
                  }}
                >
                  <div
                    className="relative aspect-[4/3] w-full flex items-center justify-center p-2.5 overflow-hidden"
                    style={{ backgroundColor: 'var(--ui-bg-subtle)' }}
                  >
                    <img
                      src={img.url}
                      alt={img.filename}
                      loading="lazy"
                      className="max-w-full max-h-full object-contain rounded-[6px] transition-transform duration-200 group-hover:scale-[1.04]"
                    />
                    {selected && (
                      <span
                        className="absolute top-2 right-2 w-5 h-5 rounded-full inline-flex items-center justify-center"
                        style={{
                          backgroundColor: 'var(--ui-accent)',
                          color: '#FFFFFF',
                        }}
                      >
                        <Check className="w-3 h-3" strokeWidth={2.5} />
                      </span>
                    )}
                  </div>
                  <div className="px-2.5 py-2">
                    <div
                      className="ui-mono text-[11.5px] truncate"
                      style={{ color: 'var(--ui-fg)' }}
                      title={img.filename}
                    >
                      {img.filename}
                    </div>
                    <div className="mt-0.5 flex items-center justify-between gap-1 text-[11px] ui-tabular">
                      <span style={{ color: 'var(--ui-fg-muted)' }}>
                        {formatImageSize(img.size_bytes)}
                      </span>
                      {img.used_by && img.used_by.length > 0 && (
                        <span
                          className="px-1.5 py-0.5 rounded-[5px] text-[10px] leading-none"
                          style={{
                            backgroundColor: 'var(--ui-success-subtle)',
                            color: 'var(--ui-success)',
                          }}
                        >
                          使用中
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </Modal>
    </div>
  );
};
