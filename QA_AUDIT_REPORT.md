# Careflow (`aakshat18/dashboards`) — QA, Security & Scalability Audit Report

**Repository:** `https://github.com/aakshat18/dashboards.git` (commit `ae17f22`)  
**Stack:** Node.js `v26.3.0`, Express `4.22.3`, Mongoose `8.24.12`, Socket.IO `4.8.4` | React `18.3.1`, Vite `6.4.6`, Tailwind CSS `3.4.16`  
**Audit Scope:** Full static code review (`backend/src/**`, `frontend/src/**`, configs, lockfiles), `npm audit`, production build verification, and a 33-test dynamic QA/security/concurrency/scalability suite run against the live Express server + real MongoDB `7.0.24` (`MongoMemoryServer`) + Socket.IO.

> **Summary Verdict:** **Not production-ready.** Core happy-path workflows and atomic booking concurrency work well, but **14 dynamic checks failed** alongside critical/high security gaps (committed admin credentials in `.env.example`, critical `mongodb` driver advisories, missing rate limiting, NoSQL query operator injection, Socket.IO cross-doctor data broadcasts, deactivated-user socket bypass) and several business-logic bugs (slot capacity leak on cancellation, overlapping slots, hardcoded `"TUESDAY,"` date banner).

---

## 1. Automated Test & Build Results

| Check Suite | Result | Details |
| :--- | :--- | :--- |
| Backend JS syntax (`node --check`) | **15/15 PASS** | All files in [backend/src](file:///c:/Users/sriva/OneDrive/Desktop/testing%20projects/dashboards/backend/src) parsed cleanly. |
| Frontend `npm audit` | **0 vulnerabilities** | Clean across 164 audited packages. |
| Backend `npm audit` | **2 CRITICAL** | `mongodb` driver (`GHSA-qmhq-mh7j-xr7c` Critical, `GHSA-77w5-j825-v4qm` High) via `mongoose@8.24.12`. |
| Frontend `vite build` | **PASS** | Built `dist/assets/index-Dn9j1Oxh.js` (326.73 kB) & CSS (21.76 kB) in 14.56s. |
| Dynamic API + Socket.IO QA Suite | **19/33 PASS, 14 FAIL** | Verified live against Express + MongoDB `7.0.24`. |

---

## 2. Security Assessment & Vulnerabilities

**Security Rating:** **4.5 / 10 (Moderate baseline, unsafe for production)**  
*Strengths:* `bcryptjs` (cost 12) password hashing, JWT signature verification (`HS256`, `alg=none` rejected), `JWT_SECRET` >= 32-char startup guard, strict `allowRoles` RBAC on admin/doctor endpoints, atomic conditional slot increment, Helmet headers (`nosniff`, `SAMEORIGIN`), and origin allowlist in CORS.  
*Weaknesses:*

| # | Severity | Issue & Evidence | Impact | Recommended Fix |
| :--- | :--- | :--- | :--- | :--- |
| S1 | **Critical** | **Real-looking personal email & password in `.env.example`** ([.env.example:7-8](file:///c:/Users/sriva/OneDrive/Desktop/testing%20projects/dashboards/.env.example#L7-L8)) | Public repo exposes `as94••••@gmail.com` and `Aksh••••` as default seed admin credentials; anyone cloning or deploying with copied `.env` starts with a known admin password. | Replace with dummy placeholders (`admin@clinic.example`, `CHANGE_ME_16_CHARS_MIN`) and rotate that password/email everywhere it was reused. |
| S2 | **Critical** | **Vulnerable `mongodb` driver in `backend`** ([backend/package.json:18](file:///c:/Users/sriva/OneDrive/Desktop/testing%20projects/dashboards/backend/package.json#L18)) | `GHSA-qmhq-mh7j-xr7c` (Critical: SRV DNS validation redirect) and `GHSA-77w5-j825-v4qm` (High: timeout can expose another user's DB reply). | Upgrade `mongoose` to `^9.13.4` (or pin `mongodb` driver >= `6.22.0` / `7.8.0`) and test compatibility. |
| S3 | **High** | **NoSQL query operator injection & ReDoS via `req.query`** ([appointments.js:18](file:///c:/Users/sriva/OneDrive/Desktop/testing%20projects/dashboards/backend/src/routes/appointments.js#L18), [slots.js:13](file:///c:/Users/sriva/OneDrive/Desktop/testing%20projects/dashboards/backend/src/routes/slots.js#L13)) | Confirmed dynamically: `GET /api/appointments?status[$ne]=completed` and `?status[$regex]=((((a+)+)+)+)` both returned `200`, passing attacker-controlled Mongo operators directly into `.find(filter)`. | Enforce string validation (`typeof req.query.status === "string"` + enum allowlist), `mongoose.isValidObjectId` for `req.query.doctor`, and `mongoose.set("sanitizeFilter", true)`. |
| S4 | **High** | **Socket.IO cross-doctor data broadcast & deactivated-account bypass** ([server.js:31-42](file:///c:/Users/sriva/OneDrive/Desktop/testing%20projects/dashboards/backend/src/server.js#L31-L42), [appointments.js:45-46](file:///c:/Users/sriva/OneDrive/Desktop/testing%20projects/dashboards/backend/src/routes/appointments.js#L45-L46)) | Confirmed dynamically: (1) `io.emit(...)` sends Doctor 1's appointment/queue events to Doctor 2 despite creating `doctor:${id}` rooms; (2) deactivated doctor (`active: false`) is blocked on REST (`401`) but **still connects to Socket.IO** and receives events for up to 12 hours. | Load `User.findById(payload.sub)` in `io.use` and reject `!user || !user.active`; emit events only to `io.to("admins").to(\`doctor:${doctorId}\`)`. |
| S5 | **High** | **Zero rate limiting / brute-force protection** ([auth.js:7-20](file:///c:/Users/sriva/OneDrive/Desktop/testing%20projects/dashboards/backend/src/routes/auth.js#L7-L20)) | Confirmed dynamically: 25 rapid failed logins all returned `401` (no `429`). Unlimited password guessing and `bcrypt` (cost 12) CPU DoS. | Add `express-rate-limit` (per-IP + per-email lockout) on `/api/auth/login` and global API rate limits. |
| S6 | **Medium** | **JWT stored in `localStorage`** ([api.js:5](file:///c:/Users/sriva/OneDrive/Desktop/testing%20projects/dashboards/frontend/src/api.js#L5), [App.jsx:35](file:///c:/Users/sriva/OneDrive/Desktop/testing%20projects/dashboards/frontend/src/App.jsx#L35)) | Any XSS vulnerability can steal `careflow_token`. No logout/revocation mechanism exists on the server. | Move auth tokens to `HttpOnly`, `Secure`, `SameSite=Lax` cookies with CSRF protection or short-lived access + refresh rotation. |
| S7 | **Medium** | **Weak password rules & missing password management** ([User.js:7](file:///c:/Users/sriva/OneDrive/Desktop/testing%20projects/dashboards/backend/src/models/User.js#L7), [doctors.js:17](file:///c:/Users/sriva/OneDrive/Desktop/testing%20projects/dashboards/backend/src/routes/doctors.js#L17)) | Doctors only require 8 chars, receive temporary passwords without forced rotation, and have no change-password or reset endpoint. | Enforce strong password policy, add `PATCH /api/auth/password`, and require password change on first sign-in. |
| S8 | **Low/Med** | **Raw Mongoose `CastError`/`ValidationError` details leaked** ([errors.js:9](file:///c:/Users/sriva/OneDrive/Desktop/testing%20projects/dashboards/backend/src/middleware/errors.js#L9)) | Confirmed dynamically: `?date=not-a-date` returned `Cast to date failed for value "Invalid Date" (type Date) at path "appointmentDate" for model "Appointment"`. | Validate query/body inputs explicitly before Mongoose and return sanitized user-friendly validation errors. |
| S9 | **Low** | **Missing frontend security headers & audit trail** ([frontend/index.html](file:///c:/Users/sriva/OneDrive/Desktop/testing%20projects/dashboards/frontend/index.html)) | No CSP, `Referrer-Policy`, or `Permissions-Policy` on the frontend server; no persistent security audit log for failed logins/admin actions. | Configure security headers at reverse proxy/CDN and log security events without PII/secrets. |

---

## 3. Functional Bugs & Code Mistakes Found

1. **Slot Capacity Permanently Leaks on Appointment Cancellation (High):**  
   [appointments.js:57-71](file:///c:/Users/sriva/OneDrive/Desktop/testing%20projects/dashboards/backend/src/routes/appointments.js#L57-L71) never decrements `Slot.bookedCount` when an appointment is marked `cancelled`. Confirmed dynamically: cancelling 1 of 3 bookings left the slot returning `409 This slot is full or no longer available`. Also, `queueNumber: slot.bookedCount` with unique index `{ slot: 1, queueNumber: 1 }` ([Appointment.js:13](file:///c:/Users/sriva/OneDrive/Desktop/testing%20projects/dashboards/backend/src/models/Appointment.js#L13)) would collide if `bookedCount` were simply decremented without a separate monotonic `nextQueueNumber` counter.
2. **Hardcoded `"TUESDAY,"` & `"Good morning"` in UI Header (Medium):**  
   [App.jsx:165](file:///c:/Users/sriva/OneDrive/Desktop/testing%20projects/dashboards/frontend/src/App.jsx#L165) literally hardcodes `TUESDAY, ...` before `new Date().toLocaleDateString(...)` regardless of the actual day of the week, and [App.jsx:126](file:///c:/Users/sriva/OneDrive/Desktop/testing%20projects/dashboards/frontend/src/App.jsx#L126) always displays `"Good morning"` at all hours.
3. **Missing `"confirmed"` and `"cancelled"` Actions in UI Dropdown + No Server State Machine (Medium):**  
   [App.jsx:206](file:///c:/Users/sriva/OneDrive/Desktop/testing%20projects/dashboards/frontend/src/App.jsx#L206) omits `confirmed` and `cancelled` from the `<select>` options, making appointment cancellation impossible from the UI. Conversely, the backend allows reverting `cancelled` or `completed` back to `waiting` (confirmed `200`).
4. **Overlapping Time Slots & Fractional Capacities Allowed (Medium):**  
   [slots.js:24-38](file:///c:/Users/sriva/OneDrive/Desktop/testing%20projects/dashboards/backend/src/routes/slots.js#L24-L38) only checks `{ doctor, date, startTime }` equality, allowing `09:00–10:00` and `09:30–10:30` overlaps, and accepts non-integer capacities like `1.5` (confirmed `201`).
5. **Duplicate Leaves & Booking During Approved Leave Allowed (Medium):**  
   [leaves.js:15-27](file:///c:/Users/sriva/OneDrive/Desktop/testing%20projects/dashboards/backend/src/routes/leaves.js#L15-L27) allows duplicate overlapping leave requests (`201`), and approved leaves do not block slot creation or appointment booking (`201`).
6. **Email Format Not Validated on Backend (Low/Med):**  
   [User.js:6](file:///c:/Users/sriva/OneDrive/Desktop/testing%20projects/dashboards/backend/src/models/User.js#L6) and [Appointment.js:5](file:///c:/Users/sriva/OneDrive/Desktop/testing%20projects/dashboards/backend/src/models/Appointment.js#L5) accept arbitrary invalid email strings such as `"not-an-email"` (confirmed `201`).
7. **Profile Edits Do Not Update Topbar/Sidebar User State (Low/Med):**  
   [App.jsx:141-144](file:///c:/Users/sriva/OneDrive/Desktop/testing%20projects/dashboards/frontend/src/App.jsx#L141-L144) updates `profile` state inside `Dashboard`, leaving `user.name` and `user.specialty` stale in the sidebar/topbar until hard refresh.
8. **Stale Slots Dropdown in Appointment Modal (Low):**  
   [App.jsx:246-249](file:///c:/Users/sriva/OneDrive/Desktop/testing%20projects/dashboards/frontend/src/App.jsx#L246-L249) skips clearing `slots` when `doctor` is reset to `""`.
9. **Timezone Mismatch (`today()` uses UTC) (Low/Med):**  
   [App.jsx:9](file:///c:/Users/sriva/OneDrive/Desktop/testing%20projects/dashboards/frontend/src/App.jsx#L9), [slots.js:30](file:///c:/Users/sriva/OneDrive/Desktop/testing%20projects/dashboards/backend/src/routes/slots.js#L30), and [dashboard.js:11](file:///c:/Users/sriva/OneDrive/Desktop/testing%20projects/dashboards/backend/src/routes/dashboard.js#L11) slice UTC ISO dates (`toISOString().slice(0, 10)`), causing "today" mismatches between 00:00 and 05:30 IST.
10. **No 401 Session-Expiry Interceptor & Toast Timer Race (Low):**  
    [api.js](file:///c:/Users/sriva/OneDrive/Desktop/testing%20projects/dashboards/frontend/src/api.js) lacks a 401 interceptor to auto-sign-out expired sessions, and [App.jsx:27](file:///c:/Users/sriva/OneDrive/Desktop/testing%20projects/dashboards/frontend/src/App.jsx#L27) doesn't clear previous toast timeouts.

---

## 4. Scalability & Performance Analysis

**Scalability Rating:** **4 / 10 (Works for a small single clinic, bottlenecks quickly at scale)**

- **Unbounded Queries & No Pagination:** `GET /api/appointments`, `/api/doctors`, `/api/slots`, and `/api/leaves` fetch **all documents** with no `limit`/`skip`/cursor pagination. In our dynamic test, 283 appointments produced a 124 KB JSON payload; at 50,000+ appointments this will cause multi-second latency, high MongoDB RAM usage, and browser OOM/freeze during client-side `.filter()`.
- **Socket.IO Thundering Herd:** Every mutation triggers `load()` in [App.jsx:101-112](file:///c:/Users/sriva/OneDrive/Desktop/testing%20projects/dashboards/frontend/src/App.jsx#L101-L112), which re-fetches **all 5 endpoints** (`Promise.all`) for **every connected client**, replacing the view with `<Loading />` and wiping UI state.
- **Missing Compound Indexes:** `Appointment` lacks compound indexes on `{ doctor: 1, appointmentDate: 1, status: 1 }` and `{ appointmentDate: 1, status: 1 }` (used by [dashboard.js](file:///c:/Users/sriva/OneDrive/Desktop/testing%20projects/dashboards/backend/src/routes/dashboard.js)). `Slot` lacks `{ date: 1 }`.
- **Single-Instance Socket.IO:** No `@socket.io/redis-adapter`, preventing horizontal scaling across multiple backend replicas.
- **Missing Operational Resilience:** `/api/health` ([server.js:24](file:///c:/Users/sriva/OneDrive/Desktop/testing%20projects/dashboards/backend/src/server.js#L24)) doesn't check `mongoose.connection.readyState`; no graceful `SIGTERM`/`SIGINT` shutdown; no HTTP `compression` middleware; no automated test suite (`unit`, `integration`, `E2E`, `lint`) in the repo.

---

## 5. Live Browser UI Verification (`http://127.0.0.1:5173/`)

Verified live against the running Vite + Express + `MongoMemoryServer` stack:
- **Pages Verified:** Login, Overview, Appointments, Doctors, Schedule, Leave requests, and My profile all rendered cleanly with `0` console errors and `0` failed HTTP requests.
- **Confirmed UI Bugs:**
  1. Eyebrow shows `TUESDAY, DECEMBER 10, 2026` (December 10, 2026 is Thursday, as shown on Schedule `Thu, Dec 10`).
  2. On Overview at `1280x800`, the "Recent appointments" table overflows horizontally inside its card, clipping the right-edge `Update` dropdown column.
  3. `Appointments`, `Doctors`, and `Schedule` render duplicate primary action buttons (both in the page header and table toolbar).
  4. `My profile` opens heading `Profile` with `"Manage your clinic's profile in one place."`.
