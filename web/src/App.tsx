import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, useLocation } from 'react-router-dom';
import { ToastProvider } from './components/ui/Toast';

import StoreApp from './store/StoreApp';

const AdminApp = lazy(() => import('./admin/AdminApp'));

const StoreHeaderSkeleton: React.FC = () => (
  <header
    className="h-16 border-b"
    style={{
      backgroundColor: 'var(--ui-surface-overlay)',
      borderColor: 'var(--ui-border)',
    }}
  >
    <div className="max-w-[1160px] mx-auto h-full px-4 sm:px-8 flex items-center justify-between">
      <div className="flex items-center gap-2.5">
        <div className="w-7 h-7 rounded-[9px] animate-pulse" style={{ backgroundColor: 'var(--ui-sunken-strong)' }} />
        <div className="w-20 h-4 rounded-[6px] animate-pulse" style={{ backgroundColor: 'var(--ui-sunken-strong)' }} />
      </div>
      <div className="flex items-center gap-2">
        <div className="w-14 h-8 rounded-[10px] animate-pulse" style={{ backgroundColor: 'var(--ui-sunken-strong)' }} />
        <div className="w-20 h-8 rounded-[10px] animate-pulse" style={{ backgroundColor: 'var(--ui-sunken-strong)' }} />
        <div className="w-9 h-8 rounded-[10px] animate-pulse" style={{ backgroundColor: 'var(--ui-sunken-strong)' }} />
      </div>
    </div>
  </header>
);

const StoreHomeSkeleton: React.FC = () => {
  const isMinimal =
    typeof document !== 'undefined' &&
    document.documentElement.getAttribute('data-ui-preset') === 'faka-minimal';

  return (
    <div className="min-h-screen" style={{ backgroundColor: 'var(--ui-bg)' }}>
      <StoreHeaderSkeleton />
      <main className="max-w-[1160px] mx-auto px-4 sm:px-8 py-6 sm:py-9 space-y-6">
        <div className="h-[78px] rounded-[10px] animate-pulse" style={{ backgroundColor: 'var(--ui-bg-subtle)' }} />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="w-56 h-9 rounded-[12px] animate-pulse" style={{ backgroundColor: 'var(--ui-bg-subtle)' }} />
          <div className="w-60 h-9 rounded-[10px] animate-pulse" style={{ backgroundColor: 'var(--ui-bg-subtle)' }} />
        </div>
        {isMinimal ? (
          <div
            className="rounded-[20px] overflow-hidden border"
            style={{
              backgroundColor: 'var(--ui-surface)',
              borderColor: 'var(--ui-border-strong)',
            }}
          >
            {[1, 2, 3].map((i) => (
              <div key={i} className="px-4 sm:px-6 py-4 sm:py-5 flex items-center justify-between gap-4" style={i > 1 ? { borderTop: '1px solid var(--ui-border)' } : undefined}>
                <div className="flex items-center gap-3.5 min-w-0 flex-1">
                  <div className="w-11 h-11 rounded-[10px] shrink-0 animate-pulse" style={{ backgroundColor: 'var(--ui-bg-subtle)' }} />
                  <div className="space-y-2 flex-1 max-w-[360px]">
                    <div className="h-[19px] w-44 rounded-[6px] animate-pulse" style={{ backgroundColor: 'var(--ui-sunken-strong)' }} />
                    <div className="h-[17px] w-full rounded-[6px] animate-pulse" style={{ backgroundColor: 'var(--ui-bg-subtle)' }} />
                  </div>
                </div>
                <div className="flex items-center gap-4 shrink-0">
                  <div className="w-16 h-5 rounded-[6px] animate-pulse" style={{ backgroundColor: 'var(--ui-sunken-strong)' }} />
                  <div className="w-16 h-9 rounded-[10px] animate-pulse" style={{ backgroundColor: 'var(--ui-sunken-strong)' }} />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="rounded-[22px] overflow-hidden border flex flex-col"
                style={{ backgroundColor: 'var(--ui-surface)', borderColor: 'var(--ui-border-strong)' }}
              >
                <div className="aspect-[16/10] animate-pulse" style={{ backgroundColor: 'var(--ui-bg-subtle)' }} />
                <div className="p-5 flex-1 flex flex-col">
                  <div className="h-[26px] w-2/3 rounded-[6px] animate-pulse" style={{ backgroundColor: 'var(--ui-sunken-strong)' }} />
                  <div className="mt-1.5 space-y-2 min-h-[2.6rem]">
                    <div className="h-3.5 w-full rounded-[6px] animate-pulse" style={{ backgroundColor: 'var(--ui-bg-subtle)' }} />
                    <div className="h-3.5 w-4/5 rounded-[6px] animate-pulse" style={{ backgroundColor: 'var(--ui-bg-subtle)' }} />
                  </div>
                  <div className="mt-3.5 mb-4 flex gap-1.5">
                    <div className="h-[22px] w-16 rounded-[8px] animate-pulse" style={{ backgroundColor: 'var(--ui-bg-subtle)' }} />
                    <div className="h-[22px] w-20 rounded-[8px] animate-pulse" style={{ backgroundColor: 'var(--ui-bg-subtle)' }} />
                  </div>
                  <div className="mt-auto pt-4 border-t flex items-end justify-between" style={{ borderColor: 'var(--ui-border)' }}>
                    <div className="h-6 w-20 rounded-[6px] animate-pulse" style={{ backgroundColor: 'var(--ui-sunken-strong)' }} />
                    <div className="h-6 w-16 rounded-full animate-pulse" style={{ backgroundColor: 'var(--ui-bg-subtle)' }} />
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
};

const StoreProductSkeleton: React.FC = () => (
  <div className="min-h-screen" style={{ backgroundColor: 'var(--ui-bg)' }}>
    <StoreHeaderSkeleton />
    <main className="max-w-[1160px] mx-auto px-4 sm:px-8 py-6 sm:py-8 space-y-5">
      <div className="w-28 h-8 rounded-[10px] animate-pulse" style={{ backgroundColor: 'var(--ui-bg-subtle)' }} />
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div
          className="lg:col-span-7 rounded-[20px] p-5 sm:p-6 border space-y-4"
          style={{ backgroundColor: 'var(--ui-surface)', borderColor: 'var(--ui-border)' }}
        >
          <div className="aspect-[16/8] rounded-[14px] animate-pulse" style={{ backgroundColor: 'var(--ui-bg-subtle)' }} />
          <div className="h-7 w-1/2 rounded-[6px] animate-pulse" style={{ backgroundColor: 'var(--ui-sunken-strong)' }} />
          <div className="h-4 w-full rounded-[6px] animate-pulse" style={{ backgroundColor: 'var(--ui-bg-subtle)' }} />
          <div className="h-4 w-4/5 rounded-[6px] animate-pulse" style={{ backgroundColor: 'var(--ui-bg-subtle)' }} />
        </div>
        <div
          className="lg:col-span-5 rounded-[20px] p-5 sm:p-6 border space-y-4"
          style={{ backgroundColor: 'var(--ui-surface)', borderColor: 'var(--ui-border)' }}
        >
          <div className="h-8 w-28 rounded-[6px] animate-pulse" style={{ backgroundColor: 'var(--ui-sunken-strong)' }} />
          <div className="grid grid-cols-2 gap-2.5">
            <div className="h-16 rounded-[10px] animate-pulse" style={{ backgroundColor: 'var(--ui-bg-subtle)' }} />
            <div className="h-16 rounded-[10px] animate-pulse" style={{ backgroundColor: 'var(--ui-bg-subtle)' }} />
          </div>
          <div className="h-10 w-full rounded-[10px] animate-pulse" style={{ backgroundColor: 'var(--ui-bg-subtle)' }} />
          <div className="h-10 w-full rounded-[10px] animate-pulse" style={{ backgroundColor: 'var(--ui-bg-subtle)' }} />
          <div className="h-11 w-full rounded-[10px] animate-pulse" style={{ backgroundColor: 'var(--ui-sunken-strong)' }} />
        </div>
      </div>
    </main>
  </div>
);

const StoreQuerySkeleton: React.FC = () => (
  <div className="min-h-screen" style={{ backgroundColor: 'var(--ui-bg)' }}>
    <StoreHeaderSkeleton />
    <main className="max-w-[780px] mx-auto px-4 sm:px-8 py-6 sm:py-8 space-y-6">
      <div className="space-y-2.5">
        <div className="h-8 w-36 rounded-[6px] animate-pulse" style={{ backgroundColor: 'var(--ui-sunken-strong)' }} />
        <div className="h-4 w-72 max-w-full rounded-[6px] animate-pulse" style={{ backgroundColor: 'var(--ui-bg-subtle)' }} />
      </div>
      <div
        className="rounded-[22px] p-5 sm:p-7 border space-y-5"
        style={{ backgroundColor: 'var(--ui-surface)', borderColor: 'var(--ui-border)' }}
      >
        <div className="h-9 w-full rounded-[12px] animate-pulse" style={{ backgroundColor: 'var(--ui-bg-subtle)' }} />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="h-10 rounded-[10px] animate-pulse" style={{ backgroundColor: 'var(--ui-bg-subtle)' }} />
          <div className="h-10 rounded-[10px] animate-pulse" style={{ backgroundColor: 'var(--ui-bg-subtle)' }} />
        </div>
        <div className="flex justify-end">
          <div className="h-10 w-28 rounded-[10px] animate-pulse" style={{ backgroundColor: 'var(--ui-sunken-strong)' }} />
        </div>
      </div>
    </main>
  </div>
);

const StoreOrderSkeleton: React.FC = () => (
  <div className="min-h-screen" style={{ backgroundColor: 'var(--ui-bg)' }}>
    <StoreHeaderSkeleton />
    <main className="max-w-[680px] mx-auto px-4 sm:px-8 py-6 sm:py-8 space-y-5">
      <div
        className="rounded-[22px] p-6 border space-y-5"
        style={{ backgroundColor: 'var(--ui-surface)', borderColor: 'var(--ui-border)' }}
      >
        <div className="flex items-center justify-between">
          <div className="h-6 w-48 rounded-[6px] animate-pulse" style={{ backgroundColor: 'var(--ui-sunken-strong)' }} />
          <div className="h-6 w-20 rounded-[6px] animate-pulse" style={{ backgroundColor: 'var(--ui-bg-subtle)' }} />
        </div>
        <div className="h-44 w-44 mx-auto rounded-[14px] animate-pulse" style={{ backgroundColor: 'var(--ui-bg-subtle)' }} />
        <div className="h-10 w-full rounded-[10px] animate-pulse" style={{ backgroundColor: 'var(--ui-bg-subtle)' }} />
      </div>
    </main>
  </div>
);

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
        <div className="divide-y" style={{ borderColor: 'var(--ui-border)' }}>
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

const RouteAwareFallback: React.FC = () => {
  const { pathname } = useLocation();
  if (pathname.startsWith('/admin')) {
    return <AdminPageSkeleton pathname={pathname} />;
  }
  if (pathname.startsWith('/product/')) {
    return <StoreProductSkeleton />;
  }
  if (pathname.startsWith('/query')) {
    return <StoreQuerySkeleton />;
  }
  if (pathname.startsWith('/order/')) {
    return <StoreOrderSkeleton />;
  }
  return <StoreHomeSkeleton />;
};

export const App: React.FC = () => {
  return (
    <ToastProvider>
      <BrowserRouter>
        <Suspense fallback={<RouteAwareFallback />}>
          <Routes>
            <Route path="/admin/*" element={<AdminApp />} />
            <Route path="/*" element={<StoreApp />} />
          </Routes>
        </Suspense>
      </BrowserRouter>
    </ToastProvider>
  );
};

export default App;
