import React, { useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useParams } from 'react-router-dom';
import api from './services/api';
import { AuthProvider } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import ProtectedRoute from './routes/ProtectedRoute';

import LandingPage from './pages/LandingPage';
import { ForgotPasswordPage, LoginPage, RegisterPage } from './pages/AuthPages';
import CustomerOrderPage from './pages/CustomerOrderPage';
import KitchenDashboard from './pages/KitchenDashboard';
import WaiterDashboard from './pages/WaiterDashboard';
import ReceptionistDashboard from './pages/ReceptionistDashboard';
import OwnerDashboard from './pages/OwnerDashboard';
import SuperAdminDashboard from './pages/SuperAdminDashboard';

function QrTokenResolver() {
  const { token } = useParams();
  const [target, setTarget] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    api
      .get(`/public/qr/${token}`)
      .then((res) => setTarget(res.data.targetPath))
      .catch(() => setFailed(true));
  }, [token]);

  if (failed) {
    return (
      <div className="min-h-screen bg-[#fbf8f2] flex items-center justify-center p-6 text-center text-sm text-[#722f37] font-semibold">
        Invalid or deactivated table QR code. Please ask your server for assistance.
      </div>
    );
  }
  if (target) return <Navigate to={target} replace />;
  return (
    <div className="min-h-screen bg-[#fbf8f2] flex items-center justify-center p-6 text-sm text-[#722f37] font-semibold">
      Opening your table menu...
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <ToastProvider>
          <Routes>
            {/* Public Landing & Auth */}
            <Route path="/" element={<LandingPage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />

            {/* Customer Mobile-First QR Ordering (No mandatory registration) */}
            <Route path="/restaurant/:restaurantSlug/table/:tableId" element={<CustomerOrderPage />} />
            <Route path="/qr/:token" element={<QrTokenResolver />} />

            {/* Protected Staff & Admin Consoles */}
            <Route
              path="/dashboard/kitchen"
              element={
                <ProtectedRoute allowedRoles={['kitchen_staff', 'restaurant_owner', 'manager']}>
                  <KitchenDashboard />
                </ProtectedRoute>
              }
            />
            <Route
              path="/dashboard/waiter"
              element={
                <ProtectedRoute allowedRoles={['waiter', 'restaurant_owner', 'manager']}>
                  <WaiterDashboard />
                </ProtectedRoute>
              }
            />
            <Route
              path="/dashboard/receptionist"
              element={
                <ProtectedRoute allowedRoles={['receptionist', 'restaurant_owner', 'manager']}>
                  <ReceptionistDashboard />
                </ProtectedRoute>
              }
            />
            <Route
              path="/dashboard/owner"
              element={
                <ProtectedRoute allowedRoles={['restaurant_owner', 'manager']}>
                  <OwnerDashboard />
                </ProtectedRoute>
              }
            />
            <Route
              path="/dashboard/super-admin"
              element={
                <ProtectedRoute allowedRoles={['super_admin']}>
                  <SuperAdminDashboard />
                </ProtectedRoute>
              }
            />

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </ToastProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
