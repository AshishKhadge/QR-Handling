# TABLEFLOW API Documentation

Base URL: `/api`

## 1. Authentication (`/api/auth`)
- `POST /api/auth/register-restaurant` — Registers a new restaurant tenant, owner account, main branch, trial subscription, and 4 starter QR tables.
- `POST /api/auth/login` — Authenticates user and returns JWT + user + restaurant profile.
- `GET /api/auth/me` — Returns current authenticated user, restaurant, and subscription (`Authorization: Bearer <token>`).
- `POST /api/auth/logout` — Ends session.
- `POST /api/auth/forgot-password` — Generates password reset token.
- `POST /api/auth/reset-password` — Resets password using token.

## 2. Public & Customer QR Ordering (`/api/public`)
- `GET /api/public/plans` — Lists active configurable SaaS pricing plans in INR.
- `GET /api/public/demo-showcase` — Returns demo restaurant tables, menu, and orders for landing showcase.
- `GET /api/public/qr/:token` — Resolves unique QR token and increments scan counter.
- `GET /api/public/restaurant/:restaurantSlug/table/:tableId` — Loads restaurant branding, table context, categories, menu items, add-ons, and reviews.
- `GET /api/public/restaurant/:restaurantSlug/table/:tableId/session?sessionId=...` — Loads customer's session orders and service requests.
- `POST /api/public/restaurant/:restaurantSlug/table/:tableId/orders` — Places a new order, marks table occupied, creates persistent notifications, and emits `order:new`.
- `POST /api/public/restaurant/:restaurantSlug/table/:tableId/service-requests` — Creates a service request (`water`, `waiter`, `bill`, `cleaning`, `other`), schedules server-side 60s escalation timer, and emits `request:new`.
- `POST /api/public/restaurant/:restaurantSlug/table/:tableId/reviews` — Submits post-dining star ratings and feedback.
- `POST /api/public/orders/:orderId/pay/initiate` — Initiates Razorpay order or records Cash settlement and generates GST `Invoice`.
- `POST /api/public/orders/:orderId/pay/verify` — Verifies Razorpay HMAC signature, marks order `paid`, generates GST `Invoice`, and emits `payment:success`.

## 3. Kitchen & Orders (`/api/orders`) [Protected, Tenant-Scoped]
- `GET /api/orders` — Fetches orders and grouped KDS columns (`new`, `accepted`, `preparing`, `ready`, `completed`).
- `PATCH /api/orders/:orderId/status` — Transitions order status (`accepted`, `preparing`, `ready`, `served`, `completed`, `cancelled`) and notifies customer, waiter, and receptionist via Socket.IO.

## 4. Waiter & Receptionist Service Desk (`/api/service-requests`) [Protected, Tenant-Scoped]
- `GET /api/service-requests/waiter` — Returns assigned tables, live requests, and active orders.
- `GET /api/service-requests/receptionist` — Returns all tables, requests (including escalated), waiter roster, and active orders.
- `POST /api/service-requests/:requestId/accept` — Waiter claims/accepts request and cancels escalation timer.
- `PATCH /api/service-requests/:requestId/status` — Transitions request (`in_progress`, `completed`, `rejected`).
- `POST /api/service-requests/:requestId/assign` — Receptionist assigns an escalated/pending request to an available waiter.
- `PATCH /api/service-requests/waiter/availability` — Toggles waiter availability (`isAvailable`).

## 5. Restaurant Owner Management (`/api/restaurant`) [Protected, Owner/Manager]
- `GET /api/restaurant/overview` — Returns KPIs, 7-day revenue, peak hours, popular dishes, staff performance, and reviews.
- `PATCH /api/restaurant/profile` — Updates restaurant branding, GST/service charge rates, and settings.
- `POST /api/restaurant/upload` — Uploads image via Cloudinary (or local `/uploads` fallback).
- `GET/POST/PATCH/DELETE /api/restaurant/branches` — Multi-branch CRUD.
- `GET/POST/PATCH/DELETE /api/restaurant/tables` — Table CRUD with automatic QR generation.
- `POST /api/restaurant/tables/:tableId/qr/regenerate` — Rotates QR token for a table.
- `GET /api/restaurant/tables/:tableId/qr/download?format=png|pdf` — Downloads QR PNG or printable A5 PDF table card.
- `GET /api/restaurant/qr/download-all` — Streams ZIP archive of all table QR PNGs and PDF cards.
- `GET /api/restaurant/menu` & `POST/PATCH/DELETE /api/restaurant/categories|menu-items|addons` — Menu builder CRUD.
- `GET/POST/PATCH /api/restaurant/staff` & `POST /api/restaurant/staff/assign-tables` — Staff & table assignment management.
- `GET /api/restaurant/financials` — Returns order history, captured payments, and GST invoices.

## 6. SaaS Super Admin (`/api/super-admin`) [Protected, Super Admin]
- `GET /api/super-admin/overview` — Platform MRR, GMV, restaurants, subscriptions, plans, payments, and users.
- `PATCH /api/super-admin/restaurants/:restaurantId/status` — Activate, trial, or suspend a restaurant tenant.
- `PATCH /api/super-admin/subscriptions/:subscriptionId` — Update restaurant subscription plan/status.
- `PATCH /api/super-admin/plans/:planId` — Configure Starter/Professional/Enterprise INR pricing and limits.
- `PATCH /api/super-admin/users/:userId/status` — Activate or suspend platform users.

## 7. Real-Time Socket.IO Events
- Client emits: `join:table` (`{ restaurantId, tableId }`), `join:staff` (`{ restaurantId, role, userId }`)
- Server emits: `order:new`, `order:accepted`, `order:preparing`, `order:ready`, `order:completed`, `order:status`, `request:new`, `request:accepted`, `request:escalated`, `request:assigned`, `request:updated`, `payment:success`, `table:updated`, `staff:availability`, `review:new`
