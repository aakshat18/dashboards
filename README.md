# Careflow — Smart Appointment & Queue Management

Careflow is a role-based clinic operations application with a React/Vite dashboard and an Express/MongoDB API. Admins manage the care team, appointment slots, bookings, and leave decisions. Doctors see their own patients and schedule, update queue status, request leave, and maintain their profile. Authenticated Socket.IO events keep open dashboards refreshed when clinic activity changes.

## Requirements

- Node.js 20+
- MongoDB 6+ (local or hosted)
- npm

## Windows quick start

Double-click `start.bat` in the project root. It opens the backend and frontend in separate terminals, waits briefly, and launches the app in your default browser.

## Setup

1. Copy `.env.example` to `.env` in the project root and set `MONGODB_URI`, a unique random `JWT_SECRET` (at least 32 characters), and the initial admin name, email, and password. Use a unique admin password of at least 12 characters; do not commit `.env`.
2. Install backend dependencies and seed the first administrator:

   ```sh
   cd backend
   npm install
   npm run seed:admin
   ```

   The seed script creates one admin and refuses to overwrite an existing account.
3. In `backend`, start the API:

   ```sh
   npm run dev
   ```

4. In a separate terminal, install frontend dependencies and run Vite:

   ```sh
   cd frontend
   npm install
   npm run dev
   ```

   Open `http://localhost:5173` and sign in with the seeded administrator. Admins create doctor accounts from **Doctors**; doctors can then sign in with those credentials.

For hosted deployments, set `CLIENT_URL` to the frontend origin. Set `VITE_API_URL` and `VITE_SOCKET_URL` in the frontend build environment if the API is not at `http://localhost:5000`.

## Included workflows

- JWT sign-in with bcrypt password hashing and role-based API access.
- Admin dashboard metrics, doctor creation/editing/activation, appointment booking, slot creation, appointment status management, and leave approval/rejection.
- Doctor-specific appointment and queue view, status changes, leave requests, and profile editing.
- MongoDB persistence with a unique slot/time index, capacity-guarded atomic booking, queue numbers, and real-time update notifications.
- Responsive clinic dashboard and searchable appointment/doctor tables.

## API outline

- `POST /api/auth/login`, `GET /api/auth/me`, `PATCH /api/auth/profile`
- `GET|POST|PATCH /api/doctors` (admin)
- `GET|POST /api/appointments`, `PATCH /api/appointments/:id/status`
- `GET|POST|DELETE /api/slots` (slot creation/removal admin-only)
- `GET|POST /api/leaves`, `PATCH /api/leaves/:id` (decision admin-only)
- `GET /api/dashboard/admin`, `GET /api/dashboard/doctor`
- `GET /api/health`

## Notes

The current app is a clinic staff console: booking is performed by an administrator. Patient-facing self-service booking, password reset/email delivery, audit history, and production deployment automation are not included. MongoDB must be running and reachable before starting the API; no permanent mock data is used.
