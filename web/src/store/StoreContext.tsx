import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { apiRequest } from '../lib/api';
import type { Category, ColorMode, SiteConfig, StoreThemeId } from '../types/api';
import {
  applyStoreTheme,
  clearBuyerMode,
  getSavedBuyerMode,
  getSystemColorMode,
  normalizeThemeAndMode,
  resolveColorMode,
  saveBuyerMode,
} from './themes';

export interface OrderPaySessionMeta {
  pay_mode: 'qrcode' | 'redirect' | 'crypto' | 'binance' | 'mock';
  pay_channel: string;
  qr_code?: string;
  pay_url?: string;
  crypto_amount?: string;
  crypto_currency?: string;
  crypto_network?: string;
  crypto_address?: string;
  binance_uid?: string;
  binance_qr_image?: string;
}

const TOKEN_PREFIX = 'faka_delivery_token_';
const META_PREFIX = 'faka_order_pay_meta_';

export function saveOrderDeliveryToken(orderNo: string, token: string): void {
  if (!orderNo || !token) return;
  try {
    window.sessionStorage.setItem(`${TOKEN_PREFIX}${orderNo}`, token);
  } catch {
    // ignore storage errors
  }
}

export function getOrderDeliveryToken(orderNo: string): string {
  if (!orderNo) return '';
  try {
    const fromSession = window.sessionStorage.getItem(`${TOKEN_PREFIX}${orderNo}`);
    if (fromSession) return fromSession;
  } catch {
    // ignore storage errors
  }
  const recent = getRecentOrders().find((r) => r.order_no === orderNo);
  return recent?.delivery_token || '';
}

export function saveOrderPayMeta(orderNo: string, meta: OrderPaySessionMeta): void {
  if (!orderNo) return;
  try {
    window.sessionStorage.setItem(`${META_PREFIX}${orderNo}`, JSON.stringify(meta));
  } catch {
    // ignore storage errors
  }
}

export function getOrderPayMeta(orderNo: string): OrderPaySessionMeta | null {
  if (!orderNo) return null;
  try {
    const raw = window.sessionStorage.getItem(`${META_PREFIX}${orderNo}`);
    if (!raw) return null;
    return JSON.parse(raw) as OrderPaySessionMeta;
  } catch {
    return null;
  }
}

const RECENT_ORDERS_KEY = 'faka_recent_orders_v1';
const RECENT_ORDERS_MAX = 12;

/** Never stores query_password or plaintext cards. */
export interface RecentOrderRecord {
  order_no: string;
  product_name: string;
  sku_name?: string;
  total_amount_fen: number;
  buyer_email?: string;
  delivery_token?: string;
  saved_at: string;
}

export function getRecentOrders(): RecentOrderRecord[] {
  try {
    const raw = window.localStorage.getItem(RECENT_ORDERS_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    return list
      .filter((r) => r && typeof r.order_no === 'string')
      .slice(0, RECENT_ORDERS_MAX) as RecentOrderRecord[];
  } catch {
    return [];
  }
}

function writeRecentOrders(list: RecentOrderRecord[]): void {
  try {
    window.localStorage.setItem(RECENT_ORDERS_KEY, JSON.stringify(list.slice(0, RECENT_ORDERS_MAX)));
  } catch {
    // ignore storage errors
  }
}

export function saveRecentOrder(rec: Omit<RecentOrderRecord, 'saved_at'> & { saved_at?: string }): void {
  if (!rec.order_no) return;
  const existing = getRecentOrders();
  const existingIdx = existing.findIndex((r) => r.order_no === rec.order_no);
  const prev = existingIdx >= 0 ? existing[existingIdx] : undefined;
  const merged: RecentOrderRecord = {
    order_no: rec.order_no,
    product_name: rec.product_name || prev?.product_name || '',
    sku_name: rec.sku_name ?? prev?.sku_name,
    total_amount_fen: rec.total_amount_fen ?? prev?.total_amount_fen ?? 0,
    buyer_email: rec.buyer_email || prev?.buyer_email,
    delivery_token: rec.delivery_token || prev?.delivery_token,
    saved_at: prev?.saved_at || rec.saved_at || new Date().toISOString(),
  };
  if (existingIdx >= 0) {
    const updated = [...existing];
    updated[existingIdx] = merged;
    writeRecentOrders(updated);
  } else {
    writeRecentOrders([merged, ...existing]);
  }
}

export function removeRecentOrder(orderNo: string): void {
  writeRecentOrders(getRecentOrders().filter((r) => r.order_no !== orderNo));
}

export function clearRecentOrders(): void {
  try {
    window.localStorage.removeItem(RECENT_ORDERS_KEY);
  } catch {
    // ignore storage errors
  }
}

interface StoreContextValue {
  siteConfig: SiteConfig | null;
  loadingConfig: boolean;
  themeId: StoreThemeId;
  colorMode: ColorMode;
  allowDarkToggle: boolean;
  toggleColorMode: () => void;
  refreshConfig: () => Promise<void>;
}

const DEFAULT_CONFIG: SiteConfig = {
  site_name: 'Faka',
  site_subtitle: '轻量、高安全自动发卡平台',
  announcement: '',
  contact_info: '',
  theme: 'faka-warm',
  default_color_mode: 'system',
  allow_buyer_dark_toggle: true,
  payment_channels: [],
};

const StoreContext = createContext<StoreContextValue>({
  siteConfig: DEFAULT_CONFIG,
  loadingConfig: true,
  themeId: 'faka-warm',
  colorMode: 'light',
  allowDarkToggle: true,
  toggleColorMode: () => {},
  refreshConfig: async () => {},
});

interface FakaBootPayload {
  site_config?: Partial<SiteConfig>;
  categories?: Category[];
  product_count?: number;
  show_sku_chips?: boolean;
}

function readBootPayload(): FakaBootPayload | null {
  if (typeof window === 'undefined') return null;
  const raw = (window as unknown as { __FAKA_BOOT__?: FakaBootPayload }).__FAKA_BOOT__;
  if (!raw || typeof raw !== 'object') return null;
  return raw;
}

function readInitialSiteConfig(): SiteConfig | null {
  const boot = readBootPayload()?.site_config;
  if (!boot) return null;
  return {
    ...DEFAULT_CONFIG,
    ...boot,
    payment_channels: [],
  };
}

export function getStoreBootCategories(): Category[] {
  const cats = readBootPayload()?.categories;
  return Array.isArray(cats) ? cats : [];
}

export function getStoreBootMeta(): { productCount: number; showSkuChips: boolean } {
  const boot = readBootPayload();
  const count = typeof boot?.product_count === 'number' && boot.product_count > 0
    ? Math.min(6, Math.max(1, boot.product_count))
    : 3;
  const showSkuChips = typeof boot?.show_sku_chips === 'boolean' ? boot.show_sku_chips : true;
  return { productCount: count, showSkuChips };
}

export const useStore = () => useContext(StoreContext);

export const StoreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [siteConfig, setSiteConfig] = useState<SiteConfig | null>(() => readInitialSiteConfig());
  const [loadingConfig, setLoadingConfig] = useState<boolean>(() => !readInitialSiteConfig());
  const [buyerOverride, setBuyerOverride] = useState<'light' | 'dark' | null>(() =>
    getSavedBuyerMode()
  );
  const [systemMode, setSystemMode] = useState<ColorMode>(() => getSystemColorMode());

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    let lastSystem: ColorMode = mq.matches ? 'dark' : 'light';
    setSystemMode(lastSystem);

    const syncFromOS = (fromChangeEvent: boolean) => {
      const next: ColorMode = mq.matches ? 'dark' : 'light';
      const changed = next !== lastSystem;
      lastSystem = next;
      setSystemMode(next);
      // When the user actively switches OS appearance (or returns to tab after toggling in Control Center/Settings), follow it immediately.
      if (fromChangeEvent || changed) {
        setBuyerOverride(null);
        clearBuyerMode();
      }
    };

    const onMediaChange = () => syncFromOS(true);
    const onResume = () => {
      if (document.visibilityState !== 'hidden') {
        syncFromOS(false);
      }
    };

    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onMediaChange);
    } else {
      mq.addListener(onMediaChange);
    }
    document.addEventListener('visibilitychange', onResume);
    window.addEventListener('pageshow', onResume);
    window.addEventListener('focus', onResume);

    return () => {
      if (typeof mq.removeEventListener === 'function') {
        mq.removeEventListener('change', onMediaChange);
      } else {
        mq.removeListener(onMediaChange);
      }
      document.removeEventListener('visibilitychange', onResume);
      window.removeEventListener('pageshow', onResume);
      window.removeEventListener('focus', onResume);
    };
  }, []);

  const refreshConfig = useCallback(async () => {
    try {
      const cfg = await apiRequest<SiteConfig>('/api/v1/site/config');
      setSiteConfig(cfg);
    } catch {
      setSiteConfig((prev) => prev ?? DEFAULT_CONFIG);
    } finally {
      setLoadingConfig(false);
    }
  }, []);

  useEffect(() => {
    void refreshConfig();
  }, [refreshConfig]);

  const { themeId, defaultColorMode } = normalizeThemeAndMode(
    siteConfig?.theme,
    siteConfig?.default_color_mode
  );
  const allowDarkToggle = siteConfig ? Boolean(siteConfig.allow_buyer_dark_toggle) : false;
  const colorMode = resolveColorMode(defaultColorMode, allowDarkToggle, buyerOverride, systemMode);

  useEffect(() => {
    applyStoreTheme(themeId, colorMode);
  }, [themeId, colorMode]);

  const toggleColorMode = useCallback(() => {
    if (!allowDarkToggle) return;
    const next: ColorMode = colorMode === 'dark' ? 'light' : 'dark';
    if (defaultColorMode === 'system' && next === systemMode) {
      setBuyerOverride(null);
      clearBuyerMode();
      return;
    }
    setBuyerOverride(next);
    saveBuyerMode(next);
  }, [allowDarkToggle, colorMode, defaultColorMode, systemMode]);

  const value = useMemo<StoreContextValue>(
    () => ({
      siteConfig: siteConfig ?? DEFAULT_CONFIG,
      loadingConfig,
      themeId,
      colorMode,
      allowDarkToggle,
      toggleColorMode,
      refreshConfig,
    }),
    [siteConfig, loadingConfig, themeId, colorMode, allowDarkToggle, toggleColorMode, refreshConfig]
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
};
