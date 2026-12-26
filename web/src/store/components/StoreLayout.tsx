import React, { useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { Check, Copy, Headset, Moon, Search, Sun } from 'lucide-react';
import { copyToClipboard } from '../../lib/api';
import { BrandLogo, Modal, useToast } from '../../components/ui';
import { useStore } from '../StoreContext';

interface StoreLayoutProps {
  children: React.ReactNode;
}

export const StoreLayout: React.FC<StoreLayoutProps> = ({ children }) => {
  const { siteConfig, colorMode, allowDarkToggle, toggleColorMode } = useStore();
  const { showToast } = useToast();
  const [contactOpen, setContactOpen] = useState(false);
  const [copiedContact, setCopiedContact] = useState(false);

  const siteName = siteConfig?.site_name || 'Faka';
  const contactInfo = (siteConfig?.contact_info || '').trim();

  const handleCopyContact = async () => {
    if (!contactInfo) return;
    const ok = await copyToClipboard(contactInfo);
    if (ok) {
      setCopiedContact(true);
      showToast('联系方式已复制', 'success');
      window.setTimeout(() => setCopiedContact(false), 1800);
    } else {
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
                首页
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
              className="sm:hidden inline-flex items-center gap-1.5 h-9 px-2.5 rounded-[10px] text-[13px] leading-none font-medium whitespace-nowrap transition-colors"
              style={({ isActive }) => ({
                backgroundColor: isActive ? 'var(--ui-primary)' : 'var(--ui-surface)',
                color: isActive ? 'var(--ui-fg-on-primary)' : 'var(--ui-fg-secondary)',
                border: '1px solid var(--ui-border-strong)',
              })}
            >
              <Search className="w-3.5 h-3.5 shrink-0" />
              <span>订单查询</span>
            </NavLink>

            {contactInfo && (
              <button
                type="button"
                onClick={() => setContactOpen(true)}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-[10px] text-[13px] leading-none font-medium transition-colors cursor-pointer"
                style={{
                  backgroundColor: 'var(--ui-surface)',
                  color: 'var(--ui-fg-secondary)',
                  border: '1px solid var(--ui-border-strong)',
                }}
              >
                <Headset className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline">联系客服</span>
              </button>
            )}

            {allowDarkToggle && (
              <button
                type="button"
                onClick={toggleColorMode}
                className="inline-flex items-center justify-center w-9 h-9 rounded-[10px] transition-colors cursor-pointer"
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
        <div
          className="max-w-[1160px] mx-auto px-4 sm:px-8 pt-7 sm:py-8 flex flex-col items-center text-center sm:flex-row sm:items-center sm:justify-between sm:text-left gap-4"
          style={{ paddingBottom: 'max(1.75rem, env(safe-area-inset-bottom))' }}
        >
          <div className="flex flex-col sm:flex-row items-center gap-1.5 sm:gap-2.5">
            <BrandLogo name={siteName} size="sm" />
            <span
              className="hidden sm:inline text-[12px] select-none"
              style={{ color: 'var(--ui-border-strong)' }}
              aria-hidden="true"
            >
              ·
            </span>
            <span className="text-[12.5px] leading-relaxed" style={{ color: 'var(--ui-fg-muted)' }}>
              24 小时自动发货，支付完成即刻交付卡密
            </span>
          </div>

          <nav
            aria-label="页脚导航"
            className="flex flex-wrap items-center justify-center sm:justify-end gap-x-1 gap-y-1 text-[13px]"
            style={{ color: 'var(--ui-fg-muted)' }}
          >
            <Link
              to="/"
              className="px-2 py-1 rounded-[8px] transition-colors hover:text-[var(--ui-fg)]"
            >
              首页
            </Link>
            <span className="text-[11px] select-none opacity-45" aria-hidden="true">
              ·
            </span>
            <Link
              to="/query"
              className="px-2 py-1 rounded-[8px] transition-colors hover:text-[var(--ui-fg)]"
            >
              订单查询
            </Link>
            {contactInfo && (
              <>
                <span className="text-[11px] select-none opacity-45" aria-hidden="true">
                  ·
                </span>
                <button
                  type="button"
                  onClick={() => setContactOpen(true)}
                  className="px-2 py-1 rounded-[8px] transition-colors hover:text-[var(--ui-fg)] cursor-pointer"
                >
                  联系客服
                </button>
              </>
            )}
          </nav>
        </div>
      </footer>

      {/* Contact Support Modal (Shared Faka UI Portal Modal) */}
      <Modal
        open={contactOpen}
        onClose={() => setContactOpen(false)}
        title="联系客服"
        subtitle="如遇支付未到账或卡密使用问题，请附带订单号联系我们。"
        width={420}
      >
        <div
          className="flex items-center justify-between gap-3 rounded-[14px] p-3.5"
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
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-[10px] text-[13px] leading-none font-medium shrink-0 cursor-pointer"
            style={{
              backgroundColor: 'var(--ui-primary)',
              color: 'var(--ui-fg-on-primary)',
            }}
          >
            {copiedContact ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedContact ? '已复制' : '复制'}</span>
          </button>
        </div>
      </Modal>
    </div>
  );
};
