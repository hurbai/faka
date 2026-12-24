import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { ToastProvider } from './components/ui/Toast';

const StoreApp = lazy(() => import('./store/StoreApp'));
const AdminApp = lazy(() => import('./admin/AdminApp'));

const LoadingFallback: React.FC = () => (
  <div
    className="min-h-screen flex items-center justify-center text-sm"
    style={{ backgroundColor: 'var(--ui-bg)', color: 'var(--ui-fg-muted)' }}
  >
    正在加载…
  </div>
);

export const App: React.FC = () => {
  return (
    <ToastProvider>
      <BrowserRouter>
        <Suspense fallback={<LoadingFallback />}>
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
