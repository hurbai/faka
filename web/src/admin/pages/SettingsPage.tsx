import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, KeyRound, RefreshCw } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import type { AdminThemeConfig, StoreThemeId } from '../../types/api';
import { useToast } from '../../components/ui/Toast';
import { SaveButton, Select, ToggleSwitch } from '../components/AdminUI';
import { useAdminAuth } from '../components/AdminLayout';

interface SiteSettingsForm {
  site_name: string;
  site_subtitle: string;
  announcement: string;
  contact_info: string;
}

interface ThemeSettingsForm {
  theme: StoreThemeId;
  allow_buyer_dark_toggle: boolean;
}

const THEME_OPTIONS: Array<{ value: StoreThemeId; label: string; description: string }> = [
  {
    value: 'dahui-warm',
    label: '大灰暖羊皮纸 (dahui-warm)',
    description: '暖羊皮纸画布 (#FAF9F5) 搭配纯白卡片、思源宋体标题与陶土微点缀，温润克制。',
  },
  {
    value: 'dahui-dark',
    label: '意式深炭夜色 (dahui-dark)',
    description: '暖深炭画布 (#1C1B18) 搭配暖炭卡片 (#24231F) 与暖米白主按钮，夜间浏览护眼沉静。',
  },
  {
    value: 'dahui-minimal',
    label: '燕麦极简直购 (dahui-minimal)',
    description: '柔和燕麦底色 (#F6F5F0) 搭配鼠尾草绿点缀 (#528A5B)，一屏清爽直购陈列。',
  },
];

const EMPTY_SETTINGS: SiteSettingsForm = {
  site_name: '',
  site_subtitle: '',
  announcement: '',
  contact_info: '',
};

const EMPTY_THEME: ThemeSettingsForm = {
  theme: 'dahui-warm',
  allow_buyer_dark_toggle: true,
};

export const SettingsPage: React.FC = () => {
  const { showToast } = useToast();
  const { profile, refreshProfile } = useAdminAuth();

  const [loading, setLoading] = useState(true);
  const [settings, setSettings] = useState<SiteSettingsForm>(EMPTY_SETTINGS);
  const [initialSettings, setInitialSettings] = useState<SiteSettingsForm>(EMPTY_SETTINGS);
  const [savingSettings, setSavingSettings] = useState(false);

  // Theme settings state
  const [themeForm, setThemeForm] = useState<ThemeSettingsForm>(EMPTY_THEME);
  const [initialThemeForm, setInitialThemeForm] = useState<ThemeSettingsForm>(EMPTY_THEME);
  const [savingTheme, setSavingTheme] = useState(false);

  // Change password state
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPwd, setSavingPwd] = useState(false);

  // Backup state
  const [downloadingBackup, setDownloadingBackup] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [res, themeRes] = await Promise.all([
        apiRequest<Record<string, unknown>>('/api/v1/admin/settings'),
        apiRequest<AdminThemeConfig>('/api/v1/admin/theme'),
      ]);
      const next: SiteSettingsForm = {
        site_name: typeof res?.site_name === 'string' ? res.site_name : '',
        site_subtitle: typeof res?.site_subtitle === 'string' ? res.site_subtitle : '',
        announcement: typeof res?.announcement === 'string' ? res.announcement : '',
        contact_info: typeof res?.contact_info === 'string' ? res.contact_info : '',
      };
      setSettings(next);
      setInitialSettings(next);

      const nextTheme: ThemeSettingsForm = {
        theme: themeRes?.theme || 'dahui-warm',
        allow_buyer_dark_toggle: Boolean(themeRes?.allow_buyer_dark_toggle),
      };
      setThemeForm(nextTheme);
      setInitialThemeForm(nextTheme);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '加载系统设置失败', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    load();
  }, [load]);

  const settingsDirty = useMemo(
    () => JSON.stringify(settings) !== JSON.stringify(initialSettings),
    [settings, initialSettings]
  );

  const themeDirty = useMemo(
    () => JSON.stringify(themeForm) !== JSON.stringify(initialThemeForm),
    [themeForm, initialThemeForm]
  );

  const selectedThemeMeta =
    THEME_OPTIONS.find((t) => t.value === themeForm.theme) || THEME_OPTIONS[0];

  const handleSaveTheme = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingTheme(true);
    try {
      await apiRequest('/api/v1/admin/theme', {
        method: 'PUT',
        body: JSON.stringify(themeForm),
      });
      setInitialThemeForm(themeForm);
      showToast('前台主题配置已保存并立即生效', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '保存主题配置失败', 'error');
    } finally {
      setSavingTheme(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings.site_name.trim()) {
      showToast('站点名称不能为空', 'error');
      return;
    }
    setSavingSettings(true);
    try {
      await apiRequest('/api/v1/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({
          site_name: settings.site_name.trim(),
          site_subtitle: settings.site_subtitle.trim(),
          announcement: settings.announcement.trim(),
          contact_info: settings.contact_info.trim(),
        }),
      });
      setInitialSettings({
        site_name: settings.site_name.trim(),
        site_subtitle: settings.site_subtitle.trim(),
        announcement: settings.announcement.trim(),
        contact_info: settings.contact_info.trim(),
      });
      showToast('站点设置已保存', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '保存站点设置失败', 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  const pwdDirty = Boolean(oldPassword && newPassword && confirmPassword);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!oldPassword || !newPassword) {
      showToast('请输入原密码和新密码', 'error');
      return;
    }
    if (newPassword.length < 8) {
      showToast('新密码长度至少为 8 位', 'error');
      return;
    }
    if (newPassword !== confirmPassword) {
      showToast('两次输入的新密码不一致', 'error');
      return;
    }
    setSavingPwd(true);
    try {
      await apiRequest('/api/v1/admin/password', {
        method: 'POST',
        body: JSON.stringify({
          old_password: oldPassword,
          new_password: newPassword,
        }),
      });
      setOldPassword('');
      setNewPassword('');
      setConfirmPassword('');
      showToast('管理员密码已更新', 'success');
      await refreshProfile();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '修改密码失败', 'error');
    } finally {
      setSavingPwd(false);
    }
  };

  const handleDownloadBackup = async () => {
    setDownloadingBackup(true);
    try {
      const res = await fetch('/api/v1/admin/backup', {
        method: 'GET',
        credentials: 'include',
      });
      if (!res.ok) {
        let msg = `备份下载失败 (${res.status})`;
        try {
          const j = await res.json();
          if (j?.error) msg = j.error;
        } catch {
          // ignore
        }
        throw new Error(msg);
      }
      const blob = await res.blob();
      const cd = res.headers.get('Content-Disposition') || '';
      const match = cd.match(/filename="?([^"]+)"?/i);
      const filename =
        match?.[1] || `faka-backup-${new Date().toISOString().slice(0, 10)}.db`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast('数据库备份已开始下载（操作已记入审计日志）', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '下载备份失败', 'error');
    } finally {
      setDownloadingBackup(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 min-h-[36px]">
        <h1
          className="ui-serif text-[22px] sm:text-[24px] font-semibold tracking-tight leading-tight"
          style={{ color: 'var(--ui-fg)' }}
        >
          系统设置
        </h1>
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

      {/* 1. Site Settings (Three-Column Key-Value Card) */}
      <form
        onSubmit={handleSaveSettings}
        className="rounded-[18px] overflow-hidden"
        style={{
          backgroundColor: 'var(--ui-surface)',
          border: '1px solid var(--ui-border)',
        }}
      >
        <div
          className="px-5 sm:px-6 py-4 flex items-center justify-between gap-3"
          style={{ borderBottom: '1px solid var(--ui-border)' }}
        >
          <div>
            <h2 className="ui-serif text-[17px] font-semibold" style={{ color: 'var(--ui-fg)' }}>
              站点基本信息
            </h2>
            <p className="text-[12.5px] mt-0.5" style={{ color: 'var(--ui-fg-muted)' }}>
              修改后将立即同步至前台商城顶栏、公告条与页脚联系方式。
            </p>
          </div>
          <SaveButton type="submit" dirty={settingsDirty} saving={savingSettings} />
        </div>

        <div className="divide-y" style={{ borderColor: 'var(--ui-border)' }}>
          <div
            className="px-5 sm:px-6 py-4 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center"
            style={{ borderColor: 'var(--ui-border)' }}
          >
            <label className="md:col-span-3 text-[13.5px] font-medium" style={{ color: 'var(--ui-fg)' }}>
              站点名称
            </label>
            <div className="md:col-span-5">
              <input
                type="text"
                value={settings.site_name}
                onChange={(e) => setSettings({ ...settings, site_name: e.target.value })}
                className="ui-input w-full h-[38px] px-3 text-[13.5px]"
                placeholder="大灰发卡"
              />
            </div>
            <div className="md:col-span-4 text-[12.5px]" style={{ color: 'var(--ui-fg-muted)' }}>
              显示在商城左上角品牌字标与浏览器标题中
            </div>
          </div>

          <div
            className="px-5 sm:px-6 py-4 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center"
            style={{ borderColor: 'var(--ui-border)' }}
          >
            <label className="md:col-span-3 text-[13.5px] font-medium" style={{ color: 'var(--ui-fg)' }}>
              站点副标题
            </label>
            <div className="md:col-span-5">
              <input
                type="text"
                value={settings.site_subtitle}
                onChange={(e) => setSettings({ ...settings, site_subtitle: e.target.value })}
                className="ui-input w-full h-[38px] px-3 text-[13.5px]"
                placeholder="轻量、高安全自动发卡平台"
              />
            </div>
            <div className="md:col-span-4 text-[12.5px]" style={{ color: 'var(--ui-fg-muted)' }}>
              用于首页顶部简介与 SEO 描述
            </div>
          </div>

          <div
            className="px-5 sm:px-6 py-4 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-start"
            style={{ borderColor: 'var(--ui-border)' }}
          >
            <label className="md:col-span-3 text-[13.5px] font-medium md:pt-2" style={{ color: 'var(--ui-fg)' }}>
              前台公告
            </label>
            <div className="md:col-span-5">
              <textarea
                rows={3}
                value={settings.announcement}
                onChange={(e) => setSettings({ ...settings, announcement: e.target.value })}
                className="ui-input w-full px-3 py-2 text-[13.5px] resize-y"
                placeholder="全天 24 小时自动发卡，支付成功后自动展示卡密。"
              />
            </div>
            <div className="md:col-span-4 text-[12.5px] md:pt-2" style={{ color: 'var(--ui-fg-muted)' }}>
              留空则隐藏前台顶部公告提示栏
            </div>
          </div>

          <div
            className="px-5 sm:px-6 py-4 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center"
            style={{ borderColor: 'var(--ui-border)' }}
          >
            <label className="md:col-span-3 text-[13.5px] font-medium" style={{ color: 'var(--ui-fg)' }}>
              售后联系方式
            </label>
            <div className="md:col-span-5">
              <input
                type="text"
                value={settings.contact_info}
                onChange={(e) => setSettings({ ...settings, contact_info: e.target.value })}
                className="ui-input w-full h-[38px] px-3 text-[13.5px]"
                placeholder="support@example.com / Telegram @..."
              />
            </div>
            <div className="md:col-span-4 text-[12.5px]" style={{ color: 'var(--ui-fg-muted)' }}>
              展示在页脚与订单详情页，方便买家联系售后
            </div>
          </div>
        </div>
      </form>

      {/* 2. Storefront Theme Settings */}
      <form
        onSubmit={handleSaveTheme}
        className="rounded-[18px] overflow-hidden"
        style={{
          backgroundColor: 'var(--ui-surface)',
          border: '1px solid var(--ui-border)',
        }}
      >
        <div
          className="px-5 sm:px-6 py-4 flex items-center justify-between gap-3"
          style={{ borderBottom: '1px solid var(--ui-border)' }}
        >
          <div>
            <h2 className="ui-serif text-[17px] font-semibold" style={{ color: 'var(--ui-fg)' }}>
              前台主题
            </h2>
            <p className="text-[12.5px] mt-0.5" style={{ color: 'var(--ui-fg-muted)' }}>
              选择公开商城的默认视觉主题与买家深浅色切换权限。
            </p>
          </div>
          <SaveButton type="submit" dirty={themeDirty} saving={savingTheme} label="保存主题" />
        </div>

        <div className="divide-y" style={{ borderColor: 'var(--ui-border)' }}>
          <div
            className="px-5 sm:px-6 py-4 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-start"
            style={{ borderColor: 'var(--ui-border)' }}
          >
            <label className="md:col-span-3 text-[13.5px] font-medium md:pt-2" style={{ color: 'var(--ui-fg)' }}>
              商城默认主题
            </label>
            <div className="md:col-span-5 space-y-2">
              <Select
                ariaLabel="选择前台主题"
                value={themeForm.theme}
                onChange={(val) =>
                  setThemeForm({ ...themeForm, theme: val as StoreThemeId })
                }
                options={THEME_OPTIONS.map((t) => ({ value: t.value, label: t.label }))}
                className="w-full h-[38px]"
              />
              <p className="text-[12.5px] leading-relaxed" style={{ color: 'var(--ui-fg-muted)' }}>
                {selectedThemeMeta.description}
              </p>
            </div>
            <div className="md:col-span-4 text-[12.5px] md:pt-2" style={{ color: 'var(--ui-fg-muted)' }}>
              所有主题均遵循大灰UI 人文克制视觉体系
            </div>
          </div>

          <div
            className="px-5 sm:px-6 py-4 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center"
            style={{ borderColor: 'var(--ui-border)' }}
          >
            <span className="md:col-span-3 text-[13.5px] font-medium" style={{ color: 'var(--ui-fg)' }}>
              允许买家切换明暗
            </span>
            <div className="md:col-span-5 flex items-center gap-3">
              <ToggleSwitch
                checked={themeForm.allow_buyer_dark_toggle}
                onChange={(v) => setThemeForm({ ...themeForm, allow_buyer_dark_toggle: v })}
                label="允许买家切换明暗"
              />
              <span className="text-[13px]" style={{ color: 'var(--ui-fg-secondary)' }}>
                {themeForm.allow_buyer_dark_toggle ? '已开启' : '已锁定默认主题'}
              </span>
            </div>
            <div className="md:col-span-4 text-[12.5px]" style={{ color: 'var(--ui-fg-muted)' }}>
              开启后前台顶栏显示深浅色切换按钮，偏好保存在买家本地浏览器
            </div>
          </div>
        </div>
      </form>

      {/* 3. Change Admin Password */}
      <form
        onSubmit={handleChangePassword}
        className="rounded-[18px] overflow-hidden"
        style={{
          backgroundColor: 'var(--ui-surface)',
          border: profile?.must_change_password
            ? '1px solid var(--ui-warning)'
            : '1px solid var(--ui-border)',
        }}
      >
        <div
          className="px-5 sm:px-6 py-4 flex items-center justify-between gap-3"
          style={{ borderBottom: '1px solid var(--ui-border)' }}
        >
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4" style={{ color: 'var(--ui-accent)' }} />
            <div>
              <h2 className="ui-serif text-[17px] font-semibold" style={{ color: 'var(--ui-fg)' }}>
                修改管理员密码
              </h2>
              <p className="text-[12.5px] mt-0.5" style={{ color: 'var(--ui-fg-muted)' }}>
                建议使用 12 位以上字母、数字与符号组合。
              </p>
            </div>
          </div>
          <SaveButton
            type="submit"
            dirty={pwdDirty}
            saving={savingPwd}
            label="更新密码"
            savingLabel="更新中…"
          />
        </div>

        <div className="p-5 sm:p-6 grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
              当前密码
            </label>
            <input
              type="password"
              autoComplete="current-password"
              value={oldPassword}
              onChange={(e) => setOldPassword(e.target.value)}
              className="ui-input w-full h-[38px] px-3 text-[13.5px]"
              placeholder="输入当前密码"
            />
          </div>
          <div>
            <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
              新密码（至少 8 位）
            </label>
            <input
              type="password"
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="ui-input w-full h-[38px] px-3 text-[13.5px]"
              placeholder="输入新密码"
            />
          </div>
          <div>
            <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
              确认新密码
            </label>
            <input
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="ui-input w-full h-[38px] px-3 text-[13.5px]"
              placeholder="再次输入新密码"
            />
          </div>
        </div>
      </form>

      {/* 3. One-Click SQLite Backup */}
      <section
        className="rounded-[18px] p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4"
        style={{
          backgroundColor: 'var(--ui-surface)',
          border: '1px solid var(--ui-border)',
        }}
      >
        <div className="max-w-[620px]">
          <h2 className="ui-serif text-[17px] font-semibold" style={{ color: 'var(--ui-fg)' }}>
            数据库一键备份
          </h2>
          <p className="text-[13px] mt-1" style={{ color: 'var(--ui-fg-muted)' }}>
            后端使用 SQLite <code className="ui-mono">VACUUM INTO</code> 生成一致性热备份文件，包含全部商品、订单、配置与加密卡密（不含主密钥环境变量，请另行妥善保管 <code className="ui-mono">FAKA_MASTER_KEY</code>）。
          </p>
        </div>
        <button
          type="button"
          disabled={downloadingBackup}
          onClick={handleDownloadBackup}
          className="inline-flex items-center gap-2 h-[38px] px-4 rounded-[10px] text-[13.5px] font-medium cursor-pointer disabled:opacity-50"
          style={{
            backgroundColor: 'var(--ui-primary)',
            color: 'var(--ui-fg-on-primary)',
          }}
        >
          <Download className="w-4 h-4" />
          {downloadingBackup ? '正在打包备份…' : '下载 SQLite 备份'}
        </button>
      </section>
    </div>
  );
};
