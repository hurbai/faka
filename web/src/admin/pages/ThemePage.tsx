import React, { useCallback, useEffect, useState } from 'react';
import { Check, RefreshCw } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import type { AdminThemeConfig, StoreThemeId, ThemeMeta } from '../../types/api';
import { useToast } from '../../components/ui/Toast';
import { ToggleSwitch } from '../components/AdminUI';

const FALLBACK_THEMES: ThemeMeta[] = [
  {
    id: 'dahui-warm',
    name: '大灰暖纸',
    subtitle: 'dahui-warm · 默认人文暖色',
    description: '暖羊皮纸画布 (#FAF9F5) 搭配纯白卡片、思源宋体标题与陶土微点缀，温润克制。',
    default_mode: 'light',
  },
  {
    id: 'dahui-dark',
    name: '深炭夜色',
    subtitle: 'dahui-dark · 意式浓缩暗色',
    description: '暖深炭画布 (#1C1B18) 搭配暖炭卡片 (#24231F) 与暖米白主按钮，夜间浏览护眼沉静。',
    default_mode: 'dark',
  },
  {
    id: 'dahui-minimal',
    name: '燕麦极简',
    subtitle: 'dahui-minimal · 燕麦鼠尾草直购',
    description: '柔和燕麦底色 (#F6F5F0) 搭配鼠尾草绿点缀 (#528A5B)，极致清爽的直购型陈列。',
    default_mode: 'light',
  },
];

const THEME_PALETTES: Record<
  StoreThemeId,
  { bg: string; card: string; fg: string; muted: string; accent: string; primary: string; primaryFg: string; border: string }
> = {
  'dahui-warm': {
    bg: '#FAF9F5',
    card: '#FFFFFF',
    fg: '#141413',
    muted: '#7C7A72',
    accent: '#D97757',
    primary: '#141413',
    primaryFg: '#FAF9F5',
    border: 'rgba(20,20,19,0.09)',
  },
  'dahui-dark': {
    bg: '#1C1B18',
    card: '#24231F',
    fg: '#F4F2EC',
    muted: '#8E8C84',
    accent: '#D97757',
    primary: '#F4F2EC',
    primaryFg: '#1C1B18',
    border: 'rgba(245,242,232,0.1)',
  },
  'dahui-minimal': {
    bg: '#F6F5F0',
    card: '#FCFBF8',
    fg: '#141413',
    muted: '#7C7A72',
    accent: '#528A5B',
    primary: '#141413',
    primaryFg: '#FAF9F5',
    border: 'rgba(20,20,19,0.08)',
  },
};

export const ThemePage: React.FC = () => {
  const { showToast } = useToast();
  const [config, setConfig] = useState<AdminThemeConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingTheme, setSavingTheme] = useState<StoreThemeId | null>(null);
  const [savingToggle, setSavingToggle] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<AdminThemeConfig>('/api/v1/admin/theme');
      setConfig(res);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '加载主题配置失败', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    load();
  }, [load]);

  const themes =
    config?.available_themes && config.available_themes.length > 0
      ? config.available_themes
      : FALLBACK_THEMES;

  const handleSelectTheme = async (themeId: StoreThemeId) => {
    if (!config || config.theme === themeId) return;
    setSavingTheme(themeId);
    try {
      await apiRequest('/api/v1/admin/theme', {
        method: 'PUT',
        body: JSON.stringify({
          theme: themeId,
          allow_buyer_dark_toggle: config.allow_buyer_dark_toggle,
        }),
      });
      setConfig({ ...config, theme: themeId });
      showToast('前台主题已切换并立即生效', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '切换主题失败', 'error');
    } finally {
      setSavingTheme(null);
    }
  };

  const handleToggleBuyerDark = async (next: boolean) => {
    if (!config) return;
    setSavingToggle(true);
    try {
      await apiRequest('/api/v1/admin/theme', {
        method: 'PUT',
        body: JSON.stringify({
          theme: config.theme,
          allow_buyer_dark_toggle: next,
        }),
      });
      setConfig({ ...config, allow_buyer_dark_toggle: next });
      showToast(next ? '已允许买家自主切换深浅色' : '已锁定买家使用默认主题色', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '保存开关失败', 'error');
    } finally {
      setSavingToggle(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="ui-serif text-[24px] sm:text-[26px] font-semibold" style={{ color: 'var(--ui-fg)' }}>
            主题外观
          </h1>
          <p className="text-[13px] mt-1" style={{ color: 'var(--ui-fg-muted)' }}>
            一键切换公开商城的前台视觉主题，所有主题均遵循大灰UI 人文克制设计体系。
          </p>
        </div>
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
      </div>

      {/* Theme Preview Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {themes.map((t) => {
          const palette = THEME_PALETTES[t.id] || THEME_PALETTES['dahui-warm'];
          const active = config?.theme === t.id;
          const busy = savingTheme === t.id;

          return (
            <div
              key={t.id}
              className="rounded-[18px] overflow-hidden flex flex-col transition-all"
              style={{
                backgroundColor: 'var(--ui-surface)',
                border: active
                  ? '2px solid var(--ui-focus-border)'
                  : '1px solid var(--ui-border)',
                boxShadow: active ? 'var(--ui-shadow-sm)' : 'var(--ui-shadow-xs)',
              }}
            >
              {/* Miniature Storefront Preview */}
              <div
                className="p-4 h-[156px] flex flex-col justify-between select-none"
                style={{
                  backgroundColor: palette.bg,
                  borderBottom: `1px solid ${palette.border}`,
                }}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <span
                      className="w-4 h-4 rounded-[5px] inline-block"
                      style={{ backgroundColor: palette.primary }}
                    />
                    <span className="text-[11px] font-semibold" style={{ color: palette.fg }}>
                      大灰发卡
                    </span>
                  </div>
                  <span
                    className="w-2 h-2 rounded-full"
                    style={{ backgroundColor: palette.accent }}
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  {[0, 1].map((idx) => (
                    <div
                      key={idx}
                      className="rounded-[10px] p-2.5"
                      style={{
                        backgroundColor: palette.card,
                        border: `1px solid ${palette.border}`,
                      }}
                    >
                      <div
                        className="h-2 w-12 rounded-full mb-2"
                        style={{ backgroundColor: palette.fg, opacity: 0.78 }}
                      />
                      <div
                        className="h-1.5 w-16 rounded-full mb-3"
                        style={{ backgroundColor: palette.muted, opacity: 0.45 }}
                      />
                      <div className="flex items-center justify-between">
                        <span
                          className="text-[10px] font-semibold ui-serif"
                          style={{ color: palette.fg }}
                        >
                          ¥15.00
                        </span>
                        <span
                          className="px-2 py-0.5 rounded-[5px] text-[9px] font-medium"
                          style={{
                            backgroundColor: idx === 0 ? palette.primary : palette.accent,
                            color: idx === 0 ? palette.primaryFg : '#FFFFFF',
                          }}
                        >
                          购买
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Meta & Action */}
              <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="ui-serif text-[17px] font-semibold" style={{ color: 'var(--ui-fg)' }}>
                      {t.name}
                    </h2>
                    {active && (
                      <span
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11.5px] font-medium"
                        style={{
                          backgroundColor: 'var(--ui-accent-wash)',
                          color: 'var(--ui-accent-fg)',
                        }}
                      >
                        <Check className="w-3 h-3" />
                        当前使用
                      </span>
                    )}
                  </div>
                  <div className="text-[12px] ui-mono mt-0.5" style={{ color: 'var(--ui-fg-muted)' }}>
                    {t.subtitle || t.id}
                  </div>
                  <p className="text-[13px] mt-2.5 leading-relaxed" style={{ color: 'var(--ui-fg-secondary)' }}>
                    {t.description}
                  </p>
                </div>

                <button
                  type="button"
                  disabled={active || busy || !config}
                  onClick={() => handleSelectTheme(t.id)}
                  className="w-full h-[38px] rounded-[10px] text-[13px] font-medium transition-colors cursor-pointer disabled:cursor-not-allowed"
                  style={{
                    backgroundColor: active ? 'var(--ui-bg-subtle)' : 'var(--ui-primary)',
                    color: active ? 'var(--ui-fg-muted)' : 'var(--ui-fg-on-primary)',
                  }}
                >
                  {busy ? '正在切换…' : active ? '已启用' : '一键应用此主题'}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Buyer Dark Mode Toggle Option */}
      <section
        className="rounded-[18px] p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4"
        style={{
          backgroundColor: 'var(--ui-surface)',
          border: '1px solid var(--ui-border)',
        }}
      >
        <div className="max-w-[600px]">
          <div className="text-[15px] font-medium" style={{ color: 'var(--ui-fg)' }}>
            允许买家自行切换深浅色模式
          </div>
          <p className="text-[13px] mt-1" style={{ color: 'var(--ui-fg-muted)' }}>
            开启后，前台顶栏将显示太阳/月亮切换图标，买家偏好将保存在本地浏览器中；关闭则始终保持管理员设定的主题外观。
          </p>
        </div>
        <ToggleSwitch
          checked={Boolean(config?.allow_buyer_dark_toggle)}
          disabled={!config || savingToggle}
          onChange={handleToggleBuyerDark}
          label="允许买家切换深浅色"
        />
      </section>
    </div>
  );
};
