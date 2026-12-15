# TABLEFLOW — Restaurant QR Ordering & Hospitality Management SaaS

**TABLEFLOW** is a multi-tenant MERN SaaS platform that digitizes restaurant dining with table-specific dynamic QR codes, a mobile-first guest ordering & Razorpay checkout app, a 5-column Kitchen Display System (KDS), a 60-second SLA Waiter Desk with automatic server-side Receptionist escalation, a Restaurant Owner Admin Console, and a SaaS Super Admin Governance Panel.

---

## Color System & Visual Identity
- **Primary Wine / Burgundy**: `#722f37` (Deep Burgundy `#592128`)
- **Warm Cream / Parchment**: `#e8dcc6`
- **Warm Taupe / Sandstone**: `#b7a89a`
- **Warm Gold Highlight**: `#D5A64A`
- **Dark Espresso Ink**: `#35251E`
- **Typography**: `Playfair Display` (Editorial Headings) + `Inter` (UI)

---

## Quick Start & Installation

### 1. Prerequisites
- **Node.js** 18+ (tested on v24.18.1)
- **MongoDB** (optional — if local MongoDB is not running and `FALLBACK_MEMORY_DB=true` in `server/.env`, TABLEFLOW automatically boots an isolated `mongodb-memory-server` instance!)

### 2. Environment Setup
Copy `.env.example` to `server/.env` if customizing ports or keys:
```bash
cp .env.example server/.env
```
Default ports:
- Backend API + Socket.IO: `http://localhost:5005`
- Frontend Vite Dev Server: `http://localhost:5173`

### 3. Install Dependencies
```bash
npm run install:all
```

### 4. Seed Demo Data (Auto-runs on first boot if empty, or force re-seed)
```bash
npm run seed
```

### 5. Run Full-Stack Development Server
```bash
npm run dev
```

---

## Demo Credentials & Test URLs

### Customer QR Ordering (No Login Required)
- **Royal Spice Pavilion — Table 1**: `http://localhost:5173/restaurant/royal-spice/table/1`
- **Royal Spice Pavilion — Table 2**: `http://localhost:5173/restaurant/royal-spice/table/2`
- **Second Tenant (Saffron Courtyard — Table 1)**: `http://localhost:5173/restaurant/saffron-courtyard/table/1`

### Staff & Admin Accounts (Password for all: `Password@123`)
| Role | Email | Route |
|---|---|---|
| **SaaS Super Admin** | `superadmin@tableflow.in` | `/dashboard/super-admin` |
| **Restaurant Owner** | `owner@royalspice.in` | `/dashboard/owner` |
| **Manager** | `manager@royalspice.in` | `/dashboard/owner` |
| **Kitchen Chef (KDS)** | `kitchen@royalspice.in` | `/dashboard/kitchen` |
| **Waiter (Arjun)** | `waiter@royalspice.in` | `/dashboard/waiter` |
| **Waiter (Priya)** | `waiter2@royalspice.in` | `/dashboard/waiter` |
| **Receptionist** | `reception@royalspice.in` | `/dashboard/receptionist` |

*(The `/login` page also includes 1-click Demo Role buttons for instant testing.)*

---

## Key Architecture Highlights
1. **Strict Multi-Tenant Isolation**: Every tenant document (`Branch`, `Table`, `QRCode`, `Category`, `MenuItem`, `AddOn`, `Order`, `ServiceRequest`, `Payment`, `Invoice`, `Notification`, `Review`) is scoped by `restaurantId` and enforced by `requireTenantScope` middleware.
2. **Server-Side 60s Service Request Escalation (`server/services/escalationService.js`)**: Uses persistent MongoDB `escalationDeadline` timestamps, exact `setTimeout` timers recovered on server boot, and a 5-second sweep loop to atomically transition unaccepted requests to `escalated` and notify the Receptionist via Socket.IO.
3. **Dynamic QR Code Engine (`server/services/qrService.js`)**: Generates per-table QR tokens, inline PNGs, printable A5 branded PDF table cards (`pdfkit`), and bulk ZIP archives (`archiver`).
4. **Razorpay & Cloudinary Ready with Zero-Friction Local Modes**: Works out-of-the-box with built-in Razorpay Test Mode HMAC verification and local `/uploads` media storage, and upgrades seamlessly when live `RAZORPAY_*` or `CLOUDINARY_*` keys are supplied in `server/.env`.

---

## Global Production Deployment

### Option A — Single-Service Hosting (Render / Railway / VPS)
1. **Build Command**: `npm run install:all && npm run build`
2. **Start Command**: `npm start` (Express serves the built `client/dist` SPA, `/api/*`, `/uploads/*`, and Socket.IO from one public domain, included in `render.yaml`).
3. **Environment Variables**:
   - `NODE_ENV=production`
   - `MONGODB_URI` (MongoDB Atlas `mongodb+srv://...` with Network Access `0.0.0.0/0` allowed on Atlas)
   - `FALLBACK_MEMORY_DB=false`
   - `JWT_SECRET` (strong random secret)
   - `JWT_EXPIRES_IN=never` (keeps staff/owners logged in until explicit logout)
   - `CLIENT_URL` & `PUBLIC_APP_URL` (your public `https://...` URL, e.g. `https://tableflow.onrender.com`)
   - Optional live keys: `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_SIMULATION_MODE=false`

### Option B — Split Frontend (Vercel) + Backend (Render / Railway)
1. Deploy `client/` to Vercel (`client/vercel.json` handles SPA rewrites) with:
   - `VITE_API_URL=https://your-api.onrender.com`
   - `VITE_SOCKET_URL=https://your-api.onrender.com`
2. Deploy `server/` to Render/Railway with `CLIENT_URL=https://your-frontend.vercel.app` and `PUBLIC_APP_URL=https://your-frontend.vercel.app`.
