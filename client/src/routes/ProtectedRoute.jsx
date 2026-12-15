import React from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { getRoleRoute } from '../utils/format';
import SubscriptionLockOverlay from '../components/common/SubscriptionLockOverlay';

export default function ProtectedRoute({ allowedRoles = [], children }) {
  const { user, restaurant, subscription, subscriptionLock, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen bg-[#fbf8f2] flex items-center justify-center text-sm font-semibold text-[#722f37]">
        Verifying TABLEFLOW session...
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (
    user.role !== 'super_admin' &&
    (subscription?.isExpired || subscriptionLock || restaurant?.status === 'suspended')
  ) {
    return <SubscriptionLockOverlay />;
  }

  if (allowedRoles.length > 0 && !allowedRoles.includes(user.role)) {
    return <Navigate to={getRoleRoute(user.role)} replace />;
  }

  return children;
}
