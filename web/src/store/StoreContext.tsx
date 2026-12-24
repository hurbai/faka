import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { apiRequest } from '../lib/api';
import type { SiteConfig, StoreThemeId } from '../types/api';
import {
  applyStoreTheme,
  getSavedBuyerMode,
  normalizeThemeId,
  resolveColorMode,
  saveBuyerMode,
} from './themes';

export interface OrderPaySessionMeta {
  pay_mode: 'qrcode' | 'redirect' | 'mock';
  pay_channel: string;
  qr_code?: string;
  pay_url?: string;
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
    return window.sessionStorage.getItem(`${TOKEN_PREFIX}${orderNo}`) || '';
  } catch {
    return '';
  }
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

interface StoreContextValue {
  siteConfig: SiteConfig | null;
  loadingConfig: boolean;
  themeId: StoreThemeId;
  colorMode: 'light' | 'dark';
  allowDarkToggle: boolean;
  toggleColorMode: () => void;
  refreshConfig: () => Promise<void>;
}

const DEFAULT_CONFIG: SiteConfig = {
  site_name: '大灰发卡',
  site_subtitle: '轻量、高安全自动发卡平台',
  announcement: '',
  contact_info: '',
  theme: 'dahui-warm',
  allow_buyer_dark_toggle: true,
  payment_channels: [],
};

const StoreContext = createContext<StoreContextValue>({
  siteConfig: DEFAULT_CONFIG,
  loadingConfig: true,
  themeId: 'dahui-warm',
  colorMode: 'light',
  allowDarkToggle: true,
  toggleColorMode: () => {},
  refreshConfig: async () => {},
});

export const useStore = () => useContext(StoreContext);

export const StoreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [siteConfig, setSiteConfig] = useState<SiteConfig | null>(null);
  const [loadingConfig, setLoadingConfig] = useState(true);
  const [buyerOverride, setBuyerOverride] = useState<'light' | 'dark' | null>(() =>
    getSavedBuyerMode()
  );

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

  const themeId = normalizeThemeId(siteConfig?.theme);
  const allowDarkToggle = siteConfig ? Boolean(siteConfig.allow_buyer_dark_toggle) : false;
  const colorMode = resolveColorMode(themeId, allowDarkToggle, buyerOverride);

  useEffect(() => {
    applyStoreTheme(themeId, colorMode);
  }, [themeId, colorMode]);

  useEffect(() => {
    if (siteConfig?.site_name) {
      document.title = siteConfig.site_name;
    }
  }, [siteConfig?.site_name]);

  const toggleColorMode = useCallback(() => {
    if (!allowDarkToggle) return;
    const next: 'light' | 'dark' = colorMode === 'dark' ? 'light' : 'dark';
    setBuyerOverride(next);
    saveBuyerMode(next);
  }, [allowDarkToggle, colorMode]);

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
