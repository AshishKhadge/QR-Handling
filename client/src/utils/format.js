export const formatINR = (amount) => {
  const num = Number(amount) || 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: num % 1 === 0 ? 0 : 2,
  }).format(num);
};

export const formatTimeAgo = (dateStr) => {
  if (!dateStr) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(dateStr).getTime()) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return new Date(dateStr).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};

export const getSecondsRemaining = (deadline) => {
  if (!deadline) return 0;
  return Math.max(0, Math.ceil((new Date(deadline).getTime() - Date.now()) / 1000));
};

export const getRoleRoute = (role) => {
  switch (role) {
    case 'super_admin':
      return '/dashboard/super-admin';
    case 'restaurant_owner':
    case 'manager':
      return '/dashboard/owner';
    case 'kitchen_staff':
      return '/dashboard/kitchen';
    case 'waiter':
      return '/dashboard/waiter';
    case 'receptionist':
      return '/dashboard/receptionist';
    default:
      return '/';
  }
};

export const ROLE_LABELS = {
  super_admin: 'SaaS Super Admin',
  restaurant_owner: 'Restaurant Owner',
  manager: 'General Manager',
  receptionist: 'Receptionist',
  waiter: 'Waiter / Server',
  kitchen_staff: 'Kitchen Chef',
};
