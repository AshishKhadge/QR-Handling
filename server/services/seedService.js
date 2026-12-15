import User from '../models/User.js';
import Restaurant from '../models/Restaurant.js';
import Branch from '../models/Branch.js';
import Subscription, { Plan } from '../models/Subscription.js';
import Table from '../models/Table.js';
import Category from '../models/Category.js';
import MenuItem from '../models/MenuItem.js';
import AddOn from '../models/AddOn.js';
import Order from '../models/Order.js';
import ServiceRequest from '../models/ServiceRequest.js';
import Payment from '../models/Payment.js';
import StaffAssignment from '../models/StaffAssignment.js';
import Review from '../models/Review.js';
import Invoice from '../models/Invoice.js';
import Notification from '../models/Notification.js';
import QRCode from '../models/QRCode.js';
import { createOrRegenerateTableQR } from './qrService.js';
import { createInvoiceForOrder } from './invoiceService.js';

export const seedPlansIfMissing = async () => {
  const existing = await Plan.countDocuments();
  if (existing > 0) return Plan.find().sort({ sortOrder: 1 });

  return Plan.insertMany([
    {
      name: 'Starter',
      tagline: 'Ideal for boutique cafes and single-floor dining rooms',
      monthlyPriceINR: 1999,
      annualPriceINR: 19990,
      maxTables: 15,
      maxBranches: 1,
      maxStaff: 12,
      features: [
        'Up to 15 Smart QR Tables',
        'Digital Menu & Customizations',
        'Live Kitchen Display System (KDS)',
        'Waiter Service Alerts (60s SLA)',
        'Razorpay & Cash Billing',
      ],
      isPopular: false,
      sortOrder: 1,
    },
    {
      name: 'Professional',
      tagline: 'Built for bustling fine-dining & multi-zone restaurants',
      monthlyPriceINR: 4999,
      annualPriceINR: 49990,
      maxTables: 50,
      maxBranches: 3,
      maxStaff: 45,
      features: [
        'Up to 50 Smart QR Tables',
        'Waiter + Receptionist Escalation Engine',
        'Printable PDF Table Cards & Bulk ZIP',
        'Multi-Branch Support (Up to 3)',
        'Revenue, Peak Hour & Staff Analytics',
        'GST Invoices & Customer Feedback',
      ],
      isPopular: true,
      sortOrder: 2,
    },
    {
      name: 'Enterprise',
      tagline: 'Complete hospitality OS for chains & luxury hotel groups',
      monthlyPriceINR: 11999,
      annualPriceINR: 119990,
      maxTables: 500,
      maxBranches: 50,
      maxStaff: 500,
      features: [
        'Unlimited QR Tables & Branches',
        'Dedicated Custom Branding & Domain',
        'Priority Real-Time Socket Infrastructure',
        'Cross-Branch Consolidated Analytics',
        'Custom Role Permissions & Audit Trails',
        '24/7 Concierge Onboarding',
      ],
      isPopular: false,
      sortOrder: 3,
    },
  ]);
};

export const runFullSeed = async ({ force = false } = {}) => {
  const restaurantCount = await Restaurant.countDocuments();
  if (restaurantCount > 0 && !force) {
    await seedPlansIfMissing();
    return { skipped: true };
  }

  if (force) {
    await Promise.all([
      User.deleteMany({}),
      Restaurant.deleteMany({}),
      Branch.deleteMany({}),
      Subscription.deleteMany({}),
      Plan.deleteMany({}),
      Table.deleteMany({}),
      Category.deleteMany({}),
      MenuItem.deleteMany({}),
      AddOn.deleteMany({}),
      Order.deleteMany({}),
      ServiceRequest.deleteMany({}),
      Payment.deleteMany({}),
      StaffAssignment.deleteMany({}),
      Review.deleteMany({}),
      Invoice.deleteMany({}),
      Notification.deleteMany({}),
      QRCode.deleteMany({}),
    ]);
  }

  const plans = await seedPlansIfMissing();
  const proPlan = plans.find((p) => p.name === 'Professional') || plans[0];
  const starterPlan = plans.find((p) => p.name === 'Starter') || plans[0];

  // 1. Super Admin
  await User.create({
    name: 'Aarav Mehta (SaaS Admin)',
    email: 'superadmin@tableflow.in',
    password: 'Password@123',
    phone: '+91 98200 00001',
    role: 'super_admin',
  });

  // 2. Primary Demo Restaurant: Royal Spice Pavilion
  const owner1 = await User.create({
    name: 'Rajeshwar Singhania',
    email: 'owner@royalspice.in',
    password: 'Password@123',
    phone: '+91 98201 11223',
    role: 'restaurant_owner',
  });

  const rest1 = await Restaurant.create({
    name: 'Royal Spice Pavilion',
    slug: 'royal-spice',
    tagline: 'Heritage Mughlai & Modern Indian Gastronomy',
    description:
      'A warm, candlelit culinary sanctuary serving slow-simmered curries, charcoal tandoor classics, and artisanal cocktails.',
    cuisine: ['North Indian', 'Mughlai', 'Tandoor', 'Craft Desserts'],
    logo: 'https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?auto=format&fit=crop&w=300&q=80',
    coverImage:
      'https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?auto=format&fit=crop&w=1400&q=80',
    phone: '+91 22 4890 7700',
    email: 'owner@royalspice.in',
    address: {
      street: '14 Heritage Courtyard, Kala Ghoda',
      city: 'Mumbai',
      state: 'Maharashtra',
      pincode: '400001',
      country: 'India',
    },
    gstNumber: '27AAACR5055K1Z8',
    fssaiLicense: '11524001000842',
    taxRatePercent: 5,
    serviceChargePercent: 5,
    ownerId: owner1._id,
    status: 'active',
  });

  const branch1 = await Branch.create({
    restaurantId: rest1._id,
    name: 'Kala Ghoda Flagship',
    code: 'MUM-KG',
    address: '14 Heritage Courtyard, Kala Ghoda',
    city: 'Mumbai',
    phone: '+91 22 4890 7700',
    managerId: owner1._id,
    isMain: true,
  });

  const branch2 = await Branch.create({
    restaurantId: rest1._id,
    name: 'Bandra West Terrace',
    code: 'MUM-BW',
    address: '88 Pali Hill Lane, Bandra West',
    city: 'Mumbai',
    phone: '+91 22 4890 7711',
    isMain: false,
  });

  const sub1 = await Subscription.create({
    restaurantId: rest1._id,
    planId: proPlan._id,
    planName: 'Professional',
    billingCycle: 'monthly',
    amountINR: proPlan.monthlyPriceINR,
    status: 'active',
    currentPeriodStart: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000),
    currentPeriodEnd: new Date(Date.now() + 20 * 24 * 60 * 60 * 1000),
    lastPaymentDate: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000),
  });
  await Payment.create({
    restaurantId: rest1._id,
    subscriptionId: sub1._id,
    paymentCategory: 'subscription',
    amountINR: proPlan.monthlyPriceINR,
    method: 'razorpay',
    status: 'captured',
    razorpayOrderId: 'order_sub_seed_royal_01',
    razorpayPaymentId: 'pay_sub_seed_royal_01',
    receipt: 'sub_royal-spice_001',
    paidAt: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000),
  });
  rest1.subscriptionId = sub1._id;
  await rest1.save();

  owner1.restaurantId = rest1._id;
  owner1.branchId = branch1._id;
  await owner1.save();

  // Staff for Royal Spice Pavilion
  const [manager1, receptionist1, waiter1, waiter2, chef1] = await User.create([
    {
      name: 'Nandini Kapoor',
      email: 'manager@royalspice.in',
      password: 'Password@123',
      phone: '+91 98201 22334',
      role: 'manager',
      restaurantId: rest1._id,
      branchId: branch1._id,
      shift: 'Evening',
    },
    {
      name: 'Meera Deshmukh',
      email: 'reception@royalspice.in',
      password: 'Password@123',
      phone: '+91 98201 33445',
      role: 'receptionist',
      restaurantId: rest1._id,
      branchId: branch1._id,
      shift: 'Full Day',
    },
    {
      name: 'Arjun Verma',
      email: 'waiter@royalspice.in',
      password: 'Password@123',
      phone: '+91 98201 44556',
      role: 'waiter',
      restaurantId: rest1._id,
      branchId: branch1._id,
      isAvailable: true,
      shift: 'Evening',
    },
    {
      name: 'Priya Nair',
      email: 'waiter2@royalspice.in',
      password: 'Password@123',
      phone: '+91 98201 55667',
      role: 'waiter',
      restaurantId: rest1._id,
      branchId: branch1._id,
      isAvailable: true,
      shift: 'Evening',
    },
    {
      name: 'Chef Vikram Rathore',
      email: 'kitchen@royalspice.in',
      password: 'Password@123',
      phone: '+91 98201 66778',
      role: 'kitchen_staff',
      restaurantId: rest1._id,
      branchId: branch1._id,
      shift: 'Evening',
    },
  ]);

  // Tables 1..8 with unique QR codes
  const tableSpecs = [
    { num: 1, cap: 2, zone: 'Courtyard Window', status: 'occupied', waiter: waiter1._id, x: 40, y: 40 },
    { num: 2, cap: 4, zone: 'Courtyard Window', status: 'occupied', waiter: waiter1._id, x: 240, y: 40 },
    { num: 3, cap: 4, zone: 'Main Dining', status: 'occupied', waiter: waiter1._id, x: 440, y: 40 },
    { num: 4, cap: 6, zone: 'Main Dining', status: 'available', waiter: waiter1._id, x: 640, y: 40 },
    { num: 5, cap: 4, zone: 'Royal Alcove', status: 'occupied', waiter: waiter2._id, x: 40, y: 200 },
    { num: 6, cap: 2, zone: 'Royal Alcove', status: 'reserved', waiter: waiter2._id, x: 240, y: 200 },
    { num: 7, cap: 8, zone: 'Maharaja Booth', status: 'available', waiter: waiter2._id, x: 440, y: 200 },
    { num: 8, cap: 4, zone: 'Terrace Lounge', status: 'cleaning', waiter: waiter2._id, x: 640, y: 200 },
  ];

  const tables = [];
  for (const spec of tableSpecs) {
    const t = await Table.create({
      restaurantId: rest1._id,
      branchId: branch1._id,
      tableNumber: spec.num,
      label: `Table ${spec.num}`,
      capacity: spec.cap,
      floorZone: spec.zone,
      status: spec.status,
      assignedWaiterId: spec.waiter,
      position: { x: spec.x, y: spec.y },
    });
    await createOrRegenerateTableQR({ restaurant: rest1, table: t });
    tables.push(t);
  }

  await StaffAssignment.create([
    {
      restaurantId: rest1._id,
      branchId: branch1._id,
      waiterId: waiter1._id,
      tableIds: tables.slice(0, 4).map((t) => t._id),
      shiftName: 'Evening',
      assignedBy: receptionist1._id,
    },
    {
      restaurantId: rest1._id,
      branchId: branch1._id,
      waiterId: waiter2._id,
      tableIds: tables.slice(4, 8).map((t) => t._id),
      shiftName: 'Evening',
      assignedBy: receptionist1._id,
    },
  ]);

  // Categories
  const categories = await Category.create([
    { restaurantId: rest1._id, name: 'Soups', slug: 'soups', sortOrder: 1 },
    { restaurantId: rest1._id, name: 'Starters & Tandoor', slug: 'tandoor-starters', sortOrder: 2 },
    { restaurantId: rest1._id, name: 'Paneer Specials', slug: 'paneer-specials', sortOrder: 3 },
    { restaurantId: rest1._id, name: 'Sabji & Curries', slug: 'sabji-curries', sortOrder: 4 },
    { restaurantId: rest1._id, name: 'Chinese', slug: 'chinese', sortOrder: 5 },
    { restaurantId: rest1._id, name: 'Roti & Naan', slug: 'roti-naan', sortOrder: 6 },
    { restaurantId: rest1._id, name: 'Biryani & Rice', slug: 'dum-biryani-rice', sortOrder: 7 },
    { restaurantId: rest1._id, name: 'Juices & Beverages', slug: 'juices-beverages', sortOrder: 8 },
    { restaurantId: rest1._id, name: 'Desserts', slug: 'heritage-desserts', sortOrder: 9 },
  ]);

  const catMap = Object.fromEntries(categories.map((c) => [c.slug, c._id]));

  // Add-ons
  const addOns = await AddOn.create([
    { restaurantId: rest1._id, name: 'Extra Truffle Butter', priceINR: 65, isVeg: true, category: 'Topping' },
    { restaurantId: rest1._id, name: 'Roasted Garlic Chutney', priceINR: 45, isVeg: true, category: 'Dip' },
    { restaurantId: rest1._id, name: 'Extra Paneer Cubes', priceINR: 95, isVeg: true, category: 'Protein' },
    { restaurantId: rest1._id, name: 'Burhani Raita Bowl', priceINR: 85, isVeg: true, category: 'Side' },
    { restaurantId: rest1._id, name: 'Saffron Cream Drizzle', priceINR: 70, isVeg: true, category: 'Garnish' },
  ]);

  // Menu Items
  const menuItems = await MenuItem.create([
    // Soups
    {
      restaurantId: rest1._id,
      categoryId: catMap['soups'],
      name: 'Roasted Tomato Basil Shorba',
      description: 'Slow-simmered heirloom tomato soup tempered with crushed black pepper and fresh basil.',
      priceINR: 195,
      image: 'https://images.unsplash.com/photo-1547592166-23ac45744acd?auto=format&fit=crop&w=700&q=80',
      isVeg: true,
      spiceLevel: 'Mild',
      prepTimeMins: 10,
      isPopular: true,
      addOnIds: [addOns[0]._id],
    },
    {
      restaurantId: rest1._id,
      categoryId: catMap['soups'],
      name: 'Hot & Sour Vegetable Soup',
      description: 'Crisp garden vegetables, shiitake mushrooms, and soy-pepper broth topped with scallions.',
      priceINR: 215,
      image: 'https://images.unsplash.com/photo-1603105037880-880cd4edfb0d?auto=format&fit=crop&w=700&q=80',
      isVeg: true,
      spiceLevel: 'Spicy',
      prepTimeMins: 10,
    },
    {
      restaurantId: rest1._id,
      categoryId: catMap['soups'],
      name: 'Sweet Corn Chicken Veloute Soup',
      description: 'Silky sweet corn broth with shredded tender chicken and toasted white pepper.',
      priceINR: 245,
      image: 'https://images.unsplash.com/photo-1547592180-85f173990554?auto=format&fit=crop&w=700&q=80',
      isVeg: false,
      spiceLevel: 'Mild',
      prepTimeMins: 12,
    },
    // Starters & Tandoor
    {
      restaurantId: rest1._id,
      categoryId: catMap['tandoor-starters'],
      name: 'Smoked Paneer Tikka Angaar',
      description: 'Charcoal-grilled cottage cheese marinated in Kashmiri chili, hung curd, and ajwain.',
      priceINR: 395,
      image: 'https://images.unsplash.com/photo-1567188040759-fb8a883dc6d8?auto=format&fit=crop&w=700&q=80',
      isVeg: true,
      spiceLevel: 'Medium',
      prepTimeMins: 16,
      isPopular: true,
      tags: ['Chef Signature', 'Gluten Free'],
      variants: [
        { name: 'Half (4 pcs)', priceINR: 295 },
        { name: 'Full (8 pcs)', priceINR: 395 },
      ],
      addOnIds: [addOns[1]._id, addOns[2]._id],
    },
    {
      restaurantId: rest1._id,
      categoryId: catMap['tandoor-starters'],
      name: 'Old Delhi Murgh Malai Tikka',
      description: 'Melt-in-mouth chicken supreme glazed with cardamom, cream, and mild white pepper.',
      priceINR: 445,
      image: 'https://images.unsplash.com/photo-1599487488170-d11ec9c172f0?auto=format&fit=crop&w=700&q=80',
      isVeg: false,
      spiceLevel: 'Mild',
      prepTimeMins: 18,
      isPopular: true,
      tags: ['Bestseller'],
      variants: [
        { name: 'Regular (6 pcs)', priceINR: 445 },
        { name: 'Platter (10 pcs)', priceINR: 675 },
      ],
      addOnIds: [addOns[1]._id],
    },
    {
      restaurantId: rest1._id,
      categoryId: catMap['tandoor-starters'],
      name: 'Crispy Lotus Stem Honey Chili',
      description: 'Crisp lotus stem tossed in roasted sesame, star anise glaze, and spring scallions.',
      priceINR: 345,
      image: 'https://images.unsplash.com/photo-1601050690597-df0568f70950?auto=format&fit=crop&w=700&q=80',
      isVeg: true,
      spiceLevel: 'Spicy',
      prepTimeMins: 12,
      isPopular: false,
      tags: ['Crispy'],
      addOnIds: [addOns[1]._id],
    },
    // Paneer Specials
    {
      restaurantId: rest1._id,
      categoryId: catMap['paneer-specials'],
      name: 'Awadhi Paneer Lababdar',
      description: 'Silky cottage cheese medallions in rich cashew-tomato reduction with roasted cumin.',
      priceINR: 445,
      image: 'https://images.unsplash.com/photo-1631452180519-c014fe946bc7?auto=format&fit=crop&w=700&q=80',
      isVeg: true,
      spiceLevel: 'Medium',
      prepTimeMins: 15,
      isPopular: true,
      addOnIds: [addOns[0]._id, addOns[2]._id],
    },
    {
      restaurantId: rest1._id,
      categoryId: catMap['paneer-specials'],
      name: 'Kadai Paneer Masala',
      description: 'Soft paneer cubes tossed with charred bell peppers, onions, and freshly pounded coriander.',
      priceINR: 415,
      image: 'https://images.unsplash.com/photo-1565557623262-b51c2513a641?auto=format&fit=crop&w=700&q=80',
      isVeg: true,
      spiceLevel: 'Spicy',
      prepTimeMins: 14,
      isPopular: true,
      addOnIds: [addOns[0]._id, addOns[2]._id],
    },
    {
      restaurantId: rest1._id,
      categoryId: catMap['paneer-specials'],
      name: 'Lasooni Palak Paneer',
      description: 'Velvety spinach puree simmered with roasted garlic, fenugreek, and fresh malai paneer.',
      priceINR: 405,
      image: 'https://images.unsplash.com/photo-1618449840665-9ed506d73a34?auto=format&fit=crop&w=700&q=80',
      isVeg: true,
      spiceLevel: 'Mild',
      prepTimeMins: 14,
      addOnIds: [addOns[0]._id],
    },
    // Sabji & Curries
    {
      restaurantId: rest1._id,
      categoryId: catMap['sabji-curries'],
      name: '24-Hour Dal Makhani Royale',
      description: 'Slow-simmered black urad lentils finished overnight with white butter and heirloom tomato.',
      priceINR: 425,
      image: 'https://images.unsplash.com/photo-1546833999-b9f581a1996d?auto=format&fit=crop&w=700&q=80',
      isVeg: true,
      spiceLevel: 'Mild',
      prepTimeMins: 14,
      isPopular: true,
      tags: ['Must Try', 'Signature'],
      addOnIds: [addOns[0]._id],
    },
    {
      restaurantId: rest1._id,
      categoryId: catMap['sabji-curries'],
      name: 'Aloo Gobhi Adraki Sabji',
      description: 'Florets of cauliflower and baby potatoes sautéed with ginger juliennes, cumin, and turmeric.',
      priceINR: 335,
      image: 'https://images.unsplash.com/photo-1585937421612-70a008356fbe?auto=format&fit=crop&w=700&q=80',
      isVeg: true,
      spiceLevel: 'Medium',
      prepTimeMins: 15,
    },
    {
      restaurantId: rest1._id,
      categoryId: catMap['sabji-curries'],
      name: 'Bhindi Masala Do Pyaza',
      description: 'Crisp okra stir-fried with caramelized onions, amchur, and toasted fennel seeds.',
      priceINR: 345,
      image: 'https://images.unsplash.com/photo-1565557623262-b51c2513a641?auto=format&fit=crop&w=700&q=80',
      isVeg: true,
      spiceLevel: 'Medium',
      prepTimeMins: 14,
    },
    {
      restaurantId: rest1._id,
      categoryId: catMap['sabji-curries'],
      name: 'Purani Dilli Butter Chicken',
      description: 'Tandoor-roasted chicken tikka simmered in velvety fenugreek and San Marzano makhani gravy.',
      priceINR: 525,
      image: 'https://images.unsplash.com/photo-1603894584373-5ac82b2ae398?auto=format&fit=crop&w=700&q=80',
      isVeg: false,
      spiceLevel: 'Medium',
      prepTimeMins: 18,
      isPopular: true,
      tags: ['Bestseller'],
      variants: [
        { name: 'Boneless', priceINR: 525 },
        { name: 'Bone-in Classic', priceINR: 495 },
      ],
      addOnIds: [addOns[0]._id, addOns[3]._id],
    },
    {
      restaurantId: rest1._id,
      categoryId: catMap['sabji-curries'],
      name: 'Rajasthani Laal Maas',
      description: 'Tender lamb slow-braised with Mathania red chilies, smoked cloves, and desi ghee.',
      priceINR: 625,
      image: 'https://images.unsplash.com/photo-1585937421612-70a008356fbe?auto=format&fit=crop&w=700&q=80',
      isVeg: false,
      spiceLevel: 'Spicy',
      prepTimeMins: 22,
      tags: ['Chef Special'],
      addOnIds: [addOns[3]._id],
    },
    // Chinese
    {
      restaurantId: rest1._id,
      categoryId: catMap['chinese'],
      name: 'Wok-Tossed Veg Hakka Noodles',
      description: 'Street-style noodles tossed over high flame with shredded cabbage, peppers, and soy.',
      priceINR: 295,
      image: 'https://images.unsplash.com/photo-1585032226651-759b368d7246?auto=format&fit=crop&w=700&q=80',
      isVeg: true,
      spiceLevel: 'Medium',
      prepTimeMins: 12,
      isPopular: true,
    },
    {
      restaurantId: rest1._id,
      categoryId: catMap['chinese'],
      name: 'Crispy Veg Manchurian Gravy',
      description: 'Golden vegetable dumplings simmered in garlic-ginger soy reduction with spring onions.',
      priceINR: 325,
      image: 'https://images.unsplash.com/photo-1626776876729-bab4369a5a5a?auto=format&fit=crop&w=700&q=80',
      isVeg: true,
      spiceLevel: 'Medium',
      prepTimeMins: 14,
    },
    {
      restaurantId: rest1._id,
      categoryId: catMap['chinese'],
      name: 'Chilli Paneer Dry',
      description: 'Crisp cottage cheese tossed in fiery wok sauce with green chilies, capsicum, and garlic.',
      priceINR: 365,
      image: 'https://images.unsplash.com/photo-1567188040759-fb8a883dc6d8?auto=format&fit=crop&w=700&q=80',
      isVeg: true,
      spiceLevel: 'Spicy',
      prepTimeMins: 14,
      isPopular: true,
    },
    {
      restaurantId: rest1._id,
      categoryId: catMap['chinese'],
      name: 'Schezwan Chicken Fried Rice',
      description: 'Smoky wok-fried rice with tender chicken strips, egg, and house-made Schezwan chili oil.',
      priceINR: 375,
      image: 'https://images.unsplash.com/photo-1603133872878-684f208fb84b?auto=format&fit=crop&w=700&q=80',
      isVeg: false,
      spiceLevel: 'Spicy',
      prepTimeMins: 14,
    },
    // Roti & Naan
    {
      restaurantId: rest1._id,
      categoryId: catMap['roti-naan'],
      name: 'Tandoori Butter Roti',
      description: 'Crisp whole wheat clay-oven roti finished with a generous brush of cultured butter.',
      priceINR: 55,
      image: 'https://images.unsplash.com/photo-1626074353765-517a681e40be?auto=format&fit=crop&w=700&q=80',
      isVeg: true,
      spiceLevel: 'Mild',
      prepTimeMins: 6,
      isPopular: true,
      variants: [
        { name: 'Plain Tandoori', priceINR: 45 },
        { name: 'Butter Brushed', priceINR: 55 },
      ],
    },
    {
      restaurantId: rest1._id,
      categoryId: catMap['roti-naan'],
      name: 'Homestyle Tawa Phulka Roti',
      description: 'Soft puffed whole wheat flatbread cooked fresh on iron griddle (2 pcs).',
      priceINR: 60,
      image: 'https://images.unsplash.com/photo-1604908176997-125f25cc6f3d?auto=format&fit=crop&w=700&q=80',
      isVeg: true,
      spiceLevel: 'Mild',
      prepTimeMins: 6,
    },
    {
      restaurantId: rest1._id,
      categoryId: catMap['roti-naan'],
      name: 'Roasted Garlic & Coriander Naan',
      description: 'Hand-stretched sourdough naan blistered in clay tandoor and brushed with cultured butter.',
      priceINR: 115,
      image: 'https://images.unsplash.com/photo-1626074353765-517a681e40be?auto=format&fit=crop&w=700&q=80',
      isVeg: true,
      spiceLevel: 'Mild',
      prepTimeMins: 8,
      isPopular: true,
      addOnIds: [addOns[0]._id],
    },
    {
      restaurantId: rest1._id,
      categoryId: catMap['roti-naan'],
      name: 'Flaky Truffle Lachha Paratha',
      description: 'Multi-layered whole wheat spiral bread crisped on tawa with black truffle oil.',
      priceINR: 135,
      image: 'https://images.unsplash.com/photo-1604908176997-125f25cc6f3d?auto=format&fit=crop&w=700&q=80',
      isVeg: true,
      spiceLevel: 'Mild',
      prepTimeMins: 9,
      addOnIds: [addOns[0]._id],
    },
    // Biryani & Rice
    {
      restaurantId: rest1._id,
      categoryId: catMap['dum-biryani-rice'],
      name: 'Hyderabadi Zafrani Chicken Dum Biryani',
      description: 'Aged basmati rice sealed in clay handi with saffron milk, caramelized onions, and mint.',
      priceINR: 545,
      image: 'https://images.unsplash.com/photo-1563379091339-03b21ab4a4f8?auto=format&fit=crop&w=700&q=80',
      isVeg: false,
      spiceLevel: 'Medium',
      prepTimeMins: 20,
      isPopular: true,
      tags: ['Served with Raita'],
      addOnIds: [addOns[3]._id, addOns[4]._id],
    },
    {
      restaurantId: rest1._id,
      categoryId: catMap['dum-biryani-rice'],
      name: 'Subz Nizami Tarkari Biryani',
      description: 'Fragrant basmati layered with charred baby potatoes, jackfruit, saffron, and rose water.',
      priceINR: 445,
      image: 'https://images.unsplash.com/photo-1589302168068-964664d93dc0?auto=format&fit=crop&w=700&q=80',
      isVeg: true,
      spiceLevel: 'Medium',
      prepTimeMins: 18,
      isPopular: false,
      addOnIds: [addOns[3]._id],
    },
    {
      restaurantId: rest1._id,
      categoryId: catMap['dum-biryani-rice'],
      name: 'Jeera Basmati Rice',
      description: 'Fluffy long-grain basmati rice tempered with roasted cumin seeds and pure desi ghee.',
      priceINR: 225,
      image: 'https://images.unsplash.com/photo-1596797038530-2c107229654b?auto=format&fit=crop&w=700&q=80',
      isVeg: true,
      spiceLevel: 'Mild',
      prepTimeMins: 10,
    },
    // Juices & Beverages
    {
      restaurantId: rest1._id,
      categoryId: catMap['juices-beverages'],
      name: 'Fresh Watermelon Mint Juice',
      description: 'Cold-pressed sweet watermelon juice muddled with garden mint and black salt.',
      priceINR: 165,
      image: 'https://images.unsplash.com/photo-1589733955941-5eeaf752f6dd?auto=format&fit=crop&w=700&q=80',
      isVeg: true,
      spiceLevel: 'Mild',
      prepTimeMins: 5,
      isPopular: true,
    },
    {
      restaurantId: rest1._id,
      categoryId: catMap['juices-beverages'],
      name: 'Fresh Valencia Orange Juice',
      description: '100% freshly squeezed sun-ripened oranges served chilled with zero added sugar.',
      priceINR: 185,
      image: 'https://images.unsplash.com/photo-1613478223719-2ab802602423?auto=format&fit=crop&w=700&q=80',
      isVeg: true,
      spiceLevel: 'Mild',
      prepTimeMins: 5,
    },
    {
      restaurantId: rest1._id,
      categoryId: catMap['juices-beverages'],
      name: 'Alphonso Mango & Cardamom Lassi',
      description: 'Chilled artisanal yogurt churned with Ratnagiri Alphonso puree and pistachio dust.',
      priceINR: 195,
      image: 'https://images.unsplash.com/photo-1571091718767-18b5b1457add?auto=format&fit=crop&w=700&q=80',
      isVeg: true,
      spiceLevel: 'Mild',
      prepTimeMins: 5,
      isPopular: true,
      addOnIds: [addOns[4]._id],
    },
    {
      restaurantId: rest1._id,
      categoryId: catMap['juices-beverages'],
      name: 'Smoked Kokum & Mint Cooler',
      description: 'Tangy coastal kokum reduction shaken with crushed mint, rock salt, and sparkling soda.',
      priceINR: 175,
      image: 'https://images.unsplash.com/photo-1513558161293-cdaf765ed2fd?auto=format&fit=crop&w=700&q=80',
      isVeg: true,
      spiceLevel: 'Mild',
      prepTimeMins: 5,
    },
    // Desserts
    {
      restaurantId: rest1._id,
      categoryId: catMap['heritage-desserts'],
      name: 'Warm Shahi Gulab Jamun Cheesecake',
      description: 'Cardamom-infused cheesecake topped with saffron syrup and warm pistachio gulab jamun.',
      priceINR: 285,
      image: 'https://images.unsplash.com/photo-1589119908995-c6837fa14848?auto=format&fit=crop&w=700&q=80',
      isVeg: true,
      spiceLevel: 'Mild',
      prepTimeMins: 10,
      isPopular: true,
      addOnIds: [addOns[4]._id],
    },
    {
      restaurantId: rest1._id,
      categoryId: catMap['heritage-desserts'],
      name: 'Kesar Pista Rasmalai',
      description: 'Soft cottage cheese dumplings soaked in chilled saffron-cardamom milk with pistachios.',
      priceINR: 225,
      image: 'https://images.unsplash.com/photo-1666190092159-3171cf0fbb12?auto=format&fit=crop&w=700&q=80',
      isVeg: true,
      spiceLevel: 'Mild',
      prepTimeMins: 6,
    },
  ]);

  // Seed Orders across KDS statuses + historical days for rich analytics
  const now = Date.now();
  const buildOrder = (idx, table, itemEntries, status, hoursAgo, paymentStatus = 'pending') => {
    const builtItems = itemEntries.map(({ item, qty, notes = '' }) => ({
      restaurantId: rest1._id,
      menuItemId: item._id,
      name: item.name,
      image: item.image,
      isVeg: item.isVeg,
      unitPriceINR: item.priceINR,
      quantity: qty,
      specialInstructions: notes,
      lineTotalINR: item.priceINR * qty,
    }));
    const subtotalINR = builtItems.reduce((a, b) => a + b.lineTotalINR, 0);
    const taxAmountINR = Number((subtotalINR * 0.05).toFixed(2));
    const serviceChargeINR = Number((subtotalINR * 0.05).toFixed(2));
    const totalAmountINR = Number((subtotalINR + taxAmountINR + serviceChargeINR).toFixed(2));
    const created = new Date(now - hoursAgo * 3600 * 1000);

    return {
      restaurantId: rest1._id,
      branchId: branch1._id,
      tableId: table._id,
      tableNumber: table.tableNumber,
      orderNumber: `TF-010${idx}`,
      sessionId: `seed_sess_${table.tableNumber}_${idx}`,
      items: builtItems,
      subtotalINR,
      taxAmountINR,
      serviceChargeINR,
      totalAmountINR,
      status,
      paymentStatus,
      paymentMethod: paymentStatus === 'paid' ? (idx % 2 === 0 ? 'razorpay' : 'cash') : 'pending',
      specialInstructions: idx === 1 ? 'Extra crispy naan, less oil in dal' : '',
      assignedWaiterId: table.assignedWaiterId,
      createdAt: created,
      updatedAt: created,
      acceptedAt: ['accepted', 'preparing', 'ready', 'served', 'completed'].includes(status) ? created : undefined,
      preparingAt: ['preparing', 'ready', 'served', 'completed'].includes(status) ? created : undefined,
      readyAt: ['ready', 'served', 'completed'].includes(status) ? created : undefined,
      completedAt: status === 'completed' ? created : undefined,
    };
  };

  const createdOrders = await Order.create([
    buildOrder(1, tables[0], [{ item: menuItems[0], qty: 1 }, { item: menuItems[3], qty: 1 }, { item: menuItems[9], qty: 2 }], 'new', 0.08),
    buildOrder(2, tables[1], [{ item: menuItems[4], qty: 1 }, { item: menuItems[7], qty: 1 }, { item: menuItems[11], qty: 2 }], 'preparing', 0.25),
    buildOrder(3, tables[2], [{ item: menuItems[1], qty: 1 }, { item: menuItems[5], qty: 1 }, { item: menuItems[10], qty: 2 }], 'ready', 0.4),
    buildOrder(4, tables[4], [{ item: menuItems[6], qty: 1 }, { item: menuItems[9], qty: 3 }, { item: menuItems[13], qty: 2 }], 'accepted', 0.15),
    buildOrder(5, tables[3], [{ item: menuItems[4], qty: 2 }, { item: menuItems[7], qty: 1 }], 'completed', 4, 'paid'),
    buildOrder(6, tables[6], [{ item: menuItems[0], qty: 2 }, { item: menuItems[3], qty: 2 }, { item: menuItems[13], qty: 3 }], 'completed', 26, 'paid'),
    buildOrder(7, tables[1], [{ item: menuItems[7], qty: 2 }, { item: menuItems[11], qty: 2 }], 'completed', 50, 'paid'),
    buildOrder(8, tables[2], [{ item: menuItems[6], qty: 1 }, { item: menuItems[4], qty: 1 }], 'completed', 74, 'paid'),
    buildOrder(9, tables[0], [{ item: menuItems[5], qty: 2 }, { item: menuItems[9], qty: 4 }], 'completed', 98, 'paid'),
    buildOrder(10, tables[4], [{ item: menuItems[1], qty: 2 }, { item: menuItems[3], qty: 1 }], 'completed', 122, 'paid'),
  ]);

  // Link activeOrderId on occupied tables
  await Table.findByIdAndUpdate(tables[0]._id, { activeOrderId: createdOrders[0]._id, currentSessionId: createdOrders[0].sessionId });
  await Table.findByIdAndUpdate(tables[1]._id, { activeOrderId: createdOrders[1]._id, currentSessionId: createdOrders[1].sessionId });
  await Table.findByIdAndUpdate(tables[2]._id, { activeOrderId: createdOrders[2]._id, currentSessionId: createdOrders[2].sessionId });
  await Table.findByIdAndUpdate(tables[4]._id, { activeOrderId: createdOrders[3]._id, currentSessionId: createdOrders[3].sessionId });

  // Create payments & invoices for paid orders
  for (const ord of createdOrders.filter((o) => o.paymentStatus === 'paid')) {
    const pay = await Payment.create({
      restaurantId: rest1._id,
      branchId: branch1._id,
      orderId: ord._id,
      tableId: ord.tableId,
      tableNumber: ord.tableNumber,
      paymentCategory: 'order',
      amountINR: ord.totalAmountINR,
      method: ord.paymentMethod,
      status: 'captured',
      razorpayOrderId: ord.paymentMethod === 'razorpay' ? `order_seed_${ord.orderNumber}` : '',
      razorpayPaymentId: ord.paymentMethod === 'razorpay' ? `pay_seed_${ord.orderNumber}` : '',
      receipt: `rcpt_${ord.orderNumber}`,
      paidAt: ord.createdAt,
    });
    await createInvoiceForOrder({ order: ord, payment: pay });
  }

  // Service Requests (1 active pending, 1 escalated to show receptionist workflow, 1 completed)
  await ServiceRequest.create([
    {
      restaurantId: rest1._id,
      branchId: branch1._id,
      tableId: tables[0]._id,
      tableNumber: 1,
      type: 'water',
      details: 'Chilled copper carafe water for 2 guests',
      status: 'pending',
      assignedWaiterId: waiter1._id,
      escalationDeadline: new Date(Date.now() + 55 * 1000),
    },
    {
      restaurantId: rest1._id,
      branchId: branch1._id,
      tableId: tables[4]._id,
      tableNumber: 5,
      type: 'bill',
      details: 'Ready for split card/UPI settlement',
      status: 'escalated',
      priority: 'urgent',
      escalatedToReceptionist: true,
      escalatedAt: new Date(Date.now() - 25 * 1000),
      assignedWaiterId: waiter2._id,
      escalationDeadline: new Date(Date.now() - 25 * 1000),
    },
    {
      restaurantId: rest1._id,
      branchId: branch1._id,
      tableId: tables[1]._id,
      tableNumber: 2,
      type: 'waiter',
      details: 'Need extra serving spoons and lime wedges',
      status: 'completed',
      assignedWaiterId: waiter1._id,
      escalationDeadline: new Date(Date.now() - 1800 * 1000),
      acceptedAt: new Date(Date.now() - 1780 * 1000),
      completedAt: new Date(Date.now() - 1700 * 1000),
    },
  ]);

  // Reviews
  await Review.create([
    {
      restaurantId: rest1._id,
      tableId: tables[1]._id,
      tableNumber: 2,
      rating: 5,
      foodRating: 5,
      serviceRating: 5,
      ambianceRating: 5,
      customerName: 'Ananya Sharma',
      comment: 'Scanning the QR at our table and watching our Dal Makhani progress live was seamless!',
    },
    {
      restaurantId: rest1._id,
      tableId: tables[3]._id,
      tableNumber: 4,
      rating: 5,
      foodRating: 5,
      serviceRating: 4,
      ambianceRating: 5,
      customerName: 'Rohan Malhotra',
      comment: 'Requested water from my phone and Arjun arrived in 20 seconds. Incredible hospitality.',
    },
  ]);

  // 3. Second Tenant Restaurant (to prove strict multi-tenant isolation)
  const owner2 = await User.create({
    name: 'Kabir Bedi',
    email: 'owner@saffroncourtyard.in',
    password: 'Password@123',
    phone: '+91 98111 77889',
    role: 'restaurant_owner',
  });

  const rest2 = await Restaurant.create({
    name: 'Saffron Courtyard',
    slug: 'saffron-courtyard',
    tagline: 'Contemporary Coastal & Tandoor Kitchen',
    cuisine: ['Coastal Indian', 'Seafood', 'Tandoor'],
    phone: '+91 80 4120 8899',
    email: 'owner@saffroncourtyard.in',
    address: { street: '22 Indiranagar 100ft Rd', city: 'Bengaluru', state: 'Karnataka', country: 'India' },
    ownerId: owner2._id,
    status: 'trial',
  });

  const sub2 = await Subscription.create({
    restaurantId: rest2._id,
    planId: starterPlan._id,
    planName: 'Starter',
    billingCycle: 'monthly',
    amountINR: starterPlan.monthlyPriceINR,
    status: 'trial',
  });
  rest2.subscriptionId = sub2._id;
  await rest2.save();

  owner2.restaurantId = rest2._id;
  await owner2.save();

  const rest2Cat = await Category.create({
    restaurantId: rest2._id,
    name: 'Coastal Specials',
    slug: 'coastal-specials',
    sortOrder: 1,
  });

  await MenuItem.create({
    restaurantId: rest2._id,
    categoryId: rest2Cat._id,
    name: 'Malabar Prawn Moilee',
    description: 'Fresh tiger prawns simmered in coconut milk, curry leaves, and turmeric.',
    priceINR: 585,
    image: 'https://images.unsplash.com/photo-1559847844-5315695dadae?auto=format&fit=crop&w=700&q=80',
    isVeg: false,
    isPopular: true,
  });

  for (let i = 1; i <= 3; i++) {
    const t = await Table.create({
      restaurantId: rest2._id,
      tableNumber: i,
      label: `Table ${i}`,
      capacity: 4,
      floorZone: 'Garden',
    });
    await createOrRegenerateTableQR({ restaurant: rest2, table: t });
  }

  return { skipped: false, restaurantSlug: rest1.slug };
};
