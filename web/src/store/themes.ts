import type { StoreThemeId } from '../types/api';

export interface StoreThemeDefinition {
  id: StoreThemeId;
  name: string;
  subtitle: string;
  defaultMode: 'light' | 'dark';
  layoutMode: 'grid' | 'compact-list';
}

export const STORE_THEMES: Record<StoreThemeId, StoreThemeDefinition> = {
  'dahui-warm': {
    id: 'dahui-warm',
    name: '大灰暖纸',
    subtitle: '暖羊皮纸与矿物粉彩卡片橱窗',
    defaultMode: 'light',
    layoutMode: 'grid',
  },
  'dahui-dark': {
    id: 'dahui-dark',
    name: '意式深炭',
    subtitle: '暖深炭夜色高质感陈列',
    defaultMode: 'dark',
    layoutMode: 'grid',
  },
  'dahui-minimal': {
    id: 'dahui-minimal',
    name: '燕麦极简',
    subtitle: '燕麦鼠尾草一屏直购清单',
    defaultMode: 'light',
    layoutMode: 'compact-list',
  },
};

const BUYER_MODE_STORAGE_KEY = 'faka_buyer_color_mode';

export function normalizeThemeId(theme?: string | null): StoreThemeId {
  if (theme === 'dahui-dark' || theme === 'dahui-minimal' || theme === 'dahui-warm') {
    return theme;
  }
  return 'dahui-warm';
}

export function getSavedBuyerMode(): 'light' | 'dark' | null {
  try {
    const raw = window.localStorage.getItem(BUYER_MODE_STORAGE_KEY);
    if (raw === 'light' || raw === 'dark') {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

export function saveBuyerMode(mode: 'light' | 'dark'): void {
  try {
    window.localStorage.setItem(BUYER_MODE_STORAGE_KEY, mode);
  } catch {
    // ignore storage errors
  }
}

export function resolveColorMode(
  preset: StoreThemeId,
  allowBuyerToggle: boolean,
  buyerOverride: 'light' | 'dark' | null
): 'light' | 'dark' {
  const def = STORE_THEMES[preset] ?? STORE_THEMES['dahui-warm'];
  if (allowBuyerToggle && buyerOverride) {
    return buyerOverride;
  }
  return def.defaultMode;
}

/**
 * Applies the active theme preset and color mode to document.documentElement.
 * Note: In design-tokens.css, `[data-ui-preset="dahui-dark"]` forces dark tokens,
 * so when a buyer explicitly switches `dahui-dark` to light mode (when allowed),
 * we switch the CSS preset attribute to `dahui-warm` while keeping layout state intact.
 */
export function applyStoreTheme(
  preset: StoreThemeId,
  colorMode: 'light' | 'dark'
): void {
  const root = document.documentElement;
  const cssPreset: StoreThemeId =
    preset === 'dahui-dark' && colorMode === 'light' ? 'dahui-warm' : preset;

  root.setAttribute('data-ui-preset', cssPreset);
  root.setAttribute('data-theme', colorMode);

  if (colorMode === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
}
