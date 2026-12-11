# Careflow — Smart Appointment & Queue Management

Careflow is a role-based clinic operations application with a React/Vite dashboard and an Express/MongoDB API. Admins manage the care team, appointment slots, bookings, and leave decisions. Doctors see their own patients and schedule, update queue status, request leave, and maintain their profile. Authenticated Socket.IO events keep open dashboards refreshed when clinic activity changes.

## Requirements

- Node.js 20+
- MongoDB 6+ (local or hosted)
- npm

## Windows quick start

Double-click `start.bat` in the project root. It opens the backend and frontend in separate terminals, waits briefly, and launches the app in your default browser.

## Setup

1. Copy `backend/.env.example` to `backend/.env` and set `MONGO_URI`, a unique random `JWT_SECRET` (at least 32 characters), and `ADMIN_NAME`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD`. Use a unique admin password of at least 12 characters; do not commit `.env`.
2. MongoDB must run as a replica set because booking and queue updates use transactions. For a local MongoDB installation, initialize the configured `rs0` replica set once:

   ```sh
   cd backend
   npm run db:init-replica
   ```

   Wait a few seconds after initialization before continuing.
3. Install backend dependencies and seed the first administrator:

   ```sh
   cd backend
   npm install
   npm run seed:admin
   ```

   The seed script creates one admin and refuses to overwrite an existing account.
4. In `backend`, start the API:

   ```sh
   npm run dev
   ```

5. In a separate terminal, install frontend dependencies and run Vite:

   ```sh
   cd frontend
   npm install
   npm run dev
   ```

   Open `http://localhost:5173` and sign in with the seeded administrator. Admins create doctor accounts from **Doctors**; doctors can then sign in with those credentials.

For hosted deployments, set `FRONTEND_ORIGIN` to the allowed frontend origin(s). Set `VITE_API_URL` and `VITE_SOCKET_URL` in the frontend build environment if the API is not at `http://localhost:5000`.

## Included workflows

- JWT sign-in with bcrypt password hashing and role-based API access.
- Admin dashboard metrics, doctor creation/editing/activation, booking for registered customers, slot creation/deactivation, appointment cancellation, and leave approval/rejection.
- Doctor-specific appointment and queue view, status changes, leave requests, and profile editing.
- MongoDB persistence with a unique slot/time index, capacity-guarded atomic booking, queue numbers, and real-time update notifications.
- Responsive clinic dashboard and searchable appointment/doctor tables.

## API outline

- `POST /api/auth/login`, `GET /api/auth/me`, `PATCH /api/auth/profile` (admin)
- `GET /api/admin/dashboard`, `GET|POST|PATCH /api/admin/doctors`
- `GET|POST /api/admin/slots`, `PATCH /api/admin/slots/:id/status`
- `GET|POST /api/admin/bookings`, `PATCH /api/admin/bookings/:id/cancel`
- `GET /api/admin/leaves`, `PATCH /api/admin/leaves/:id/review`
- `GET /api/doctors/dashboard`, `GET /api/doctors/appointments/me`, `PATCH /api/doctors/appointments/:id/status`
- `GET /api/doctors/:id/slots`, `POST /api/doctors/leave`
- `GET /api/bookings/my`, `PATCH /api/bookings/:id/cancel` (customer)
- `GET /api/health`

## Notes

The current app is a clinic staff console. Admins can book appointments for existing registered customers; the patient-facing booking UI is not included. Password reset email delivery requires Resend configuration. Audit history and production deployment automation are not included. MongoDB must be running and reachable before starting the API; no permanent mock data is used.
