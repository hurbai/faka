import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate, Link } from 'react-router-dom';
import {
  LayoutDashboard,
  Package,
  FolderTree,
  KeyRound,
  ReceiptText,
  Palette,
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
  AlertTriangle,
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
    ],
  },
  {
    title: '交易流水',
    items: [{ to: '/admin/orders', label: '订单流水', icon: ReceiptText }],
  },
  {
    title: '外观支付',
    items: [
      { to: '/admin/theme', label: '主题外观', icon: Palette },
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
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem('faka_admin_theme') === 'dark';
    } catch {
      return false;
    }
  });

  // Apply pure Dahui-UI light (#FAF9F5) or dark (#1C1B18) without storefront preset interference
  useEffect(() => {
    const root = document.documentElement;
    const prevPreset = root.getAttribute('data-ui-preset');
    root.removeAttribute('data-ui-preset');
    root.classList.toggle('dark', isDark);
    try {
      localStorage.setItem('faka_admin_theme', isDark ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
    return () => {
      if (prevPreset) {
        root.setAttribute('data-ui-preset', prevPreset);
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
          {!isNarrow && <BrandLogo name="大灰发卡" size="sm" />}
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
        <nav className="px-3 pt-2 space-y-4 overflow-y-auto no-scrollbar" aria-label="后台导航">
          {NAV_GROUPS.map((group) => (
            <div key={group.title}>
              {!isNarrow && (
                <div
                  className="px-2.5 mb-1.5 text-[12px] font-medium select-none"
                  style={{ color: 'var(--ui-fg-muted)' }}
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
                        `flex items-center h-[38px] rounded-[10px] transition-colors ${
                          isNarrow ? 'justify-center px-0' : 'px-2.5 gap-3'
                        } ${isActive ? 'font-semibold' : 'font-normal'}`
                      }
                      style={({ isActive }) => ({
                        backgroundColor: isActive ? 'var(--ui-sidebar-active)' : 'transparent',
                        color: isActive ? 'var(--ui-fg)' : 'var(--ui-fg-secondary)',
                      })}
                    >
                      <Icon className="w-[17px] h-[17px] shrink-0" />
                      {!isNarrow && <span className="text-[13.5px] whitespace-nowrap">{item.label}</span>}
                    </NavLink>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Segment 3: Flexible spacer */}
        <div className="flex-1 min-h-[20px]" />

        {/* Segment 4: Bottom quick entry */}
        <div className="px-3 pb-3">
          <a
            href="/"
            target="_blank"
            rel="noopener noreferrer"
            title={isNarrow ? '访问前台' : undefined}
            className={`flex items-center h-[36px] rounded-[10px] transition-colors ${
              isNarrow ? 'justify-center px-0' : 'px-2.5 justify-between'
            }`}
            style={{ color: 'var(--ui-fg-secondary)' }}
          >
            <span className="inline-flex items-center gap-2.5">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: 'var(--ui-success)' }}
              />
              {!isNarrow && <span className="text-[13px]">访问前台</span>}
            </span>
            {!isNarrow && <ExternalLink className="w-3.5 h-3.5 opacity-60" />}
          </a>
        </div>

        {/* Segment 5: Sole bottom divider + minimal account bar */}
        <div
          className={`py-3 flex items-center ${
            isNarrow ? 'px-2 justify-center' : 'px-3.5 justify-between'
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
            className="w-7 h-7 rounded-[8px] flex items-center justify-center transition-colors shrink-0 cursor-pointer"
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
        className="w-full min-h-screen flex"
        data-ui-density="compact"
        style={{ backgroundColor: 'var(--ui-bg)', color: 'var(--ui-fg)' }}
      >
        {/* Desktop Fixed Full-Height Left Sidebar */}
        <aside
          className={`hidden md:flex flex-col sticky top-0 h-screen shrink-0 transition-[width] duration-200 ${
            collapsed ? 'w-[68px]' : 'w-[232px]'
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

        {/* Right Full-Width Fluid Workspace */}
        <div className="flex-1 min-w-0 flex flex-col min-h-screen">
          {/* Minimal Sticky Topbar */}
          <header
            className="h-[56px] sticky top-0 z-20 px-4 sm:px-6 lg:px-9 flex items-center justify-between gap-3 backdrop-blur-sm"
            style={{
              backgroundColor: 'var(--ui-surface-overlay)',
              borderBottom: '1px solid var(--ui-border)',
            }}
          >
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                className="md:hidden w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0 cursor-pointer"
                style={{
                  border: '1px solid var(--ui-border-strong)',
                  backgroundColor: 'var(--ui-surface)',
                  color: 'var(--ui-fg)',
                }}
                aria-label="打开菜单"
              >
                <Menu className="w-4 h-4" />
              </button>
              <div className="flex items-center gap-2 text-[13px] truncate">
                <span style={{ color: 'var(--ui-fg-muted)' }}>{crumb.group}</span>
                <span style={{ color: 'var(--ui-fg-faint)' }}>/</span>
                <span className="font-medium truncate" style={{ color: 'var(--ui-fg)' }}>
                  {crumb.page}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setIsDark((d) => !d)}
                className="w-8 h-8 rounded-[10px] flex items-center justify-center transition-colors cursor-pointer"
                style={{
                  border: '1px solid var(--ui-border-strong)',
                  backgroundColor: 'var(--ui-surface)',
                  color: 'var(--ui-fg-secondary)',
                }}
                title={isDark ? '切换浅色模式' : '切换深色模式'}
                aria-label={isDark ? '切换浅色模式' : '切换深色模式'}
              >
                {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
            </div>
          </header>

          {/* Default Password Warning Banner */}
          {profile.must_change_password && (
            <div
              className="px-4 sm:px-6 lg:px-9 py-3 flex flex-wrap items-center justify-between gap-3"
              style={{
                backgroundColor: 'var(--ui-warning-subtle)',
                borderBottom: '1px solid var(--ui-border)',
              }}
            >
              <div className="flex items-center gap-2.5 text-[13px]" style={{ color: 'var(--ui-warning)' }}>
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>
                  当前仍在使用初始管理员密码，存在安全风险，请立即前往修改密码。
                </span>
              </div>
              <Link
                to="/admin/settings"
                className="inline-flex items-center h-[30px] px-3 rounded-[10px] text-[12.5px] font-medium whitespace-nowrap transition-opacity hover:opacity-90"
                style={{
                  backgroundColor: 'var(--ui-primary)',
                  color: 'var(--ui-fg-on-primary)',
                }}
              >
                前往系统设置
              </Link>
            </div>
          )}

          {/* Main Workspace Content (100% fluid width, no 1160px cap) */}
          <main className="flex-1 w-full px-4 sm:px-6 lg:px-9 py-6 sm:py-7 min-w-0">
            <Outlet />
          </main>
        </div>
      </div>
    </AdminAuthContext.Provider>
  );
};
