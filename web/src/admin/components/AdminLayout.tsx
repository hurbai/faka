import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Package,
  FolderTree,
  KeyRound,
  Image as ImageIcon,
  ReceiptText,
  CreditCard,
  ShieldCheck,
  Settings,
  PanelLeftClose,
  PanelLeftOpen,
  Menu,
  X,
  Sun,
  Moon,
  LogOut,
  ExternalLink,
  RefreshCw,
} from 'lucide-react';
import { BrandLogo } from '../../components/ui/BrandLogo';
import { apiRequest, ApiError } from '../../lib/api';
import type { AdminProfile } from '../../types/api';
import { useToast } from '../../components/ui/Toast';

/* ---------- Admin Auth Context ---------- */
interface AdminAuthContextValue {
  profile: AdminProfile | null;
  refreshProfile: () => Promise<void>;
}

const AdminAuthContext = createContext<AdminAuthContextValue>({
  profile: null,
  refreshProfile: async () => {},
});

export const useAdminAuth = () => useContext(AdminAuthContext);

/* ---------- STRICT <= 4 Chinese Char Navigation Groups ---------- */
interface NavItem {
  to: string;
  label: string; // STRICT <= 4 chars
  icon: React.ComponentType<{ className?: string }>;
  end?: boolean;
}

interface NavGroup {
  title: string; // STRICT <= 4 chars
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    title: '运营概览',
    items: [{ to: '/admin', label: '数据总览', icon: LayoutDashboard, end: true }],
  },
  {
    title: '商品库存',
    items: [
      { to: '/admin/products', label: '商品管理', icon: Package },
      { to: '/admin/categories', label: '分类管理', icon: FolderTree },
      { to: '/admin/cards', label: '卡密库存', icon: KeyRound },
      { to: '/admin/images', label: '图片管理', icon: ImageIcon },
    ],
  },
  {
    title: '交易支付',
    items: [
      { to: '/admin/orders', label: '订单流水', icon: ReceiptText },
      { to: '/admin/payments', label: '支付配置', icon: CreditCard },
    ],
  },
  {
    title: '安全系统',
    items: [
      { to: '/admin/audit-logs', label: '审计日志', icon: ShieldCheck },
      { to: '/admin/settings', label: '系统设置', icon: Settings },
    ],
  },
];

function findBreadcrumb(pathname: string): { group: string; page: string } {
  for (const g of NAV_GROUPS) {
    for (const item of g.items) {
      if (item.end ? pathname === item.to || pathname === `${item.to}/` : pathname.startsWith(item.to)) {
        return { group: g.title, page: item.label };
      }
    }
  }
  return { group: '运营概览', page: '数据总览' };
}

export const AdminLayout: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { showToast } = useToast();

  const [profile, setProfile] = useState<AdminProfile | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [refreshSpin, setRefreshSpin] = useState(false);
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem('faka_admin_theme') === 'dark';
    } catch {
      return false;
    }
  });

  // Apply pure Faka UI light (#FAF9F5) or dark (#1C1B18) without storefront preset interference
  useEffect(() => {
    const root = document.documentElement;
    const prevPreset = root.getAttribute('data-ui-preset');
    const prevTheme = root.getAttribute('data-theme');
    const nextMode = isDark ? 'dark' : 'light';
    root.removeAttribute('data-ui-preset');
    root.setAttribute('data-theme', nextMode);
    root.style.colorScheme = nextMode;
    root.classList.toggle('dark', isDark);
    try {
      localStorage.setItem('faka_admin_theme', nextMode);
    } catch {
      // ignore storage errors
    }
    return () => {
      if (prevPreset) {
        root.setAttribute('data-ui-preset', prevPreset);
      }
      if (prevTheme) {
        root.setAttribute('data-theme', prevTheme);
      }
    };
  }, [isDark]);

  const refreshProfile = useCallback(async () => {
    try {
      const me = await apiRequest<AdminProfile>('/api/v1/admin/me');
      setProfile(me);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        navigate('/admin/login', { replace: true });
      } else {
        navigate('/admin/login', { replace: true });
      }
    } finally {
      setAuthLoading(false);
    }
  }, [navigate]);

  useEffect(() => {
    refreshProfile();
  }, [refreshProfile]);

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  const handleRefreshPage = () => {
    setRefreshKey((k) => k + 1);
    setRefreshSpin(true);
    window.setTimeout(() => setRefreshSpin(false), 500);
  };

  const handleLogout = async () => {
    try {
      await apiRequest('/api/v1/admin/logout', { method: 'POST' });
    } catch {
      // still redirect
    }
    showToast('已退出登录', 'info');
    navigate('/admin/login', { replace: true });
  };

  if (authLoading) {
    return (
      <div
        className="w-full min-h-screen flex items-center justify-center text-[13.5px]"
        style={{ backgroundColor: 'var(--ui-bg)', color: 'var(--ui-fg-muted)' }}
      >
        正在校验管理员会话…
      </div>
    );
  }

  if (!profile) {
    return null;
  }

  const crumb = findBreadcrumb(location.pathname);
  const avatarChar = (profile.username || 'A').slice(0, 1).toUpperCase();

  const renderSidebarContent = (isMobileDrawer: boolean) => {
    const isNarrow = !isMobileDrawer && collapsed;
    return (
      <div className="flex flex-col h-full">
        {/* Segment 1: Brand header + collapse toggle (no bottom border) */}
        <div
          className={`pt-5 pb-3 flex items-center ${
            isNarrow ? 'px-3 justify-center' : 'px-4 justify-between'
          }`}
        >
          {!isNarrow && <BrandLogo name="Faka" size="sm" />}
          {isMobileDrawer ? (
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="w-7 h-7 rounded-[8px] flex items-center justify-center transition-colors cursor-pointer"
              style={{ color: 'var(--ui-fg-muted)' }}
              aria-label="关闭菜单"
            >
              <X className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setCollapsed((c) => !c)}
              className="w-7 h-7 rounded-[8px] flex items-center justify-center transition-colors cursor-pointer"
              style={{ color: 'var(--ui-fg-muted)' }}
              title={isNarrow ? '展开侧栏' : '收起侧栏'}
              aria-label={isNarrow ? '展开侧栏' : '收起侧栏'}
            >
              {isNarrow ? (
                <PanelLeftOpen className="w-4 h-4" />
              ) : (
                <PanelLeftClose className="w-4 h-4" />
              )}
            </button>
          )}
        </div>

        {/* Segment 2: Main business nav groups (STRICT <= 4 chars) */}
        <nav className="flex-1 px-3 pt-2 pb-4 space-y-5 overflow-y-auto no-scrollbar" aria-label="后台导航">
          {NAV_GROUPS.map((group) => (
            <div key={group.title}>
              {!isNarrow && (
                <div
                  className="px-2.5 mb-1.5 text-[11px] font-medium select-none tracking-wide"
                  style={{ color: 'var(--ui-fg-faint)' }}
                >
                  {group.title}
                </div>
              )}
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.end}
                      title={isNarrow ? item.label : undefined}
                      className={({ isActive }) =>
                        `flex items-center h-[34px] rounded-[8px] transition-colors hover:bg-[var(--ui-sidebar-hover)] ${
                          isNarrow ? 'justify-center px-0' : 'px-2.5 gap-2.5'
                        } ${isActive ? 'font-medium' : 'font-normal'}`
                      }
                      style={({ isActive }) => ({
                        backgroundColor: isActive ? 'var(--ui-sidebar-active)' : undefined,
                        color: isActive ? 'var(--ui-fg)' : 'var(--ui-fg-secondary)',
                      })}
                    >
                      <Icon className="w-[15px] h-[15px] shrink-0" />
                      {!isNarrow && <span className="text-[13.5px] whitespace-nowrap">{item.label}</span>}
                    </NavLink>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Segment 4: Sole bottom divider + minimal account bar */}
        <div
          className={`shrink-0 py-3 flex items-center ${
            isNarrow ? 'px-2 justify-center' : 'px-3.5 justify-between gap-2'
          }`}
          style={{ borderTop: '1px solid var(--ui-border)' }}
        >
          {!isNarrow && (
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className="w-[30px] h-[30px] rounded-full flex items-center justify-center text-[12.5px] font-semibold shrink-0"
                style={{
                  backgroundColor: 'var(--ui-sidebar-active)',
                  color: 'var(--ui-fg)',
                }}
              >
                {avatarChar}
              </span>
              <span className="text-[13.5px] font-medium truncate" style={{ color: 'var(--ui-fg)' }}>
                {profile.username}
              </span>
            </div>
          )}
          <button
            type="button"
            onClick={handleLogout}
            className="w-7 h-7 rounded-[8px] flex items-center justify-center transition-colors shrink-0 cursor-pointer hover:bg-[var(--ui-sidebar-hover)]"
            style={{ color: 'var(--ui-fg-muted)' }}
            title="退出登录"
            aria-label="退出登录"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <AdminAuthContext.Provider value={{ profile, refreshProfile }}>
      <div
        className="w-full h-screen overflow-hidden flex"
        data-ui-density="compact"
        style={{ backgroundColor: 'var(--ui-bg)', color: 'var(--ui-fg)' }}
      >
        {/* Desktop Fixed Full-Height Left Sidebar */}
        <aside
          className={`hidden md:flex md:flex-col h-full shrink-0 transition-[width] duration-200 ${
            collapsed ? 'w-[68px]' : 'w-[236px]'
          }`}
          style={{
            backgroundColor: 'var(--ui-sidebar-bg)',
            borderRight: '1px solid var(--ui-border)',
          }}
        >
          {renderSidebarContent(false)}
        </aside>

        {/* Mobile Slide-Over Sidebar Drawer */}
        {mobileOpen && (
          <div className="fixed inset-0 z-50 md:hidden flex">
            <div
              className="fixed inset-0 bg-black/40 backdrop-blur-[1px]"
              onClick={() => setMobileOpen(false)}
              aria-hidden="true"
            />
            <aside
              className="relative z-10 w-[248px] max-w-[82vw] h-full flex flex-col"
              style={{
                backgroundColor: 'var(--ui-sidebar-bg)',
                borderRight: '1px solid var(--ui-border)',
                boxShadow: 'var(--ui-shadow-lg)',
              }}
            >
              {renderSidebarContent(true)}
            </aside>
          </div>
        )}

        {/* Right Full-Width Workspace with Pinned Top Navigation Bar */}
        <div className="flex-1 min-w-0 h-full flex flex-col overflow-hidden">
          {/* Sleek Pinned Topbar (Desktop & Mobile) */}
          <header
            className="shrink-0 z-30 h-[56px] w-full flex items-center justify-between gap-4 px-5 sm:px-8 backdrop-blur-sm"
            style={{
              backgroundColor: 'var(--ui-surface-overlay)',
              borderBottom: '1px solid var(--ui-border)',
            }}
          >
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                className="md:hidden w-8 h-8 rounded-[8px] flex items-center justify-center shrink-0 cursor-pointer hover:bg-[var(--ui-sidebar-hover)] transition-colors"
                style={{ color: 'var(--ui-fg)' }}
                aria-label="打开菜单"
              >
                <Menu className="w-4 h-4" />
              </button>
              <nav aria-label="当前位置" className="flex items-center gap-2 text-[13px] min-w-0 truncate">
                <span className="truncate" style={{ color: 'var(--ui-fg-muted)' }}>
                  {crumb.group}
                </span>
                <span style={{ color: 'var(--ui-fg-faint)' }}>/</span>
                <span className="font-semibold truncate" style={{ color: 'var(--ui-fg)' }}>
                  {crumb.page}
                </span>
              </nav>
            </div>

            <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
              <button
                type="button"
                onClick={handleRefreshPage}
                className="w-9 h-9 rounded-[10px] flex items-center justify-center transition-all duration-150 cursor-pointer hover:bg-[var(--ui-sidebar-hover)] active:scale-[0.96] text-[var(--ui-fg-secondary)] hover:text-[var(--ui-fg)]"
                title="刷新当前页"
                aria-label="刷新当前页"
              >
                <RefreshCw
                  className={`w-[17px] h-[17px] ${refreshSpin ? 'animate-spin' : ''}`}
                  strokeWidth={1.75}
                />
              </button>
              <button
                type="button"
                onClick={() => setIsDark((d) => !d)}
                className="w-9 h-9 rounded-[10px] flex items-center justify-center transition-all duration-150 cursor-pointer hover:bg-[var(--ui-sidebar-hover)] active:scale-[0.96] text-[var(--ui-fg-secondary)] hover:text-[var(--ui-fg)]"
                title={isDark ? '切换浅色模式' : '切换深色模式'}
                aria-label={isDark ? '切换浅色模式' : '切换深色模式'}
              >
                {isDark ? (
                  <Sun className="w-[17px] h-[17px]" strokeWidth={1.75} />
                ) : (
                  <Moon className="w-[17px] h-[17px]" strokeWidth={1.75} />
                )}
              </button>
              <a
                href="/"
                target="_blank"
                rel="noreferrer"
                className="w-9 h-9 rounded-[10px] flex items-center justify-center transition-all duration-150 hover:bg-[var(--ui-sidebar-hover)] active:scale-[0.96] text-[var(--ui-fg-secondary)] hover:text-[var(--ui-fg)]"
                title="打开前台商城"
                aria-label="打开前台商城"
              >
                <ExternalLink className="w-[17px] h-[17px]" strokeWidth={1.75} />
              </a>
            </div>
          </header>

          {/* Independently Scrollable Full-Width Workspace Content */}
          <main className="flex-1 w-full min-w-0 overflow-y-auto overflow-x-clip [scrollbar-gutter:stable]">
            <div key={refreshKey} className="w-full px-5 sm:px-8 py-6 sm:py-8">
              <Outlet />
            </div>
          </main>
        </div>
      </div>
    </AdminAuthContext.Provider>
  );
};
