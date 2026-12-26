import type { ColorMode, DefaultColorMode, StoreThemeId } from '../types/api';

export interface StoreThemeDefinition {
  id: StoreThemeId;
  name: string;
  subtitle: string;
  layoutMode: 'grid' | 'compact-list';
}

export const STORE_THEMES: Record<StoreThemeId, StoreThemeDefinition> = {
  'faka-warm': {
    id: 'faka-warm',
    name: '卡片网格',
    subtitle: '三列暖羊皮纸商品卡片网格，支持深浅双色模式',
    layoutMode: 'grid',
  },
  'faka-minimal': {
    id: 'faka-minimal',
    name: '极简列表',
    subtitle: '单列清爽商品列表，点击直达详情选购，支持深浅双色模式',
    layoutMode: 'compact-list',
  },
};

const BUYER_MODE_STORAGE_KEY = 'faka_buyer_color_mode';

export function normalizeThemeId(theme?: string | null): StoreThemeId {
  if (theme === 'faka-minimal') {
    return 'faka-minimal';
  }
  return 'faka-warm';
}

/**
 * Normalizes theme + default_color_mode, including backward compatibility
 * for legacy `'faka-dark'` values (-> `'faka-warm'` + `'dark'`).
 */
export function normalizeThemeAndMode(
  theme?: string | null,
  defaultColorMode?: string | null
): { themeId: StoreThemeId; defaultColorMode: DefaultColorMode } {
  if (theme === 'faka-dark') {
    return {
      themeId: 'faka-warm',
      defaultColorMode:
        defaultColorMode === 'light' || defaultColorMode === 'system' ? defaultColorMode : 'dark',
    };
  }
  return {
    themeId: normalizeThemeId(theme),
    defaultColorMode:
      defaultColorMode === 'light' || defaultColorMode === 'dark' || defaultColorMode === 'system'
        ? defaultColorMode
        : 'system',
  };
}

export function getSystemColorMode(): ColorMode {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return 'light';
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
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

export function clearBuyerMode(): void {
  try {
    window.localStorage.removeItem(BUYER_MODE_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function resolveColorMode(
  defaultColorMode: DefaultColorMode,
  allowBuyerToggle: boolean,
  buyerOverride: ColorMode | null,
  systemColorMode: ColorMode = 'light'
): ColorMode {
  if (allowBuyerToggle && buyerOverride) {
    return buyerOverride;
  }
  if (defaultColorMode === 'system') {
    return systemColorMode;
  }
  return defaultColorMode;
}

/**
 * Applies the active layout theme preset (`faka-warm` | `faka-minimal`)
 * and color mode (`light` | `dark`) to document.documentElement.
 */
export function applyStoreTheme(
  preset: StoreThemeId,
  colorMode: ColorMode
): void {
  const root = document.documentElement;
  root.setAttribute('data-ui-preset', preset);
  root.setAttribute('data-theme', colorMode);
  root.style.colorScheme = colorMode;

  if (colorMode === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }

  // Keep mobile Safari/Chrome browser status bar color in sync
  if (typeof document !== 'undefined') {
    const themeColor =
      colorMode === 'dark' ? '#1C1B18' : preset === 'faka-minimal' ? '#F6F5F0' : '#FAF9F5';
    let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.name = 'theme-color';
      document.head.appendChild(meta);
    }
    meta.content = themeColor;
  }
}
