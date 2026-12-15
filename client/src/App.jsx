import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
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
