import React from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { StoreProvider } from './StoreContext';
import { StoreLayout } from './components/StoreLayout';
import { HomePage } from './pages/HomePage';
import { ProductDetailPage } from './pages/ProductDetailPage';
import { OrderPage } from './pages/OrderPage';
import { QueryPage } from './pages/QueryPage';
import './store.css';

export const StoreApp: React.FC = () => {
  return (
    <StoreProvider>
      <StoreLayout>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/product/:slug" element={<ProductDetailPage />} />
          <Route path="/order/:orderNo" element={<OrderPage />} />
          <Route path="/query" element={<QueryPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </StoreLayout>
    </StoreProvider>
  );
};

export default StoreApp;
