import React, { useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { Check, Copy, Mail, Moon, Search, Sun, X } from 'lucide-react';
import { BrandLogo } from '../../components/ui/BrandLogo';
import { useToast } from '../../components/ui/Toast';
import { useStore } from '../StoreContext';

interface StoreLayoutProps {
  children: React.ReactNode;
}

export const StoreLayout: React.FC<StoreLayoutProps> = ({ children }) => {
  const { siteConfig, colorMode, allowDarkToggle, toggleColorMode } = useStore();
  const { showToast } = useToast();
  const [contactOpen, setContactOpen] = useState(false);
  const [copiedContact, setCopiedContact] = useState(false);

  const siteName = siteConfig?.site_name || '大灰发卡';
  const contactInfo = (siteConfig?.contact_info || '').trim();

  const handleCopyContact = async () => {
    if (!contactInfo) return;
    try {
      await navigator.clipboard.writeText(contactInfo);
      setCopiedContact(true);
      showToast('联系方式已复制', 'success');
      window.setTimeout(() => setCopiedContact(false), 1800);
    } catch {
      showToast('复制失败，请手动选中复制', 'error');
    }
  };

  return (
    <div
      className="min-h-screen flex flex-col"
      style={{ backgroundColor: 'var(--ui-bg)', color: 'var(--ui-fg)' }}
    >
      {/* Sticky Top Header — strictly max-w-[1160px] */}
      <header
        className="sticky top-0 z-40 h-16 backdrop-blur-sm"
        style={{
          backgroundColor: 'var(--ui-surface-overlay)',
          borderBottom: '1px solid var(--ui-border)',
        }}
      >
        <div className="max-w-[1160px] h-full mx-auto px-4 sm:px-8 flex items-center justify-between gap-3">
          <div className="flex items-center min-w-0">
            <Link
              to="/"
              className="shrink-0 focus:outline-none rounded-[10px]"
              aria-label={siteName}
            >
              <BrandLogo name={siteName} size="md" />
            </Link>

            <nav
              className="hidden sm:flex items-center gap-1 ml-10"
              aria-label="主导航"
            >
              <NavLink
                to="/"
                end
                className="px-3.5 py-1.5 rounded-[10px] text-[14px] font-medium transition-colors"
                style={({ isActive }) => ({
                  color: isActive ? 'var(--ui-fg)' : 'var(--ui-fg-secondary)',
                  backgroundColor: isActive ? 'var(--ui-bg-subtle)' : 'transparent',
                })}
              >
                全部商品
              </NavLink>
              <NavLink
                to="/query"
                className="px-3.5 py-1.5 rounded-[10px] text-[14px] font-medium transition-colors"
                style={({ isActive }) => ({
                  color: isActive ? 'var(--ui-fg)' : 'var(--ui-fg-secondary)',
                  backgroundColor: isActive ? 'var(--ui-bg-subtle)' : 'transparent',
                })}
              >
                订单查询
              </NavLink>
            </nav>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Mobile quick link to order lookup */}
            <NavLink
              to="/query"
              className="sm:hidden inline-flex items-center gap-1.5 h-9 px-3 rounded-[10px] text-[13px] font-medium transition-colors"
              style={({ isActive }) => ({
                backgroundColor: isActive ? 'var(--ui-primary)' : 'var(--ui-surface)',
                color: isActive ? 'var(--ui-fg-on-primary)' : 'var(--ui-fg-secondary)',
                border: '1px solid var(--ui-border-strong)',
              })}
            >
              <Search className="w-3.5 h-3.5" />
              <span>查单</span>
            </NavLink>

            {contactInfo && (
              <button
                type="button"
                onClick={() => setContactOpen(true)}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-[10px] text-[13px] font-medium transition-colors cursor-pointer"
                style={{
                  backgroundColor: 'var(--ui-surface)',
                  color: 'var(--ui-fg-secondary)',
                  border: '1px solid var(--ui-border-strong)',
                }}
              >
                <Mail className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">联系支持</span>
              </button>
            )}

            {allowDarkToggle && (
              <button
                type="button"
                onClick={toggleColorMode}
                className="inline-flex items-center justify-center w-9 h-9 rounded-full transition-colors cursor-pointer"
                style={{
                  backgroundColor: 'var(--ui-surface)',
                  color: 'var(--ui-fg-secondary)',
                  border: '1px solid var(--ui-border-strong)',
                }}
                aria-label={colorMode === 'dark' ? '切换至浅色模式' : '切换至深色模式'}
                title={colorMode === 'dark' ? '切换至浅色模式' : '切换至深色模式'}
              >
                {colorMode === 'dark' ? (
                  <Sun className="w-4 h-4" />
                ) : (
                  <Moon className="w-4 h-4" />
                )}
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content Container — strictly max-w-[1160px] */}
      <main className="flex-1 w-full max-w-[1160px] mx-auto px-4 sm:px-8 pt-6 sm:pt-10 pb-16">
        {children}
      </main>

      {/* Minimal Footer */}
      <footer
        className="w-full"
        style={{ borderTop: '1px solid var(--ui-border)' }}
      >
        <div className="max-w-[1160px] mx-auto px-4 sm:px-8 py-8 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <BrandLogo name={siteName} size="sm" />
            <span className="text-[12.5px]" style={{ color: 'var(--ui-fg-muted)' }}>
              · 24 小时自动发货，支付完成即刻交付卡密
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-[13px]" style={{ color: 'var(--ui-fg-muted)' }}>
            <Link to="/" className="hover:underline underline-offset-4">
              全部商品
            </Link>
            <Link to="/query" className="hover:underline underline-offset-4">
              订单查询
            </Link>
            {contactInfo && (
              <button
                type="button"
                onClick={() => setContactOpen(true)}
                className="hover:underline underline-offset-4 cursor-pointer"
              >
                联系支持
              </button>
            )}
            <Link to="/admin" className="hover:underline underline-offset-4 opacity-75">
              管理入口
            </Link>
          </div>
        </div>
      </footer>

      {/* Contact Support Modal */}
      {contactOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ backgroundColor: 'rgba(20, 20, 19, 0.45)' }}
          onClick={() => setContactOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="contact-modal-title"
        >
          <div
            className="w-full max-w-[420px] rounded-[24px] p-6"
            style={{
              backgroundColor: 'var(--ui-surface)',
              border: '1px solid var(--ui-border-strong)',
              boxShadow: 'var(--ui-shadow-lg)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2
                  id="contact-modal-title"
                  className="ui-serif text-[22px] font-semibold"
                  style={{ color: 'var(--ui-fg)' }}
                >
                  联系支持
                </h2>
                <p className="mt-1 text-[13.5px]" style={{ color: 'var(--ui-fg-muted)' }}>
                  如遇支付未到账或卡密使用问题，请附带订单号联系我们。
                </p>
              </div>
              <button
                type="button"
                onClick={() => setContactOpen(false)}
                className="p-1.5 rounded-[10px] transition-colors cursor-pointer"
                style={{ color: 'var(--ui-fg-muted)', backgroundColor: 'var(--ui-bg-subtle)' }}
                aria-label="关闭弹窗"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div
              className="mt-5 flex items-center justify-between gap-3 rounded-[14px] p-3.5"
              style={{
                backgroundColor: 'var(--ui-bg)',
                border: '1px solid var(--ui-border-strong)',
              }}
            >
              <div className="min-w-0">
                <div className="text-[12px]" style={{ color: 'var(--ui-fg-muted)' }}>
                  官方联系方式
                </div>
                <div
                  className="ui-mono text-[14px] mt-0.5 break-all"
                  style={{ color: 'var(--ui-fg)' }}
                >
                  {contactInfo}
                </div>
              </div>
              <button
                type="button"
                onClick={handleCopyContact}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-[10px] text-[13px] font-medium shrink-0 cursor-pointer"
                style={{
                  backgroundColor: 'var(--ui-primary)',
                  color: 'var(--ui-fg-on-primary)',
                }}
              >
                {copiedContact ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedContact ? '已复制' : '复制'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
