import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bell,
  PackageOpen,
  Search,
  X,
} from 'lucide-react';
import { apiRequest, formatYuan } from '../../lib/api';
import { renderSafeMarkdown } from '../../lib/markdown';
import { SegmentedTabs } from '../../components/ui';
import type { Category, Product } from '../../types/api';
import { getStoreBootCategories, getStoreBootMeta, useStore } from '../StoreContext';
import { setPageMeta } from '../seo';
import { ToneIllustration, resolveCoverBg } from '../components/ToneIllustration';

function getProductPriceRange(product: Product): {
  minPrice: number;
  maxPrice: number;
  originalMin: number;
  totalStock: number;
} {
  const skus = product.skus || [];
  if (skus.length === 0) {
    return { minPrice: 0, maxPrice: 0, originalMin: 0, totalStock: 0 };
  }
  let minPrice = skus[0].price_fen;
  let maxPrice = skus[0].price_fen;
  let originalMin = skus[0].original_price_fen || 0;
  let totalStock = 0;

  for (const s of skus) {
    if (s.price_fen < minPrice) {
      minPrice = s.price_fen;
      originalMin = s.original_price_fen || 0;
    }
    if (s.price_fen > maxPrice) {
      maxPrice = s.price_fen;
    }
    totalStock += Math.max(0, s.stock || 0);
  }
  return { minPrice, maxPrice, originalMin, totalStock };
}

export const HomePage: React.FC = () => {
  const { siteConfig, themeId } = useStore();
  const [categories, setCategories] = useState<Category[]>(() => getStoreBootCategories());
  const [products, setProducts] = useState<Product[]>([]);
  const [selectedCategoryId, setSelectedCategoryId] = useState<number | null>(null);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
    }, 240);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    let active = true;
    apiRequest<Category[]>('/api/v1/categories')
      .then((list) => {
        if (active) setCategories(list || []);
      })
      .catch(() => {
        if (active) setCategories([]);
      });
    return () => {
      active = false;
    };
  }, []);

  const fetchProducts = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const params = new URLSearchParams();
      if (selectedCategoryId !== null) {
        params.set('category_id', String(selectedCategoryId));
      }
      if (debouncedQuery) {
        params.set('q', debouncedQuery);
      }
      const qs = params.toString();
      const data = await apiRequest<Product[]>(`/api/v1/products${qs ? `?${qs}` : ''}`);
      setProducts(data || []);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '加载商品失败，请稍后重试');
      setProducts([]);
    } finally {
      setLoading(false);
    }
  }, [selectedCategoryId, debouncedQuery]);

  useEffect(() => {
    void fetchProducts();
  }, [fetchProducts]);

  useEffect(() => {
    const siteName = siteConfig?.site_name || 'Faka';
    const siteSubtitle = siteConfig?.site_subtitle?.trim();
    const seoDesc = siteConfig?.seo_description?.trim();
    setPageMeta(
      siteSubtitle ? `${siteName} - ${siteSubtitle}` : siteName,
      seoDesc || siteSubtitle || `${siteName}，全天 24 小时自动发货数字商品平台。`,
      siteConfig?.seo_keywords
    );
  }, [
    siteConfig?.site_name,
    siteConfig?.site_subtitle,
    siteConfig?.seo_description,
    siteConfig?.seo_keywords,
  ]);

  const isMinimalTheme = themeId === 'faka-minimal';
  const announcement = (siteConfig?.announcement || '').trim();
  const announcementHtml = useMemo(
    () => renderSafeMarkdown(announcement, { breaks: true }),
    [announcement]
  );
  const bootMeta = getStoreBootMeta();
  const skeletonItems = Array.from({ length: bootMeta.productCount }, (_, idx) => idx);

  return (
    <div className="space-y-6 sm:space-y-8">
      {/* Editorial Announcement Callout */}
      {announcementHtml && (
        <aside
          className="rounded-[10px] px-4 pt-3.5 pb-3"
          style={{
            backgroundColor: 'var(--ui-bg-subtle)',
            border: '1px solid var(--ui-border)',
            borderLeft: '3px solid var(--ui-accent)',
          }}
          aria-label="站点公告"
        >
          <div className="flex items-center gap-1.5 mb-2">
            <Bell
              className="w-3.5 h-3.5 shrink-0"
              style={{ color: 'var(--ui-accent)' }}
              aria-hidden="true"
            />
            <span
              className="text-[14px] leading-none font-semibold tracking-wide"
              style={{ color: 'var(--ui-accent-fg)' }}
            >
              站点公告
            </span>
          </div>
          <div
            className="store-markdown store-markdown-compact"
            dangerouslySetInnerHTML={{ __html: announcementHtml }}
          />
        </aside>
      )}

      {/* Segmented Category Tabs & Search */}
      <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <SegmentedTabs
          value={selectedCategoryId === null ? 'all' : String(selectedCategoryId)}
          onChange={(val) => setSelectedCategoryId(val === 'all' ? null : Number(val))}
          options={[
            { value: 'all', label: '全部商品' },
            ...categories.map((cat) => ({
              value: String(cat.id),
              label: cat.name,
            })),
          ]}
          className="self-start"
          ariaLabel="商品分类"
        />

        <div className="relative w-full sm:w-[260px] shrink-0">
          <Search
            className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            style={{ color: 'var(--ui-fg-muted)' }}
          />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="搜索商品名称或简介…"
            className="ui-input h-[36px] rounded-[10px] w-full pl-9 pr-8 text-[13px]"
            aria-label="搜索商品"
          />
          {searchInput && (
            <button
              type="button"
              onClick={() => setSearchInput('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 opacity-60 hover:opacity-100 cursor-pointer"
              aria-label="清空搜索"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </section>

      {/* Product Showcase */}
      {loading ? (
        isMinimalTheme ? (
          <section
            className="rounded-[20px] overflow-hidden"
            style={{
              backgroundColor: 'var(--ui-surface)',
              border: '1px solid var(--ui-border-strong)',
            }}
            aria-busy="true"
            aria-label="加载中"
          >
            {skeletonItems.map((i) => (
              <div
                key={i}
                className="p-4 sm:px-6 sm:py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                style={i > 0 ? { borderTop: '1px solid var(--ui-border)' } : undefined}
              >
                <div className="flex items-center gap-3.5 min-w-0 flex-1">
                  <div
                    className="w-11 h-11 rounded-[10px] shrink-0 animate-pulse"
                    style={{ backgroundColor: 'var(--ui-bg-subtle)' }}
                  />
                  <div className="flex-1 min-w-0 space-y-2">
                    <div
                      className="h-4 w-40 max-w-[65%] rounded-[6px] animate-pulse"
                      style={{ backgroundColor: 'var(--ui-sunken-strong)' }}
                    />
                    <div
                      className="h-3 w-64 max-w-[90%] rounded-[6px] animate-pulse"
                      style={{ backgroundColor: 'var(--ui-bg-subtle)' }}
                    />
                  </div>
                </div>
                <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0">
                  <div className="space-y-1.5 sm:text-right">
                    <div
                      className="h-5 w-16 rounded-[6px] sm:ml-auto animate-pulse"
                      style={{ backgroundColor: 'var(--ui-sunken-strong)' }}
                    />
                    <div
                      className="h-3 w-12 rounded-[6px] sm:ml-auto animate-pulse"
                      style={{ backgroundColor: 'var(--ui-bg-subtle)' }}
                    />
                  </div>
                  <div
                    className="h-9 w-16 rounded-[10px] shrink-0 animate-pulse"
                    style={{ backgroundColor: 'var(--ui-bg-subtle)' }}
                  />
                </div>
              </div>
            ))}
          </section>
        ) : (
          <section
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6 animate-pulse"
            aria-busy="true"
            aria-label="加载中"
          >
            {skeletonItems.map((i) => (
              <div
                key={i}
                className="rounded-[22px] overflow-hidden flex flex-col"
                style={{
                  backgroundColor: 'var(--ui-surface)',
                  border: '1px solid var(--ui-border-strong)',
                }}
              >
                <div
                  className="aspect-[16/10] w-full"
                  style={{ backgroundColor: 'var(--ui-bg-subtle)' }}
                />
                <div className="p-5 flex-1 flex flex-col">
                  <div
                    className="h-[26px] w-2/3 rounded-[6px]"
                    style={{ backgroundColor: 'var(--ui-sunken-strong)' }}
                  />
                  <div className="mt-1.5 space-y-2 min-h-[2.75rem]">
                    <div
                      className="h-3.5 w-full rounded-[6px]"
                      style={{ backgroundColor: 'var(--ui-bg-subtle)' }}
                    />
                    <div
                      className="h-3.5 w-4/5 rounded-[6px]"
                      style={{ backgroundColor: 'var(--ui-bg-subtle)' }}
                    />
                  </div>
                  {bootMeta.showSkuChips && (
                    <div className="mt-3.5 mb-4 flex gap-1.5">
                      <div
                        className="h-[22px] w-16 rounded-[8px]"
                        style={{ backgroundColor: 'var(--ui-bg-subtle)' }}
                      />
                      <div
                        className="h-[22px] w-20 rounded-[8px]"
                        style={{ backgroundColor: 'var(--ui-bg-subtle)' }}
                      />
                    </div>
                  )}
                  <div
                    className="mt-auto pt-4 flex items-end justify-between gap-2"
                    style={{ borderTop: '1px solid var(--ui-border)' }}
                  >
                    <div
                      className="h-6 w-20 rounded-[6px]"
                      style={{ backgroundColor: 'var(--ui-sunken-strong)' }}
                    />
                    <div
                      className="h-6 w-16 rounded-full"
                      style={{ backgroundColor: 'var(--ui-bg-subtle)' }}
                    />
                  </div>
                </div>
              </div>
            ))}
          </section>
        )
      ) : errorMsg ? (
        <div
          className="rounded-[22px] p-10 text-center space-y-3"
          style={{
            backgroundColor: 'var(--ui-surface)',
            border: '1px solid var(--ui-border-strong)',
          }}
        >
          <p className="text-[14px]" style={{ color: 'var(--ui-danger)' }}>
            {errorMsg}
          </p>
          <button
            type="button"
            onClick={() => void fetchProducts()}
            className="inline-flex items-center h-9 px-4 rounded-[10px] text-[13.5px] font-medium cursor-pointer"
            style={{
              backgroundColor: 'var(--ui-primary)',
              color: 'var(--ui-fg-on-primary)',
            }}
          >
            重新加载
          </button>
        </div>
      ) : products.length === 0 ? (
        <div
          className="rounded-[22px] p-12 text-center flex flex-col items-center gap-2.5"
          style={{
            backgroundColor: 'var(--ui-surface)',
            border: '1px solid var(--ui-border)',
          }}
        >
          <PackageOpen className="w-8 h-8" style={{ color: 'var(--ui-fg-faint)' }} />
          <p className="ui-serif text-[18px]" style={{ color: 'var(--ui-fg)' }}>
            暂无匹配商品
          </p>
          <p className="text-[13.5px]" style={{ color: 'var(--ui-fg-muted)' }}>
            可以切换其他分类或清空搜索关键词再试。
          </p>
          {(selectedCategoryId !== null || searchInput) && (
            <button
              type="button"
              onClick={() => {
                setSelectedCategoryId(null);
                setSearchInput('');
              }}
              className="mt-2 h-9 px-4 rounded-[10px] text-[13px] font-medium cursor-pointer"
              style={{
                backgroundColor: 'var(--ui-bg-subtle)',
                color: 'var(--ui-fg)',
                border: '1px solid var(--ui-border-strong)',
              }}
            >
              查看全部商品
            </button>
          )}
        </div>
      ) : isMinimalTheme ? (
        /* Theme 2: faka-minimal — Oatmeal Ultra-Clean Compact List */
        <section
          className="rounded-[20px] overflow-hidden"
          style={{
            backgroundColor: 'var(--ui-surface)',
            border: '1px solid var(--ui-border-strong)',
          }}
        >
          {products.map((product, idx) => {
            const { minPrice, maxPrice, originalMin, totalStock } =
              getProductPriceRange(product);
            const hasSkus = (product.skus || []).length > 0;
            const hasRange = maxPrice > minPrice;
            const detailUrl = `/product/${encodeURIComponent(product.slug)}`;

            return (
              <div
                key={product.id}
                className="p-4 sm:px-6 sm:py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors hover:bg-[var(--ui-surface-hover)]"
                style={idx > 0 ? { borderTop: '1px solid var(--ui-border)' } : undefined}
              >
                {/* Left: thumbnail/tone icon + product info */}
                <div className="flex items-center gap-3.5 min-w-0 flex-1">
                  <Link to={detailUrl} className="shrink-0 block">
                    {product.cover_image?.trim() ? (
                      <div
                        className="w-11 h-11 rounded-[10px] border border-[var(--ui-border)] flex items-center justify-center p-1.5 shrink-0 overflow-hidden"
                        style={{ backgroundColor: resolveCoverBg(product.cover_tone) }}
                      >
                        <img
                          src={product.cover_image}
                          alt={product.name}
                          loading="lazy"
                          className="max-w-full max-h-full rounded-[6px] object-contain"
                        />
                      </div>
                    ) : (
                      <ToneIllustration
                        tone={product.cover_tone}
                        compact
                        className="w-11 h-11 rounded-[10px] border border-[var(--ui-border)] shrink-0"
                      />
                    )}
                  </Link>
                  <div className="flex flex-col justify-center min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        to={detailUrl}
                        className="ui-serif text-[17px] leading-[1.3] font-semibold hover:underline underline-offset-4 truncate"
                        style={{ color: 'var(--ui-fg)' }}
                      >
                        {product.name}
                      </Link>
                      <span
                        className="text-[11px] leading-none font-medium px-2 py-1 rounded-full shrink-0"
                        style={
                          product.delivery_type === 'manual'
                            ? {
                                backgroundColor: 'var(--ui-warning-subtle)',
                                color: 'var(--ui-warning)',
                              }
                            : {
                                backgroundColor: 'var(--ui-success-subtle)',
                                color: 'var(--ui-success)',
                              }
                        }
                      >
                        {product.delivery_type === 'manual' ? '手动发货' : '自动发货'}
                      </span>
                      {product.badge && (
                        <span
                          className="text-[11px] leading-none font-medium px-2 py-1 rounded-full shrink-0"
                          style={{
                            backgroundColor: 'var(--ui-accent-wash)',
                            color: 'var(--ui-accent-fg)',
                          }}
                        >
                          {product.badge}
                        </span>
                      )}
                    </div>
                    <p
                      className="mt-1 text-[13px] leading-[1.35] line-clamp-1"
                      style={{ color: 'var(--ui-fg-muted)' }}
                    >
                      {product.summary || product.category_name || '自动发货数字商品'}
                    </p>
                  </div>
                </div>

                {/* Right: price, stock & primary buy CTA */}
                <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0">
                  <div className="text-left sm:text-right">
                    <div className="flex items-baseline gap-1.5 sm:justify-end">
                      <span
                        className="ui-serif ui-tabular text-[22px] font-semibold leading-none"
                        style={{ color: 'var(--ui-fg)' }}
                      >
                        {hasSkus ? formatYuan(minPrice) : '—'}
                      </span>
                      {hasSkus && hasRange && (
                        <span
                          className="text-[12px]"
                          style={{ color: 'var(--ui-fg-muted)' }}
                        >
                          起
                        </span>
                      )}
                      {hasSkus && !hasRange && originalMin > minPrice && (
                        <span
                          className="text-[12px] line-through ui-tabular"
                          style={{ color: 'var(--ui-fg-faint)' }}
                        >
                          {formatYuan(originalMin)}
                        </span>
                      )}
                    </div>
                    {(totalStock <= 0 || product.stock_display_mode !== 'hidden') && (
                      <div
                        className="mt-1 text-[12px] ui-tabular"
                        style={{
                          color:
                            totalStock <= 0
                              ? 'var(--ui-fg-faint)'
                              : product.stock_display_mode === 'status' &&
                                product.delivery_type !== 'manual' &&
                                product.stock_level === 'low'
                              ? 'var(--ui-warning)'
                              : 'var(--ui-fg-muted)',
                        }}
                      >
                        {totalStock <= 0
                          ? '暂时缺货'
                          : product.delivery_type === 'manual'
                          ? '有货'
                          : product.stock_display_mode === 'status'
                          ? product.stock_level === 'high'
                            ? '有库存'
                            : '库存紧张'
                          : `余 ${totalStock} 件`}
                      </div>
                    )}
                  </div>

                  <Link
                    to={detailUrl}
                    className="inline-flex items-center justify-center h-9 px-4 rounded-[10px] text-[13px] font-medium shrink-0 transition-colors"
                    style={{
                      backgroundColor: 'var(--ui-primary)',
                      color: 'var(--ui-fg-on-primary)',
                    }}
                  >
                    购买
                  </Link>
                </div>
              </div>
            );
          })}
        </section>
      ) : (
        /* Theme 1: faka-warm — Mineral Pastel Card Grid */
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6">
          {products.map((product) => {
            const { minPrice, maxPrice, originalMin, totalStock } =
              getProductPriceRange(product);
            const skus = product.skus || [];
            const hasRange = maxPrice > minPrice;

            return (
              <Link
                key={product.id}
                to={`/product/${encodeURIComponent(product.slug)}`}
                className="group rounded-[22px] overflow-hidden flex flex-col transition-all duration-200 hover:-translate-y-0.5"
                style={{
                  backgroundColor: 'var(--ui-surface)',
                  border: '1px solid var(--ui-border-strong)',
                  boxShadow: 'var(--ui-shadow-xs)',
                }}
              >
                {/* Cover Image (centered on background tone) or Mineral Pastel Illustration */}
                <div
                  className="relative aspect-[16/10] w-full overflow-hidden flex items-center justify-center"
                  style={{ backgroundColor: resolveCoverBg(product.cover_tone) }}
                >
                  {product.cover_image?.trim() ? (
                    <img
                      src={product.cover_image}
                      alt={product.name}
                      loading="lazy"
                      className="max-h-[58%] max-w-[58%] w-auto h-auto rounded-[16px] object-contain drop-shadow-[0_4px_12px_rgba(20,20,19,0.08)] transition-transform duration-300 group-hover:scale-[1.03]"
                    />
                  ) : (
                    <ToneIllustration
                      tone={product.cover_tone}
                      className="w-full h-full"
                    />
                  )}
                  <div className="absolute top-3 left-3 right-3 flex items-center justify-between gap-2">
                    {product.category_name ? (
                      <span
                        className="text-[11.5px] font-medium px-2.5 py-1 rounded-full backdrop-blur-xs"
                        style={{
                          backgroundColor: 'var(--ui-surface-overlay)',
                          color: 'var(--ui-fg-secondary)',
                          border: '1px solid var(--ui-border)',
                        }}
                      >
                        {product.category_name}
                      </span>
                    ) : (
                      <span />
                    )}
                    <div className="flex items-center gap-1.5">
                      <span
                        className="text-[11px] font-medium px-2 py-0.5 rounded-full backdrop-blur-xs"
                        style={
                          product.delivery_type === 'manual'
                            ? {
                                backgroundColor: 'var(--ui-surface-overlay)',
                                color: 'var(--ui-warning)',
                                border: '1px solid var(--ui-border)',
                              }
                            : {
                                backgroundColor: 'var(--ui-surface-overlay)',
                                color: 'var(--ui-success)',
                                border: '1px solid var(--ui-border)',
                              }
                        }
                      >
                        {product.delivery_type === 'manual' ? '手动发货' : '自动发货'}
                      </span>
                      {product.badge && (
                        <span
                          className="text-[11.5px] font-medium px-2.5 py-1 rounded-full"
                          style={{
                            backgroundColor: 'var(--ui-accent-wash)',
                            color: 'var(--ui-accent-fg)',
                          }}
                        >
                          {product.badge}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Card Body */}
                <div className="p-5 flex-1 flex flex-col">
                  <h2
                    className="ui-serif text-[19px] font-semibold leading-snug line-clamp-1 group-hover:underline underline-offset-4"
                    style={{ color: 'var(--ui-fg)' }}
                  >
                    {product.name}
                  </h2>
                  <p
                    className="mt-1.5 text-[13.5px] leading-relaxed line-clamp-2 min-h-[2.6rem]"
                    style={{ color: 'var(--ui-fg-muted)' }}
                  >
                    {product.summary || '支付完成后立即自动发货，支持订单密码随时查单。'}
                  </p>

                  {/* Direct SKU preview chips (hidden when single SKU has empty name) */}
                  {skus.length > 0 &&
                    !(skus.length === 1 && !(skus[0].name || '').trim()) && (
                      <div className="mt-3.5 mb-4 flex flex-wrap gap-1.5">
                        {skus.slice(0, 3).map((sku) => (
                          <span
                            key={sku.id}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[8px] text-[12px]"
                            style={{
                              backgroundColor: 'var(--ui-bg-subtle)',
                              color:
                                sku.stock > 0 ? 'var(--ui-fg-secondary)' : 'var(--ui-fg-faint)',
                            }}
                          >
                            <span className="truncate max-w-[110px]">
                              {(sku.name || '').trim() || '默认'}
                            </span>
                          </span>
                        ))}
                        {skus.length > 3 && (
                          <span
                            className="inline-flex items-center px-2 py-0.5 rounded-[8px] text-[12px] ui-tabular"
                            style={{
                              backgroundColor: 'var(--ui-bg-subtle)',
                              color: 'var(--ui-fg-muted)',
                            }}
                          >
                            +{skus.length - 3}
                          </span>
                        )}
                      </div>
                    )}

                  {/* Price & Stock Footer */}
                  <div
                    className="mt-auto pt-4 flex items-end justify-between gap-2"
                    style={{ borderTop: '1px solid var(--ui-border)' }}
                  >
                    <div>
                      <div className="flex items-baseline gap-1.5">
                        <span
                          className="ui-serif ui-tabular text-[24px] font-semibold leading-none"
                          style={{ color: 'var(--ui-fg)' }}
                        >
                          {formatYuan(minPrice)}
                        </span>
                        {hasRange && (
                          <span
                            className="text-[12px]"
                            style={{ color: 'var(--ui-fg-muted)' }}
                          >
                            起
                          </span>
                        )}
                        {!hasRange && originalMin > minPrice && (
                          <span
                            className="text-[12.5px] line-through ui-tabular"
                            style={{ color: 'var(--ui-fg-faint)' }}
                          >
                            {formatYuan(originalMin)}
                          </span>
                        )}
                      </div>
                    </div>

                    {(totalStock <= 0 || product.stock_display_mode !== 'hidden') && (
                      <span
                        className="text-[12px] px-2.5 py-1 rounded-full ui-tabular font-medium"
                        style={
                          totalStock <= 0
                            ? {
                                backgroundColor: 'var(--ui-bg-subtle)',
                                color: 'var(--ui-fg-faint)',
                              }
                            : product.stock_display_mode === 'status' &&
                              product.delivery_type !== 'manual' &&
                              product.stock_level === 'low'
                            ? {
                                backgroundColor: 'var(--ui-warning-subtle)',
                                color: 'var(--ui-warning)',
                              }
                            : {
                                backgroundColor: 'var(--ui-success-subtle)',
                                color: 'var(--ui-success)',
                              }
                        }
                      >
                        {totalStock <= 0
                          ? '已售罄'
                          : product.delivery_type === 'manual'
                          ? '有货'
                          : product.stock_display_mode === 'status'
                          ? product.stock_level === 'high'
                            ? '有库存'
                            : '库存紧张'
                          : `库存 ${totalStock}`}
                      </span>
                    )}
                  </div>
                </div>
              </Link>
            );
          })}
        </section>
      )}
    </div>
  );
};
