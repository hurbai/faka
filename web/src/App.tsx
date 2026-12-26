import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, useLocation } from 'react-router-dom';
import { ToastProvider } from './components/ui/Toast';

import StoreApp from './store/StoreApp';

const AdminApp = lazy(() => import('./admin/AdminApp'));

const AdminLoginSkeleton: React.FC = () => (
  <div className="min-h-screen flex items-center justify-center px-4" style={{ backgroundColor: 'var(--ui-bg)' }}>
    <div
      className="w-full max-w-[400px] rounded-[18px] p-7 border space-y-5"
      style={{ backgroundColor: 'var(--ui-surface)', borderColor: 'var(--ui-border)' }}
    >
      <div className="h-7 w-32 rounded-[8px] animate-pulse" style={{ backgroundColor: 'var(--ui-sunken-strong)' }} />
      <div className="space-y-3">
        <div className="h-10 w-full rounded-[10px] animate-pulse" style={{ backgroundColor: 'var(--ui-bg-subtle)' }} />
        <div className="h-10 w-full rounded-[10px] animate-pulse" style={{ backgroundColor: 'var(--ui-bg-subtle)' }} />
      </div>
      <div className="h-10 w-full rounded-[10px] animate-pulse" style={{ backgroundColor: 'var(--ui-sunken-strong)' }} />
    </div>
  </div>
);

const AdminShellSkeleton: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="h-screen overflow-hidden flex w-full" style={{ backgroundColor: 'var(--ui-bg)' }}>
    <aside
      className="hidden md:flex md:flex-col w-[236px] shrink-0 h-full border-r p-4 space-y-4"
      style={{ backgroundColor: 'var(--ui-sidebar-bg)', borderColor: 'var(--ui-border)' }}
    >
      <div className="h-7 w-28 rounded-[8px] animate-pulse" style={{ backgroundColor: 'var(--ui-sunken-strong)' }} />
      <div className="space-y-2 pt-3">
        {[1, 2, 3, 4, 5, 6, 7].map((i) => (
          <div key={i} className="h-8 rounded-[8px] animate-pulse" style={{ backgroundColor: 'var(--ui-sunken-strong)' }} />
        ))}
      </div>
    </aside>
    <div className="flex-1 min-w-0 h-full flex flex-col">
      <div
        className="shrink-0 h-[56px] border-b px-5 sm:px-8 flex items-center justify-between"
        style={{ borderColor: 'var(--ui-border)', backgroundColor: 'var(--ui-surface-overlay)' }}
      >
        <div className="h-4 w-36 rounded-[6px] animate-pulse" style={{ backgroundColor: 'var(--ui-sunken-strong)' }} />
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-[10px] animate-pulse" style={{ backgroundColor: 'var(--ui-bg-subtle)' }} />
          <div className="w-9 h-9 rounded-[10px] animate-pulse" style={{ backgroundColor: 'var(--ui-bg-subtle)' }} />
        </div>
      </div>
      <div className="flex-1 overflow-hidden px-5 sm:px-8 py-6 sm:py-8 space-y-6">{children}</div>
    </div>
  </div>
);

const AdminPageSkeleton: React.FC<{ pathname: string }> = ({ pathname }) => {
  if (pathname === '/admin/login' || pathname === '/admin/login/') {
    return <AdminLoginSkeleton />;
  }
  if (pathname === '/admin' || pathname === '/admin/') {
    return (
      <AdminShellSkeleton>
        <div className="h-8 w-32 rounded-[8px] animate-pulse" style={{ backgroundColor: 'var(--ui-sunken-strong)' }} />
        <div
          className="grid grid-cols-2 lg:grid-cols-4 rounded-[10px] border overflow-hidden"
          style={{ backgroundColor: 'var(--ui-surface)', borderColor: 'var(--ui-border)' }}
        >
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="p-5 space-y-2.5">
              <div className="h-3.5 w-16 rounded-[6px] animate-pulse" style={{ backgroundColor: 'var(--ui-bg-subtle)' }} />
              <div className="h-7 w-24 rounded-[6px] animate-pulse" style={{ backgroundColor: 'var(--ui-sunken-strong)' }} />
            </div>
          ))}
        </div>
        <div className="h-56 rounded-[10px] border animate-pulse" style={{ backgroundColor: 'var(--ui-surface)', borderColor: 'var(--ui-border)' }} />
      </AdminShellSkeleton>
    );
  }
  if (pathname.startsWith('/admin/images')) {
    return (
      <AdminShellSkeleton>
        <div className="flex items-center justify-between">
          <div className="h-8 w-32 rounded-[8px] animate-pulse" style={{ backgroundColor: 'var(--ui-sunken-strong)' }} />
          <div className="h-9 w-24 rounded-[10px] animate-pulse" style={{ backgroundColor: 'var(--ui-sunken-strong)' }} />
        </div>
        <div className="h-9 w-52 rounded-[12px] animate-pulse" style={{ backgroundColor: 'var(--ui-bg-subtle)' }} />
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
          {[1, 2, 3, 4, 5].map((i) => (
            <div
              key={i}
              className="rounded-[10px] border overflow-hidden"
              style={{ backgroundColor: 'var(--ui-surface)', borderColor: 'var(--ui-border)' }}
            >
              <div className="aspect-[4/3] animate-pulse" style={{ backgroundColor: 'var(--ui-bg-subtle)' }} />
              <div className="p-3 space-y-2">
                <div className="h-3.5 w-3/4 rounded-[6px] animate-pulse" style={{ backgroundColor: 'var(--ui-sunken-strong)' }} />
                <div className="h-3 w-1/2 rounded-[6px] animate-pulse" style={{ backgroundColor: 'var(--ui-bg-subtle)' }} />
              </div>
            </div>
          ))}
        </div>
      </AdminShellSkeleton>
    );
  }
  if (pathname.startsWith('/admin/settings')) {
    return (
      <AdminShellSkeleton>
        <div className="h-8 w-32 rounded-[8px] animate-pulse" style={{ backgroundColor: 'var(--ui-sunken-strong)' }} />
        <div className="h-9 w-80 max-w-full rounded-[12px] animate-pulse" style={{ backgroundColor: 'var(--ui-bg-subtle)' }} />
        <div
          className="rounded-[10px] border p-5 space-y-5"
          style={{ backgroundColor: 'var(--ui-surface)', borderColor: 'var(--ui-border)' }}
        >
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="grid grid-cols-1 sm:grid-cols-[180px_minmax(0,520px)] gap-3 items-center">
              <div className="h-4 w-24 rounded-[6px] animate-pulse" style={{ backgroundColor: 'var(--ui-sunken-strong)' }} />
              <div className="h-9 rounded-[10px] animate-pulse" style={{ backgroundColor: 'var(--ui-bg-subtle)' }} />
            </div>
          ))}
        </div>
      </AdminShellSkeleton>
    );
  }
  return (
    <AdminShellSkeleton>
      <div className="flex items-center justify-between">
        <div className="h-8 w-36 rounded-[8px] animate-pulse" style={{ backgroundColor: 'var(--ui-sunken-strong)' }} />
        <div className="h-9 w-28 rounded-[10px] animate-pulse" style={{ backgroundColor: 'var(--ui-sunken-strong)' }} />
      </div>
      <div
        className="rounded-[10px] border overflow-hidden"
        style={{ backgroundColor: 'var(--ui-surface)', borderColor: 'var(--ui-border)' }}
      >
        <div className="h-10 animate-pulse" style={{ backgroundColor: 'var(--ui-bg-subtle)' }} />
        <div className="divide-y divide-[var(--ui-border)]">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="px-4 py-4 flex items-center justify-between gap-4">
              <div className="h-4 w-1/3 rounded-[6px] animate-pulse" style={{ backgroundColor: 'var(--ui-sunken-strong)' }} />
              <div className="h-4 w-1/5 rounded-[6px] animate-pulse" style={{ backgroundColor: 'var(--ui-bg-subtle)' }} />
              <div className="h-7 w-24 rounded-[8px] animate-pulse" style={{ backgroundColor: 'var(--ui-bg-subtle)' }} />
            </div>
          ))}
        </div>
      </div>
    </AdminShellSkeleton>
  );
};

const AdminRouteFallback: React.FC = () => {
  const { pathname } = useLocation();
  return <AdminPageSkeleton pathname={pathname} />;
};

export const App: React.FC = () => {
  return (
    <ToastProvider>
      <BrowserRouter>
        <Routes>
          <Route
            path="/admin/*"
            element={
              <Suspense fallback={<AdminRouteFallback />}>
                <AdminApp />
              </Suspense>
            }
          />
          <Route path="/*" element={<StoreApp />} />
        </Routes>
      </BrowserRouter>
    </ToastProvider>
  );
};

export default App;
