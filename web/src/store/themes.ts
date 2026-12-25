import type { ColorMode, StoreThemeId } from '../types/api';

export interface StoreThemeDefinition {
  id: StoreThemeId;
  name: string;
  subtitle: string;
  layoutMode: 'grid' | 'compact-list';
}

export const STORE_THEMES: Record<StoreThemeId, StoreThemeDefinition> = {
  'dahui-warm': {
    id: 'dahui-warm',
    name: '卡片网格',
    subtitle: '三列暖羊皮纸商品卡片网格，支持深浅双色模式',
    layoutMode: 'grid',
  },
  'dahui-minimal': {
    id: 'dahui-minimal',
    name: '极简列表',
    subtitle: '单列清爽商品列表，点击直达详情选购，支持深浅双色模式',
    layoutMode: 'compact-list',
  },
};

const BUYER_MODE_STORAGE_KEY = 'faka_buyer_color_mode';

export function normalizeThemeId(theme?: string | null): StoreThemeId {
  if (theme === 'dahui-minimal') {
    return 'dahui-minimal';
  }
  return 'dahui-warm';
}

/**
 * Normalizes theme + default_color_mode, including backward compatibility
 * for legacy `'dahui-dark'` values (-> `'dahui-warm'` + `'dark'`).
 */
export function normalizeThemeAndMode(
  theme?: string | null,
  defaultColorMode?: string | null
): { themeId: StoreThemeId; defaultColorMode: ColorMode } {
  if (theme === 'dahui-dark') {
    return {
      themeId: 'dahui-warm',
      defaultColorMode: defaultColorMode === 'light' ? 'light' : 'dark',
    };
  }
  return {
    themeId: normalizeThemeId(theme),
    defaultColorMode: defaultColorMode === 'dark' ? 'dark' : 'light',
  };
}

export function getSavedBuyerMode(): ColorMode | null {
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

export function saveBuyerMode(mode: ColorMode): void {
  try {
    window.localStorage.setItem(BUYER_MODE_STORAGE_KEY, mode);
  } catch {
    // ignore storage errors
  }
}

export function resolveColorMode(
  defaultColorMode: ColorMode,
  allowBuyerToggle: boolean,
  buyerOverride: ColorMode | null
): ColorMode {
  if (allowBuyerToggle && buyerOverride) {
    return buyerOverride;
  }
  return defaultColorMode;
}

/**
 * Applies the active layout theme preset (`dahui-warm` | `dahui-minimal`)
 * and color mode (`light` | `dark`) to document.documentElement.
 */
export function applyStoreTheme(
  preset: StoreThemeId,
  colorMode: ColorMode
): void {
  const root = document.documentElement;
  root.setAttribute('data-ui-preset', preset);
  root.setAttribute('data-theme', colorMode);

  if (colorMode === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
}
