import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import type { AdminThemeConfig, StoreThemeId } from '../../types/api';
import { useToast } from '../../components/ui/Toast';
import { SaveButton, Select, TableCard, ToggleSwitch } from '../components/AdminUI';
import { useAdminAuth } from '../components/AdminLayout';

type SettingsTab = 'site' | 'theme' | 'security' | 'backup';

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

const SETTINGS_TABS: Array<{ id: SettingsTab; label: string }> = [
  { id: 'site', label: '站点信息' },
  { id: 'theme', label: '前台主题' },
  { id: 'security', label: '安全密码' },
  { id: 'backup', label: '数据备份' },
];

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
  const { refreshProfile } = useAdminAuth();

  const [activeTab, setActiveTab] = useState<SettingsTab>('site');

  const [settings, setSettings] = useState<SiteSettingsForm>(EMPTY_SETTINGS);
  const [initialSettings, setInitialSettings] = useState<SiteSettingsForm>(EMPTY_SETTINGS);
  const [savingSettings, setSavingSettings] = useState(false);

  const [themeForm, setThemeForm] = useState<ThemeSettingsForm>(EMPTY_THEME);
  const [initialThemeForm, setInitialThemeForm] = useState<ThemeSettingsForm>(EMPTY_THEME);
  const [savingTheme, setSavingTheme] = useState(false);

  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPwd, setSavingPwd] = useState(false);

  const [downloadingBackup, setDownloadingBackup] = useState(false);

  const load = useCallback(async () => {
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

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings.site_name.trim()) {
      showToast('站点名称不能为空', 'error');
      return;
    }
    setSavingSettings(true);
    try {
      const cleaned: SiteSettingsForm = {
        site_name: settings.site_name.trim(),
        site_subtitle: settings.site_subtitle.trim(),
        announcement: settings.announcement.trim(),
        contact_info: settings.contact_info.trim(),
      };
      await apiRequest('/api/v1/admin/settings', {
        method: 'PUT',
        body: JSON.stringify(cleaned),
      });
      setSettings(cleaned);
      setInitialSettings(cleaned);
      showToast('站点设置已保存', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '保存站点设置失败', 'error');
    } finally {
      setSavingSettings(false);
    }
  };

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
      {/* Unified Editorial Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1
            className="ui-serif text-[24px] sm:text-[26px] font-medium tracking-tight leading-tight"
            style={{ color: 'var(--ui-fg)' }}
          >
            系统设置
          </h1>
          <p className="text-[13px] mt-1" style={{ color: 'var(--ui-fg-muted)' }}>
            配置站点基础信息、前台视觉主题、管理员密码与数据库一致性备份。
          </p>
        </div>
      </div>

      {/* Unified 36px 8px-radius Segmented Tab Bar */}
      <div>
        <div
          className="inline-flex items-center h-[36px] p-[3px] rounded-[8px] overflow-x-auto max-w-full no-scrollbar"
          style={{
            backgroundColor: 'var(--ui-bg-subtle)',
            border: '1px solid var(--ui-border-strong)',
          }}
        >
          {SETTINGS_TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center h-full px-3 rounded-[6px] text-[13px] whitespace-nowrap transition-all cursor-pointer ${
                  active
                    ? 'font-medium'
                    : 'text-[var(--ui-fg-muted)] hover:text-[var(--ui-fg)]'
                }`}
                style={
                  active
                    ? {
                        backgroundColor: 'var(--ui-surface)',
                        color: 'var(--ui-fg)',
                        boxShadow: 'var(--ui-shadow-xs)',
                      }
                    : undefined
                }
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab 1: Site Basic Info */}
      {activeTab === 'site' && (
        <TableCard>
          <form onSubmit={handleSaveSettings}>
            <div
              className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-4"
              style={{
                backgroundColor: 'var(--ui-bg-subtle)',
                borderBottom: '1px solid var(--ui-border)',
              }}
            >
              <div className="min-w-0">
                <h2 className="text-[14px] font-semibold" style={{ color: 'var(--ui-fg)' }}>
                  站点基本信息
                </h2>
                <p className="text-[12px] mt-0.5" style={{ color: 'var(--ui-fg-muted)' }}>
                  修改后将立即同步至前台顶栏、公告条与页脚联系方式。
                </p>
              </div>
              <SaveButton
                type="submit"
                dirty={settingsDirty}
                saving={savingSettings}
                label="保存更改"
              />
            </div>

            <div className="divide-y" style={{ borderColor: 'var(--ui-border)' }}>
              <div
                className="grid grid-cols-1 sm:grid-cols-[180px_minmax(0,520px)] gap-2 sm:gap-6 items-start px-5 py-4"
                style={{ borderColor: 'var(--ui-border)' }}
              >
                <label
                  htmlFor="setting-site-name"
                  className="text-[13px] font-medium sm:pt-2"
                  style={{ color: 'var(--ui-fg)' }}
                >
                  站点名称
                </label>
                <div className="min-w-0">
                  <input
                    id="setting-site-name"
                    type="text"
                    value={settings.site_name}
                    onChange={(e) => setSettings({ ...settings, site_name: e.target.value })}
                    className="ui-input w-full h-[36px] !rounded-[8px] px-3 text-[13px]"
                    placeholder="大灰发卡"
                  />
                  <p className="text-[12px] mt-1.5" style={{ color: 'var(--ui-fg-muted)' }}>
                    显示在商城左上角品牌字标与浏览器标题中。
                  </p>
                </div>
              </div>

              <div
                className="grid grid-cols-1 sm:grid-cols-[180px_minmax(0,520px)] gap-2 sm:gap-6 items-start px-5 py-4"
                style={{ borderColor: 'var(--ui-border)' }}
              >
                <label
                  htmlFor="setting-site-subtitle"
                  className="text-[13px] font-medium sm:pt-2"
                  style={{ color: 'var(--ui-fg)' }}
                >
                  站点副标题
                </label>
                <div className="min-w-0">
                  <input
                    id="setting-site-subtitle"
                    type="text"
                    value={settings.site_subtitle}
                    onChange={(e) => setSettings({ ...settings, site_subtitle: e.target.value })}
                    className="ui-input w-full h-[36px] !rounded-[8px] px-3 text-[13px]"
                    placeholder="轻量、高安全自动发卡平台"
                  />
                  <p className="text-[12px] mt-1.5" style={{ color: 'var(--ui-fg-muted)' }}>
                    用于首页顶部简介与搜索引擎描述。
                  </p>
                </div>
              </div>

              <div
                className="grid grid-cols-1 sm:grid-cols-[180px_minmax(0,520px)] gap-2 sm:gap-6 items-start px-5 py-4"
                style={{ borderColor: 'var(--ui-border)' }}
              >
                <label
                  htmlFor="setting-announcement"
                  className="text-[13px] font-medium sm:pt-2"
                  style={{ color: 'var(--ui-fg)' }}
                >
                  前台公告
                </label>
                <div className="min-w-0">
                  <textarea
                    id="setting-announcement"
                    rows={3}
                    value={settings.announcement}
                    onChange={(e) => setSettings({ ...settings, announcement: e.target.value })}
                    className="ui-input w-full !rounded-[8px] px-3 py-2 text-[13px] resize-y"
                    placeholder="全天 24 小时自动发卡，支付成功后自动展示卡密。"
                  />
                  <p className="text-[12px] mt-1.5" style={{ color: 'var(--ui-fg-muted)' }}>
                    留空则自动隐藏前台顶部公告提示栏。
                  </p>
                </div>
              </div>

              <div
                className="grid grid-cols-1 sm:grid-cols-[180px_minmax(0,520px)] gap-2 sm:gap-6 items-start px-5 py-4"
                style={{ borderColor: 'var(--ui-border)' }}
              >
                <label
                  htmlFor="setting-contact"
                  className="text-[13px] font-medium sm:pt-2"
                  style={{ color: 'var(--ui-fg)' }}
                >
                  售后联系方式
                </label>
                <div className="min-w-0">
                  <input
                    id="setting-contact"
                    type="text"
                    value={settings.contact_info}
                    onChange={(e) => setSettings({ ...settings, contact_info: e.target.value })}
                    className="ui-input w-full h-[36px] !rounded-[8px] px-3 text-[13px]"
                    placeholder="support@example.com / Telegram @..."
                  />
                  <p className="text-[12px] mt-1.5" style={{ color: 'var(--ui-fg-muted)' }}>
                    展示在页脚与「联系支持」弹窗中，方便买家联系售后。
                  </p>
                </div>
              </div>
            </div>
          </form>
        </TableCard>
      )}

      {/* Tab 2: Storefront Theme */}
      {activeTab === 'theme' && (
        <TableCard>
          <form onSubmit={handleSaveTheme}>
            <div
              className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-4"
              style={{
                backgroundColor: 'var(--ui-bg-subtle)',
                borderBottom: '1px solid var(--ui-border)',
              }}
            >
              <div className="min-w-0">
                <h2 className="text-[14px] font-semibold" style={{ color: 'var(--ui-fg)' }}>
                  前台主题外观
                </h2>
                <p className="text-[12px] mt-0.5" style={{ color: 'var(--ui-fg-muted)' }}>
                  选择公开商城的默认视觉主题与深浅色切换权限。
                </p>
              </div>
              <SaveButton
                type="submit"
                dirty={themeDirty}
                saving={savingTheme}
                label="保存主题"
              />
            </div>

            <div className="divide-y" style={{ borderColor: 'var(--ui-border)' }}>
              <div
                className="grid grid-cols-1 sm:grid-cols-[180px_minmax(0,520px)] gap-2 sm:gap-6 items-start px-5 py-4"
                style={{ borderColor: 'var(--ui-border)' }}
              >
                <span className="text-[13px] font-medium sm:pt-2" style={{ color: 'var(--ui-fg)' }}>
                  商城默认主题
                </span>
                <div className="min-w-0">
                  <Select
                    ariaLabel="选择前台主题"
                    value={themeForm.theme}
                    onChange={(val) =>
                      setThemeForm({ ...themeForm, theme: val as StoreThemeId })
                    }
                    options={THEME_OPTIONS.map((t) => ({ value: t.value, label: t.label }))}
                    className="w-full"
                  />
                  <p className="text-[12px] mt-1.5 leading-relaxed" style={{ color: 'var(--ui-fg-muted)' }}>
                    {selectedThemeMeta.description}
                  </p>
                </div>
              </div>

              <div
                className="grid grid-cols-1 sm:grid-cols-[180px_minmax(0,520px)] gap-2 sm:gap-6 items-start px-5 py-4"
                style={{ borderColor: 'var(--ui-border)' }}
              >
                <span className="text-[13px] font-medium sm:pt-0.5" style={{ color: 'var(--ui-fg)' }}>
                  允许买家切换明暗
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-3">
                    <ToggleSwitch
                      checked={themeForm.allow_buyer_dark_toggle}
                      onChange={(v) => setThemeForm({ ...themeForm, allow_buyer_dark_toggle: v })}
                      label="允许买家切换明暗"
                    />
                    <span className="text-[13px] font-medium" style={{ color: 'var(--ui-fg-secondary)' }}>
                      {themeForm.allow_buyer_dark_toggle ? '已开启' : '已锁定默认主题'}
                    </span>
                  </div>
                  <p className="text-[12px] mt-1.5" style={{ color: 'var(--ui-fg-muted)' }}>
                    开启后前台顶栏显示深浅色切换按钮，偏好保存在买家本地浏览器。
                  </p>
                </div>
              </div>
            </div>
          </form>
        </TableCard>
      )}

      {/* Tab 3: Admin Password */}
      {activeTab === 'security' && (
        <TableCard>
          <form onSubmit={handleChangePassword}>
            <div
              className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-4"
              style={{
                backgroundColor: 'var(--ui-bg-subtle)',
                borderBottom: '1px solid var(--ui-border)',
              }}
            >
              <div className="min-w-0">
                <h2 className="text-[14px] font-semibold" style={{ color: 'var(--ui-fg)' }}>
                  修改管理员密码
                </h2>
                <p className="text-[12px] mt-0.5" style={{ color: 'var(--ui-fg-muted)' }}>
                  建议使用 12 位以上字母、数字与符号组合，修改操作将记入审计日志。
                </p>
              </div>
              <SaveButton
                type="submit"
                dirty={pwdDirty}
                saving={savingPwd}
                label="更新密码"
                savingLabel="更新中…"
              />
            </div>

            <div className="divide-y" style={{ borderColor: 'var(--ui-border)' }}>
              <div
                className="grid grid-cols-1 sm:grid-cols-[180px_minmax(0,520px)] gap-2 sm:gap-6 items-start px-5 py-4"
                style={{ borderColor: 'var(--ui-border)' }}
              >
                <label
                  htmlFor="pwd-old"
                  className="text-[13px] font-medium sm:pt-2"
                  style={{ color: 'var(--ui-fg)' }}
                >
                  当前密码
                </label>
                <input
                  id="pwd-old"
                  type="password"
                  autoComplete="current-password"
                  value={oldPassword}
                  onChange={(e) => setOldPassword(e.target.value)}
                  className="ui-input w-full h-[36px] !rounded-[8px] px-3 text-[13px]"
                  placeholder="输入当前密码"
                />
              </div>

              <div
                className="grid grid-cols-1 sm:grid-cols-[180px_minmax(0,520px)] gap-2 sm:gap-6 items-start px-5 py-4"
                style={{ borderColor: 'var(--ui-border)' }}
              >
                <label
                  htmlFor="pwd-new"
                  className="text-[13px] font-medium sm:pt-2"
                  style={{ color: 'var(--ui-fg)' }}
                >
                  新密码
                </label>
                <div className="min-w-0">
                  <input
                    id="pwd-new"
                    type="password"
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="ui-input w-full h-[36px] !rounded-[8px] px-3 text-[13px]"
                    placeholder="输入新密码（至少 8 位）"
                  />
                  <p className="text-[12px] mt-1.5" style={{ color: 'var(--ui-fg-muted)' }}>
                    密码以 bcrypt 加盐哈希存储，明文不会写入数据库或日志。
                  </p>
                </div>
              </div>

              <div
                className="grid grid-cols-1 sm:grid-cols-[180px_minmax(0,520px)] gap-2 sm:gap-6 items-start px-5 py-4"
                style={{ borderColor: 'var(--ui-border)' }}
              >
                <label
                  htmlFor="pwd-confirm"
                  className="text-[13px] font-medium sm:pt-2"
                  style={{ color: 'var(--ui-fg)' }}
                >
                  确认新密码
                </label>
                <input
                  id="pwd-confirm"
                  type="password"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="ui-input w-full h-[36px] !rounded-[8px] px-3 text-[13px]"
                  placeholder="再次输入新密码"
                />
              </div>
            </div>
          </form>
        </TableCard>
      )}

      {/* Tab 4: SQLite Backup */}
      {activeTab === 'backup' && (
        <TableCard>
          <div
            className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-4"
            style={{
              backgroundColor: 'var(--ui-bg-subtle)',
              borderBottom: '1px solid var(--ui-border)',
            }}
          >
            <div className="min-w-0">
              <h2 className="text-[14px] font-semibold" style={{ color: 'var(--ui-fg)' }}>
                数据库一致性热备份
              </h2>
              <p className="text-[12px] mt-0.5" style={{ color: 'var(--ui-fg-muted)' }}>
                一键导出完整 SQLite 快照文件，下载操作会自动记入安全审计日志。
              </p>
            </div>
            <button
              type="button"
              disabled={downloadingBackup}
              onClick={handleDownloadBackup}
              className="inline-flex items-center justify-center gap-1.5 h-[36px] px-4 rounded-[8px] text-[13px] font-medium shrink-0 transition-opacity hover:opacity-90 cursor-pointer disabled:opacity-50"
              style={{
                backgroundColor: 'var(--ui-primary)',
                color: 'var(--ui-fg-on-primary)',
              }}
            >
              <Download className="w-3.5 h-3.5" />
              {downloadingBackup ? '正在打包备份…' : '下载 SQLite 备份'}
            </button>
          </div>

          <div className="divide-y" style={{ borderColor: 'var(--ui-border)' }}>
            <div
              className="grid grid-cols-1 sm:grid-cols-[180px_minmax(0,520px)] gap-2 sm:gap-6 items-start px-5 py-4"
              style={{ borderColor: 'var(--ui-border)' }}
            >
              <span className="text-[13px] font-medium" style={{ color: 'var(--ui-fg)' }}>
                备份方式
              </span>
              <p className="text-[13px] leading-relaxed" style={{ color: 'var(--ui-fg-secondary)' }}>
                后端使用 SQLite <code className="ui-mono text-[12px]">VACUUM INTO</code> 生成一致性热备份文件，备份过程不阻塞前台下单与自动发卡。
              </p>
            </div>

            <div
              className="grid grid-cols-1 sm:grid-cols-[180px_minmax(0,520px)] gap-2 sm:gap-6 items-start px-5 py-4"
              style={{ borderColor: 'var(--ui-border)' }}
            >
              <span className="text-[13px] font-medium" style={{ color: 'var(--ui-fg)' }}>
                加密密钥提示
              </span>
              <p className="text-[13px] leading-relaxed" style={{ color: 'var(--ui-fg-secondary)' }}>
                备份文件包含全部商品、订单、配置与 AES-256-GCM 加密卡密，但不包含环境变量主密钥。迁移或恢复数据时请确保同时妥善保管{' '}
                <code className="ui-mono text-[12px]">FAKA_CARD_KEY</code>。
              </p>
            </div>
          </div>
        </TableCard>
      )}
    </div>
  );
};
