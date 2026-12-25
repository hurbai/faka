import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, useLocation } from 'react-router-dom';
import { ToastProvider } from './components/ui/Toast';

const StoreApp = lazy(() => import('./store/StoreApp'));
const AdminApp = lazy(() => import('./admin/AdminApp'));

const StoreSkeletonFallback: React.FC = () => (
  <div className="min-h-screen" style={{ backgroundColor: 'var(--ui-bg)' }}>
    <header
      className="h-[60px] border-b"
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
          <div className="w-20 h-8 rounded-[10px] animate-pulse" style={{ backgroundColor: 'var(--ui-sunken-strong)' }} />
          <div className="w-9 h-8 rounded-[10px] animate-pulse" style={{ backgroundColor: 'var(--ui-sunken-strong)' }} />
        </div>
      </div>
    </header>
    <main className="max-w-[1160px] mx-auto px-4 sm:px-8 py-6 sm:py-8 space-y-6">
      <div className="h-[72px] rounded-[10px] animate-pulse" style={{ backgroundColor: 'var(--ui-bg-subtle)' }} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="w-56 h-9 rounded-[12px] animate-pulse" style={{ backgroundColor: 'var(--ui-bg-subtle)' }} />
        <div className="w-60 h-9 rounded-[10px] animate-pulse" style={{ backgroundColor: 'var(--ui-bg-subtle)' }} />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
        {[1, 2, 3].map((i) => (
          <div
            key={i}
            className="rounded-[18px] overflow-hidden border"
            style={{
              backgroundColor: 'var(--ui-surface)',
              borderColor: 'var(--ui-border)',
            }}
          >
            <div className="aspect-[16/10] animate-pulse" style={{ backgroundColor: 'var(--ui-bg-subtle)' }} />
            <div className="p-5 space-y-3">
              <div className="h-5 w-2/3 rounded-[6px] animate-pulse" style={{ backgroundColor: 'var(--ui-sunken-strong)' }} />
              <div className="h-4 w-full rounded-[6px] animate-pulse" style={{ backgroundColor: 'var(--ui-bg-subtle)' }} />
              <div className="h-6 w-24 rounded-[6px] animate-pulse mt-4" style={{ backgroundColor: 'var(--ui-sunken-strong)' }} />
            </div>
          </div>
        ))}
      </div>
    </main>
  </div>
);

const AdminSkeletonFallback: React.FC = () => (
  <div className="min-h-screen flex" style={{ backgroundColor: 'var(--ui-bg)' }}>
    <aside
      className="hidden md:block w-[236px] shrink-0 border-r p-4 space-y-4"
      style={{ backgroundColor: 'var(--ui-sidebar-bg)', borderColor: 'var(--ui-border)' }}
    >
      <div className="h-7 w-28 rounded-[8px] animate-pulse" style={{ backgroundColor: 'var(--ui-sunken-strong)' }} />
      <div className="space-y-2 pt-3">
        {[1, 2, 3, 4, 5, 6].map((i) => (
          <div key={i} className="h-8 rounded-[8px] animate-pulse" style={{ backgroundColor: 'var(--ui-sunken-strong)' }} />
        ))}
      </div>
    </aside>
    <div className="flex-1 min-w-0">
      <div className="h-[56px] border-b px-8 flex items-center" style={{ borderColor: 'var(--ui-border)' }}>
        <div className="h-4 w-32 rounded-[6px] animate-pulse" style={{ backgroundColor: 'var(--ui-sunken-strong)' }} />
      </div>
      <div className="p-8 space-y-6">
        <div className="h-8 w-40 rounded-[8px] animate-pulse" style={{ backgroundColor: 'var(--ui-sunken-strong)' }} />
        <div className="h-64 rounded-[10px] animate-pulse" style={{ backgroundColor: 'var(--ui-surface)', border: '1px solid var(--ui-border)' }} />
      </div>
    </div>
  </div>
);

const RouteAwareFallback: React.FC = () => {
  const location = useLocation();
  return location.pathname.startsWith('/admin') ? <AdminSkeletonFallback /> : <StoreSkeletonFallback />;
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
