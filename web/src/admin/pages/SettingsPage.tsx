import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Bell, Download, Loader2, Send, Shield } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { renderSafeMarkdown } from '../../lib/markdown';
import '../../store/store.css';
import type { AdminThemeConfig, EmailConfig } from '../../types/api';
import { useToast } from '../../components/ui/Toast';
import { SaveButton, SegmentedTabs, Select, TableCard, ToggleSwitch } from '../components/AdminUI';
import { useAdminAuth } from '../components/AdminLayout';

type SettingsTab = 'site' | 'theme' | 'email' | 'security' | 'backup';

interface SiteSettingsForm {
  site_name: string;
  site_subtitle: string;
  announcement: string;
  contact_info: string;
  seo_keywords: string;
  seo_description: string;
}

interface ThemeSettingsForm {
  theme: 'faka-warm' | 'faka-minimal';
  default_color_mode: 'light' | 'dark' | 'system';
  allow_buyer_dark_toggle: boolean;
}

interface EmailSettingsForm {
  enabled: boolean;
  host: string;
  port: number;
  username: string;
  password: string;
  from_email: string;
  from_name: string;
  tls_mode: 'ssl' | 'starttls' | 'none';
}

const SETTINGS_TABS: Array<{ id: SettingsTab; label: string }> = [
  { id: 'site', label: '站点信息' },
  { id: 'theme', label: '前台主题' },
  { id: 'email', label: '邮件发信' },
  { id: 'security', label: '安全密码' },
  { id: 'backup', label: '数据备份' },
];

const TLS_MODE_OPTIONS = [
  { value: 'ssl', label: 'SSL / TLS（推荐 465）' },
  { value: 'starttls', label: 'STARTTLS（587）' },
  { value: 'none', label: '不加密（25）' },
];

const THEME_OPTIONS: Array<{
  value: 'faka-warm' | 'faka-minimal';
  label: string;
  description: string;
}> = [
  {
    value: 'faka-warm',
    label: '卡片网格',
    description: '三列暖羊皮纸商品卡片网格，支持封面图与矿物粉彩插画，兼顾深浅双色模式。',
  },
  {
    value: 'faka-minimal',
    label: '极简列表',
    description: '单列清爽商品列表，点击直达详情选购，同样支持深浅双色模式。',
  },
];

const COLOR_MODE_OPTIONS: Array<{ value: 'light' | 'dark' | 'system'; label: string }> = [
  { value: 'system', label: '跟随系统' },
  { value: 'light', label: '浅色 · 暖羊皮纸' },
  { value: 'dark', label: '深色 · 深炭夜色' },
];

const EMPTY_SETTINGS: SiteSettingsForm = {
  site_name: '',
  site_subtitle: '',
  announcement: '',
  contact_info: '',
  seo_keywords: '',
  seo_description: '',
};

const EMPTY_THEME: ThemeSettingsForm = {
  theme: 'faka-warm',
  default_color_mode: 'system',
  allow_buyer_dark_toggle: true,
};

const EMPTY_EMAIL: EmailSettingsForm = {
  enabled: false,
  host: '',
  port: 465,
  username: '',
  password: '',
  from_email: '',
  from_name: '',
  tls_mode: 'ssl',
};

export const SettingsPage: React.FC = () => {
  const { showToast } = useToast();
  const { refreshProfile } = useAdminAuth();

  const [activeTab, setActiveTab] = useState<SettingsTab>('site');

  const [settings, setSettings] = useState<SiteSettingsForm>(EMPTY_SETTINGS);
  const [initialSettings, setInitialSettings] = useState<SiteSettingsForm>(EMPTY_SETTINGS);
  const [savingSettings, setSavingSettings] = useState(false);
  const [announcementMode, setAnnouncementMode] = useState<'edit' | 'preview'>('edit');

  const [themeForm, setThemeForm] = useState<ThemeSettingsForm>(EMPTY_THEME);
  const [initialThemeForm, setInitialThemeForm] = useState<ThemeSettingsForm>(EMPTY_THEME);
  const [savingTheme, setSavingTheme] = useState(false);

  const [emailForm, setEmailForm] = useState<EmailSettingsForm>(EMPTY_EMAIL);
  const [initialEmailForm, setInitialEmailForm] = useState<EmailSettingsForm>(EMPTY_EMAIL);
  const [hasEmailPassword, setHasEmailPassword] = useState(false);
  const [savingEmail, setSavingEmail] = useState(false);
  const [testEmailTo, setTestEmailTo] = useState('');
  const [sendingTestEmail, setSendingTestEmail] = useState(false);

  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPwd, setSavingPwd] = useState(false);

  const [downloadingBackup, setDownloadingBackup] = useState(false);

  const load = useCallback(async () => {
    try {
      const [res, themeRes, emailRes] = await Promise.all([
        apiRequest<Record<string, unknown>>('/api/v1/admin/settings'),
        apiRequest<AdminThemeConfig>('/api/v1/admin/theme'),
        apiRequest<EmailConfig>('/api/v1/admin/email').catch(() => null),
      ]);
      const next: SiteSettingsForm = {
        site_name: typeof res?.site_name === 'string' ? res.site_name : '',
        site_subtitle: typeof res?.site_subtitle === 'string' ? res.site_subtitle : '',
        announcement: typeof res?.announcement === 'string' ? res.announcement : '',
        contact_info: typeof res?.contact_info === 'string' ? res.contact_info : '',
        seo_keywords: typeof res?.seo_keywords === 'string' ? res.seo_keywords : '',
        seo_description: typeof res?.seo_description === 'string' ? res.seo_description : '',
      };
      setSettings(next);
      setInitialSettings(next);

      const rawTheme = String(themeRes?.theme || '');
      const normalizedTheme: 'faka-warm' | 'faka-minimal' =
        rawTheme === 'faka-minimal' ? 'faka-minimal' : 'faka-warm';
      const normalizedMode: 'light' | 'dark' | 'system' =
        themeRes?.default_color_mode === 'light'
          ? 'light'
          : themeRes?.default_color_mode === 'dark' || rawTheme === 'faka-dark'
            ? 'dark'
            : 'system';

      const nextTheme: ThemeSettingsForm = {
        theme: normalizedTheme,
        default_color_mode: normalizedMode,
        allow_buyer_dark_toggle: Boolean(themeRes?.allow_buyer_dark_toggle),
      };
      setThemeForm(nextTheme);
      setInitialThemeForm(nextTheme);

      if (emailRes) {
        const nextEmail: EmailSettingsForm = {
          enabled: Boolean(emailRes.enabled),
          host: emailRes.host || '',
          port: emailRes.port || 465,
          username: emailRes.username || '',
          password: '',
          from_email: emailRes.from_email || '',
          from_name: emailRes.from_name || '',
          tls_mode:
            emailRes.tls_mode === 'starttls' || emailRes.tls_mode === 'none'
              ? emailRes.tls_mode
              : 'ssl',
        };
        setEmailForm(nextEmail);
        setInitialEmailForm(nextEmail);
        setHasEmailPassword(Boolean(emailRes.has_password));
      }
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

  const announcementPreviewHtml = useMemo(
    () =>
      announcementMode === 'preview'
        ? renderSafeMarkdown(settings.announcement, { breaks: true })
        : '',
    [announcementMode, settings.announcement]
  );

  const themeDirty = useMemo(
    () => JSON.stringify(themeForm) !== JSON.stringify(initialThemeForm),
    [themeForm, initialThemeForm]
  );

  const emailDirty = useMemo(
    () => JSON.stringify(emailForm) !== JSON.stringify(initialEmailForm),
    [emailForm, initialEmailForm]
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
        seo_keywords: settings.seo_keywords.trim(),
        seo_description: settings.seo_description.trim(),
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

  const handleSaveEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (emailForm.enabled && !emailForm.host.trim()) {
      showToast('启用邮件发卡前请先填写 SMTP 服务器地址', 'error');
      return;
    }
    setSavingEmail(true);
    try {
      const payload = {
        enabled: emailForm.enabled,
        host: emailForm.host.trim(),
        port: Math.max(1, Number(emailForm.port) || 465),
        username: emailForm.username.trim(),
        password: emailForm.password.trim(),
        from_email: emailForm.from_email.trim(),
        from_name: emailForm.from_name.trim(),
        tls_mode: emailForm.tls_mode,
      };
      const updated = await apiRequest<EmailConfig>('/api/v1/admin/email', {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      const resetForm: EmailSettingsForm = {
        enabled: Boolean(updated?.enabled ?? payload.enabled),
        host: updated?.host ?? payload.host,
        port: updated?.port ?? payload.port,
        username: updated?.username ?? payload.username,
        password: '',
        from_email: updated?.from_email ?? payload.from_email,
        from_name: updated?.from_name ?? payload.from_name,
        tls_mode: updated?.tls_mode ?? payload.tls_mode,
      };
      setEmailForm(resetForm);
      setInitialEmailForm(resetForm);
      setHasEmailPassword(Boolean(updated?.has_password ?? (hasEmailPassword || Boolean(payload.password))));
      showToast('邮件发信配置已保存', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '保存邮件配置失败', 'error');
    } finally {
      setSavingEmail(false);
    }
  };

  const handleSendTestEmail = async () => {
    const to = testEmailTo.trim();
    if (!to || !to.includes('@')) {
      showToast('请输入有效的测试收件人邮箱', 'error');
      return;
    }
    setSendingTestEmail(true);
    try {
      await apiRequest('/api/v1/admin/email/test', {
        method: 'POST',
        body: JSON.stringify({ to }),
      });
      showToast(`测试邮件已发送至 ${to}`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '发送测试邮件失败', 'error');
    } finally {
      setSendingTestEmail(false);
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
        <SegmentedTabs
          ariaLabel="系统设置分类"
          value={activeTab}
          onChange={setActiveTab}
          options={SETTINGS_TABS.map((t) => ({ value: t.id, label: t.label }))}
        />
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

            <div className="divide-y divide-[var(--ui-border)]">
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
                    className="ui-input w-full h-[36px] !rounded-[10px] px-3 text-[13px]"
                    placeholder="Faka"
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
                    className="ui-input w-full h-[36px] !rounded-[10px] px-3 text-[13px]"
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
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="text-[12px]" style={{ color: 'var(--ui-fg-muted)' }}>
                      支持 Markdown 语法
                    </span>
                    <SegmentedTabs
                      size="sm"
                      ariaLabel="前台公告视图切换"
                      value={announcementMode}
                      onChange={setAnnouncementMode}
                      options={[
                        { value: 'edit', label: '编辑' },
                        { value: 'preview', label: '预览' },
                      ]}
                    />
                  </div>
                  {announcementMode === 'edit' ? (
                    <textarea
                      id="setting-announcement"
                      rows={4}
                      value={settings.announcement}
                      onChange={(e) => setSettings({ ...settings, announcement: e.target.value })}
                      className="ui-input ui-mono w-full !rounded-[10px] px-3 py-2 text-[12.5px] leading-relaxed resize-y"
                      placeholder={'全天 24 小时自动发卡，支付成功后自动展示卡密。\n支持 **加粗**、[链接](https://example.com) 与列表。'}
                    />
                  ) : announcementPreviewHtml ? (
                    <div
                      className="rounded-[10px] px-4 pt-3.5 pb-3"
                      style={{
                        backgroundColor: 'var(--ui-bg-subtle)',
                        border: '1px solid var(--ui-border)',
                        borderLeft: '3px solid var(--ui-accent)',
                      }}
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
                        dangerouslySetInnerHTML={{ __html: announcementPreviewHtml }}
                      />
                    </div>
                  ) : (
                    <div
                      className="rounded-[10px] px-3.5 py-4 text-[12.5px]"
                      style={{
                        backgroundColor: 'var(--ui-bg-subtle)',
                        border: '1px dashed var(--ui-border-strong)',
                        color: 'var(--ui-fg-muted)',
                      }}
                    >
                      暂无公告内容（留空时前台自动隐藏公告栏）
                    </div>
                  )}
                  <p className="text-[12px] mt-1.5" style={{ color: 'var(--ui-fg-muted)' }}>
                    支持加粗、斜体、链接、列表与换行；留空则自动隐藏前台顶部公告提示栏。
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
                    className="ui-input w-full h-[36px] !rounded-[10px] px-3 text-[13px]"
                    placeholder="support@example.com / Telegram @..."
                  />
                  <p className="text-[12px] mt-1.5" style={{ color: 'var(--ui-fg-muted)' }}>
                    展示在页脚与「联系客服」弹窗中，方便买家联系售后。
                  </p>
                </div>
              </div>

              <div
                className="grid grid-cols-1 sm:grid-cols-[180px_minmax(0,520px)] gap-2 sm:gap-6 items-start px-5 py-4"
                style={{ borderColor: 'var(--ui-border)' }}
              >
                <label
                  htmlFor="setting-seo-keywords"
                  className="text-[13px] font-medium sm:pt-2"
                  style={{ color: 'var(--ui-fg)' }}
                >
                  SEO 关键词
                </label>
                <div className="min-w-0">
                  <input
                    id="setting-seo-keywords"
                    type="text"
                    value={settings.seo_keywords}
                    onChange={(e) => setSettings({ ...settings, seo_keywords: e.target.value })}
                    className="ui-input w-full h-[36px] !rounded-[10px] px-3 text-[13px]"
                    placeholder="例如：自动发卡,数字商品,激活码商城（用英文逗号分隔）"
                  />
                  <p className="text-[12px] mt-1.5" style={{ color: 'var(--ui-fg-muted)' }}>
                    用于首页 <code className="ui-mono text-[11.5px]">&lt;meta name=&quot;keywords&quot;&gt;</code>；商品未单独填写关键词时默认沿用此项。
                  </p>
                </div>
              </div>

              <div
                className="grid grid-cols-1 sm:grid-cols-[180px_minmax(0,520px)] gap-2 sm:gap-6 items-start px-5 py-4"
                style={{ borderColor: 'var(--ui-border)' }}
              >
                <label
                  htmlFor="setting-seo-description"
                  className="text-[13px] font-medium sm:pt-2"
                  style={{ color: 'var(--ui-fg)' }}
                >
                  SEO 描述
                </label>
                <div className="min-w-0">
                  <textarea
                    id="setting-seo-description"
                    rows={3}
                    value={settings.seo_description}
                    onChange={(e) => setSettings({ ...settings, seo_description: e.target.value })}
                    className="ui-input w-full !rounded-[10px] px-3 py-2 text-[13px] resize-y"
                    placeholder="建议 50-160 字，概括站点主营商品与发货服务；留空时默认使用站点副标题"
                  />
                  <p className="text-[12px] mt-1.5" style={{ color: 'var(--ui-fg-muted)' }}>
                    用于首页 <code className="ui-mono text-[11.5px]">&lt;meta name=&quot;description&quot;&gt;</code> 与社交分享卡片摘要。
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

            <div className="divide-y divide-[var(--ui-border)]">
              <div
                className="grid grid-cols-1 sm:grid-cols-[180px_minmax(0,520px)] gap-2 sm:gap-6 items-start px-5 py-4"
                style={{ borderColor: 'var(--ui-border)' }}
              >
                <span className="text-[13px] font-medium sm:pt-2" style={{ color: 'var(--ui-fg)' }}>
                  商城布局主题
                </span>
                <div className="min-w-0">
                  <Select
                    ariaLabel="选择商城布局主题"
                    value={themeForm.theme}
                    onChange={(val) =>
                      setThemeForm({
                        ...themeForm,
                        theme: val === 'faka-minimal' ? 'faka-minimal' : 'faka-warm',
                      })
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
                <span className="text-[13px] font-medium sm:pt-2" style={{ color: 'var(--ui-fg)' }}>
                  默认明暗模式
                </span>
                <div className="min-w-0">
                  <SegmentedTabs
                    ariaLabel="选择默认明暗模式"
                    value={themeForm.default_color_mode}
                    onChange={(val) =>
                      setThemeForm({ ...themeForm, default_color_mode: val })
                    }
                    options={COLOR_MODE_OPTIONS}
                  />
                  <p className="text-[12px] mt-1.5 leading-relaxed" style={{ color: 'var(--ui-fg-muted)' }}>
                    两套布局均完整支持暖羊皮纸浅色与深炭夜色深色。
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

      {/* Tab 3: SMTP Email Delivery */}
      {activeTab === 'email' && (
        <TableCard>
          <form onSubmit={handleSaveEmail}>
            <div
              className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-4"
              style={{
                backgroundColor: 'var(--ui-bg-subtle)',
                borderBottom: '1px solid var(--ui-border)',
              }}
            >
              <div className="min-w-0">
                <h2 className="text-[14px] font-semibold" style={{ color: 'var(--ui-fg)' }}>
                  SMTP 邮件发信配置
                </h2>
                <p className="text-[12px] mt-0.5" style={{ color: 'var(--ui-fg-muted)' }}>
                  SMTP 授权码以 AES-256-GCM 加密托管，留空保存时自动保留已有密码。
                </p>
              </div>
              <SaveButton
                type="submit"
                dirty={emailDirty}
                saving={savingEmail}
                label="保存配置"
              />
            </div>

            <div className="divide-y divide-[var(--ui-border)]">
              <div
                className="grid grid-cols-1 sm:grid-cols-[180px_minmax(0,520px)] gap-2 sm:gap-6 items-start px-5 py-4"
                style={{ borderColor: 'var(--ui-border)' }}
              >
                <span className="text-[13px] font-medium sm:pt-0.5" style={{ color: 'var(--ui-fg)' }}>
                  启用邮件发卡
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-3">
                    <ToggleSwitch
                      checked={emailForm.enabled}
                      onChange={(v) => setEmailForm({ ...emailForm, enabled: v })}
                      label="启用邮件发卡"
                    />
                    <span className="text-[13px] font-medium" style={{ color: 'var(--ui-fg-secondary)' }}>
                      {emailForm.enabled ? '已启用' : '未启用'}
                    </span>
                  </div>
                  <p className="text-[12px] mt-1.5" style={{ color: 'var(--ui-fg-muted)' }}>
                    订单自动发货后，若买家填写了有效邮箱，自动将卡密发送至该邮箱。
                  </p>
                </div>
              </div>

              <div
                className="grid grid-cols-1 sm:grid-cols-[180px_minmax(0,520px)] gap-2 sm:gap-6 items-start px-5 py-4"
                style={{ borderColor: 'var(--ui-border)' }}
              >
                <label
                  htmlFor="smtp-host"
                  className="text-[13px] font-medium sm:pt-2"
                  style={{ color: 'var(--ui-fg)' }}
                >
                  SMTP 服务器
                </label>
                <div className="min-w-0">
                  <input
                    id="smtp-host"
                    type="text"
                    value={emailForm.host}
                    onChange={(e) => setEmailForm({ ...emailForm, host: e.target.value })}
                    className="ui-input ui-mono w-full h-[36px] !rounded-[10px] px-3 text-[13px]"
                    placeholder="smtp.qq.com / smtp.exmail.qq.com / smtp.gmail.com"
                  />
                </div>
              </div>

              <div
                className="grid grid-cols-1 sm:grid-cols-[180px_minmax(0,520px)] gap-2 sm:gap-6 items-start px-5 py-4"
                style={{ borderColor: 'var(--ui-border)' }}
              >
                <label
                  htmlFor="smtp-port"
                  className="text-[13px] font-medium sm:pt-2"
                  style={{ color: 'var(--ui-fg)' }}
                >
                  端口与加密
                </label>
                <div className="grid grid-cols-[120px_1fr] gap-2.5 min-w-0">
                  <input
                    id="smtp-port"
                    type="number"
                    min="1"
                    max="65535"
                    value={emailForm.port}
                    onChange={(e) =>
                      setEmailForm({ ...emailForm, port: Number(e.target.value) || 465 })
                    }
                    className="ui-input ui-mono ui-tabular w-full h-[36px] !rounded-[10px] px-3 text-[13px]"
                    placeholder="465"
                  />
                  <Select
                    ariaLabel="选择加密方式"
                    value={emailForm.tls_mode}
                    onChange={(val) => {
                      const mode = val as EmailSettingsForm['tls_mode'];
                      const suggestedPort =
                        mode === 'ssl' ? 465 : mode === 'starttls' ? 587 : 25;
                      setEmailForm((prev) => ({
                        ...prev,
                        tls_mode: mode,
                        port:
                          prev.port === 465 || prev.port === 587 || prev.port === 25
                            ? suggestedPort
                            : prev.port,
                      }));
                    }}
                    options={TLS_MODE_OPTIONS}
                    className="w-full"
                  />
                </div>
              </div>

              <div
                className="grid grid-cols-1 sm:grid-cols-[180px_minmax(0,520px)] gap-2 sm:gap-6 items-start px-5 py-4"
                style={{ borderColor: 'var(--ui-border)' }}
              >
                <label
                  htmlFor="smtp-username"
                  className="text-[13px] font-medium sm:pt-2"
                  style={{ color: 'var(--ui-fg)' }}
                >
                  发信账号
                </label>
                <input
                  id="smtp-username"
                  type="text"
                  autoComplete="off"
                  value={emailForm.username}
                  onChange={(e) => setEmailForm({ ...emailForm, username: e.target.value })}
                  className="ui-input ui-mono w-full h-[36px] !rounded-[10px] px-3 text-[13px]"
                  placeholder="noreply@example.com"
                />
              </div>

              <div
                className="grid grid-cols-1 sm:grid-cols-[180px_minmax(0,520px)] gap-2 sm:gap-6 items-start px-5 py-4"
                style={{ borderColor: 'var(--ui-border)' }}
              >
                <div className="sm:pt-2">
                  <label
                    htmlFor="smtp-password"
                    className="text-[13px] font-medium block"
                    style={{ color: 'var(--ui-fg)' }}
                  >
                    授权码 / 密码
                  </label>
                  {hasEmailPassword && (
                    <span
                      className="inline-flex items-center gap-1 text-[11.5px] mt-1"
                      style={{ color: 'var(--ui-success)' }}
                    >
                      <Shield className="w-3 h-3" />
                      已加密保存
                    </span>
                  )}
                </div>
                <input
                  id="smtp-password"
                  type="password"
                  autoComplete="new-password"
                  value={emailForm.password}
                  onChange={(e) => setEmailForm({ ...emailForm, password: e.target.value })}
                  className="ui-input ui-mono w-full h-[36px] !rounded-[10px] px-3 text-[13px]"
                  placeholder={
                    hasEmailPassword
                      ? '已加密保存，留空则保持不变'
                      : '输入 SMTP 授权码或密码'
                  }
                />
              </div>

              <div
                className="grid grid-cols-1 sm:grid-cols-[180px_minmax(0,520px)] gap-2 sm:gap-6 items-start px-5 py-4"
                style={{ borderColor: 'var(--ui-border)' }}
              >
                <label
                  htmlFor="smtp-from-name"
                  className="text-[13px] font-medium sm:pt-2"
                  style={{ color: 'var(--ui-fg)' }}
                >
                  发件人名称
                </label>
                <input
                  id="smtp-from-name"
                  type="text"
                  value={emailForm.from_name}
                  onChange={(e) => setEmailForm({ ...emailForm, from_name: e.target.value })}
                  className="ui-input w-full h-[36px] !rounded-[10px] px-3 text-[13px]"
                  placeholder="选填，留空默认使用站点名称"
                />
              </div>

              <div
                className="grid grid-cols-1 sm:grid-cols-[180px_minmax(0,520px)] gap-2 sm:gap-6 items-start px-5 py-4"
                style={{ borderColor: 'var(--ui-border)' }}
              >
                <label
                  htmlFor="smtp-from-email"
                  className="text-[13px] font-medium sm:pt-2"
                  style={{ color: 'var(--ui-fg)' }}
                >
                  发件人邮箱
                </label>
                <input
                  id="smtp-from-email"
                  type="email"
                  value={emailForm.from_email}
                  onChange={(e) => setEmailForm({ ...emailForm, from_email: e.target.value })}
                  className="ui-input ui-mono w-full h-[36px] !rounded-[10px] px-3 text-[13px]"
                  placeholder="选填，留空默认与发信账号一致"
                />
              </div>

              <div
                className="grid grid-cols-1 sm:grid-cols-[180px_minmax(0,520px)] gap-2 sm:gap-6 items-start px-5 py-4"
                style={{ borderColor: 'var(--ui-border)' }}
              >
                <label
                  htmlFor="smtp-test-to"
                  className="text-[13px] font-medium sm:pt-2"
                  style={{ color: 'var(--ui-fg)' }}
                >
                  发送测试邮件
                </label>
                <div className="min-w-0">
                  <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                    <input
                      id="smtp-test-to"
                      type="email"
                      value={testEmailTo}
                      onChange={(e) => setTestEmailTo(e.target.value)}
                      className="ui-input ui-mono flex-1 min-w-[200px] h-[36px] !rounded-[10px] px-3 text-[13px]"
                      placeholder="输入接收测试邮件的邮箱"
                    />
                    <button
                      type="button"
                      disabled={sendingTestEmail}
                      onClick={handleSendTestEmail}
                      className="inline-flex items-center justify-center gap-1.5 h-[36px] px-3.5 rounded-[10px] text-[13px] font-medium shrink-0 transition-colors cursor-pointer disabled:opacity-50 hover:bg-[var(--ui-surface-hover)]"
                      style={{
                        border: '1px solid var(--ui-border-strong)',
                        backgroundColor: 'var(--ui-surface)',
                        color: 'var(--ui-fg)',
                      }}
                    >
                      {sendingTestEmail ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Send className="w-3.5 h-3.5" />
                      )}
                      {sendingTestEmail ? '发送中…' : '发送测试'}
                    </button>
                  </div>
                  <p className="text-[12px] mt-1.5" style={{ color: 'var(--ui-fg-muted)' }}>
                    请先点击右上角「保存配置」，再发送测试邮件以验证 SMTP 连通性。
                  </p>
                </div>
              </div>
            </div>
          </form>
        </TableCard>
      )}

      {/* Tab 4: Admin Password */}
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

            <div className="divide-y divide-[var(--ui-border)]">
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
                  className="ui-input w-full h-[36px] !rounded-[10px] px-3 text-[13px]"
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
                    className="ui-input w-full h-[36px] !rounded-[10px] px-3 text-[13px]"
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
                  className="ui-input w-full h-[36px] !rounded-[10px] px-3 text-[13px]"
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
              className="inline-flex items-center justify-center gap-1.5 h-[36px] px-4 rounded-[10px] text-[13px] font-medium shrink-0 transition-opacity hover:opacity-90 cursor-pointer disabled:opacity-50"
              style={{
                backgroundColor: 'var(--ui-primary)',
                color: 'var(--ui-fg-on-primary)',
              }}
            >
              <Download className="w-3.5 h-3.5" />
              {downloadingBackup ? '正在打包备份…' : '下载 SQLite 备份'}
            </button>
          </div>

          <div className="divide-y divide-[var(--ui-border)]">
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
