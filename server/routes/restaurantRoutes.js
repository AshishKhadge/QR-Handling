import express from 'express';
import {
  assignWaiterTables,
  createAddOn,
  createBranch,
  createCategory,
  createMenuItem,
  createStaffMember,
  createTable,
  deleteAddOn,
  deleteBranch,
  deleteCategory,
  deleteMenuItem,
  deleteTable,
  downloadAllQRZip,
  downloadSingleQR,
  getBranches,
  getFinancialRecords,
  getMenuCatalog,
  getOwnerOverview,
  getStaffList,
  getTablesAndQRs,
  initiateSubscriptionRenewal,
  regenerateTableQR,
  updateAddOn,
  updateBranch,
  updateCategory,
  updateMenuItem,
  updateRestaurantProfile,
  updateStaffMember,
  updateTable,
  uploadMedia,
  verifySubscriptionRenewal,
} from '../controllers/restaurantController.js';
import {
  authorize,
  protect,
  requireActiveSubscription,
  requirePlanFeature,
  requireTenantScope,
} from '../middleware/auth.js';
import { uploadSingleImage } from '../middleware/upload.js';
import { requireFields } from '../middleware/validate.js';

const router = express.Router();

router.use(protect, requireTenantScope);

// Self-service subscription renewal & plan upgrade remain accessible even when expired
router.post(
  '/subscription/initiate',
  authorize('restaurant_owner', 'manager'),
  initiateSubscriptionRenewal
);
router.post(
  '/subscription/verify',
  authorize('restaurant_owner', 'manager'),
  requireFields(['razorpayOrderId', 'razorpayPaymentId', 'razorpaySignature']),
  verifySubscriptionRenewal
);

// All operational restaurant endpoints require a valid active/trial subscription
router.use(requireActiveSubscription);

// Overview & analytics
router.get(
  '/overview',
  authorize('restaurant_owner', 'manager', 'super_admin'),
  getOwnerOverview
);

// Profile & Media
router.patch(
  '/profile',
  authorize('restaurant_owner', 'manager'),
  updateRestaurantProfile
);
router.post(
  '/upload',
  authorize('restaurant_owner', 'manager'),
  uploadSingleImage,
  uploadMedia
);

// Branches
router.get('/branches', authorize('restaurant_owner', 'manager', 'receptionist'), getBranches);
router.post('/branches', authorize('restaurant_owner', 'manager'), requireFields(['name']), createBranch);
router.patch('/branches/:branchId', authorize('restaurant_owner', 'manager'), updateBranch);
router.delete('/branches/:branchId', authorize('restaurant_owner', 'manager'), deleteBranch);

// Tables & QR Codes
router.get(
  '/tables',
  authorize('restaurant_owner', 'manager', 'receptionist', 'waiter'),
  getTablesAndQRs
);
router.post('/tables', authorize('restaurant_owner', 'manager'), requireFields(['tableNumber']), createTable);
router.patch('/tables/:tableId', authorize('restaurant_owner', 'manager', 'receptionist'), updateTable);
router.delete('/tables/:tableId', authorize('restaurant_owner', 'manager'), deleteTable);
router.post('/tables/:tableId/qr/regenerate', authorize('restaurant_owner', 'manager'), regenerateTableQR);
router.get('/tables/:tableId/qr/download', authorize('restaurant_owner', 'manager'), downloadSingleQR);
router.get('/qr/download-all', authorize('restaurant_owner', 'manager'), downloadAllQRZip);

// Menu, Categories, Add-Ons
router.get('/menu', authorize('restaurant_owner', 'manager', 'kitchen_staff', 'waiter'), getMenuCatalog);
router.post('/categories', authorize('restaurant_owner', 'manager'), requireFields(['name']), createCategory);
router.patch('/categories/:categoryId', authorize('restaurant_owner', 'manager'), updateCategory);
router.delete('/categories/:categoryId', authorize('restaurant_owner', 'manager'), deleteCategory);

router.post(
  '/menu-items',
  authorize('restaurant_owner', 'manager'),
  requireFields(['name', 'priceINR', 'categoryId']),
  createMenuItem
);
router.patch('/menu-items/:itemId', authorize('restaurant_owner', 'manager'), updateMenuItem);
router.delete('/menu-items/:itemId', authorize('restaurant_owner', 'manager'), deleteMenuItem);

router.post('/addons', authorize('restaurant_owner', 'manager'), requireFields(['name', 'priceINR']), createAddOn);
router.patch('/addons/:addOnId', authorize('restaurant_owner', 'manager'), updateAddOn);
router.delete('/addons/:addOnId', authorize('restaurant_owner', 'manager'), deleteAddOn);

// Staff
router.get('/staff', authorize('restaurant_owner', 'manager', 'receptionist'), getStaffList);
router.post(
  '/staff',
  authorize('restaurant_owner', 'manager'),
  requireFields(['name', 'email', 'role']),
  createStaffMember
);
router.patch('/staff/:staffId', authorize('restaurant_owner', 'manager'), updateStaffMember);
router.post('/staff/assign-tables', authorize('restaurant_owner', 'manager', 'receptionist'), assignWaiterTables);

// Financials
router.get('/financials', authorize('restaurant_owner', 'manager'), getFinancialRecords);

export default router;
