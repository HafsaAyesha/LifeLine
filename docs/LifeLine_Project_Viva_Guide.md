# LifeLine Project Viva Guide

LifeLine is a Pakistan-first web app for finding visible blood donor profiles, posting blood requests, and asking a donor for permission to share a phone number. This release is suitable for synthetic evaluation. See [current release limits](#20-current-limitations-and-pending-work) before discussing a live pilot.

## Contents

1. [Introduction](#1-project-introduction)
2. [Problem statement](#2-problem-statement)
3. [Objectives](#3-project-objectives)
4. [Scope](#4-project-scope)
5. [Roles](#5-user-roles)
6. [Features](#6-features-implemented)
7. [Technology stack](#7-technology-stack)
8. [Architecture](#8-system-architecture)
9. [File structure](#9-file-structure)
10. [File responsibilities](#10-which-file-does-what)
11. [Database](#11-database-design)
12. [API](#12-api-design)
13. [Authentication and security](#13-authentication-and-security)
14. [User flows](#14-complete-user-flow-diagrams)
15. [Business logic](#15-important-business-logic)
16. [Dependencies](#16-dependencies)
17. [Implementation sequence](#17-how-the-project-is-implemented)
18. [Testing](#18-testing)
19. [Running and deployment](#19-deployment-and-running-the-project)
20. [Pending work](#20-current-limitations-and-pending-work)
21. [Future work](#21-future-development-plan)
22. [Advantages and limitations](#22-project-advantages-and-limitations)
23. [Viva questions](#23-viva-questions-and-answers)
24. [Presentation script](#24-short-viva-presentation-script)
- [Glossary](#glossary)

## 1. Project introduction

LifeLine gives visitors a public noticeboard and donor search. Signed-in requesters can publish a notice or send a private contact request. Donors control their profile visibility and whether to share their phone for an individual request. Administrators handle moderation and support inside the same web application.

A short pitch for the project is “Find public blood requests and donor profiles, then ask for contact privately.”

## 2. Problem statement

Someone looking for blood may have to read scattered messages, telephone several organizations, and distinguish current requests from old ones. Sharing donor phone numbers publicly can lead to unwanted calls and makes later changes to consent difficult. A central noticeboard can show request deadlines and status. A private contact workflow can give donors control over when their number is disclosed. LifeLine also directs urgent users to hospitals, registered blood banks, or local blood services.

## 3. Project objectives

| Objective | Implementation |
| --- | --- |
| Make notices easier to find | Paginated public noticeboard with deadline and moderation rules |
| Protect donor contact information | Minimal search results and a phone disclosure endpoint scoped to one consented request |
| Keep eligibility rules consistent | Shared server-side cooldown service backed by an approved setting |
| Support accountable administration | Role checks, moderation, user status management, support and an audit trail |
| Keep access practical on mobile | Responsive web UI and an installable public application shell on supported browsers |

## 4. Project scope

Phase 1 covers accounts, donor profiles, donation records, cooldown, public search, blood requests and expiry, private contact, in-app notifications, administration, support and the PWA shell. Public registration creates a requester. Donor and admin roles require controlled provisioning. Requests are marked unverified. The medical self-check presents an unavailable state pending approved content. Availability shown by the app is administrative and final donor suitability belongs to qualified donation-centre staff. Production prerequisites and future work are listed in sections 20 and 21.

## 5. User roles

| Role | Examples of allowed actions | Authorization |
| --- | --- | --- |
| Visitor | Browse notices, view donor search and install guidance, register or sign in | Public routes only |
| Requester | Create and manage own notices, request contact, track consented disclosure | Active authenticated account with requester capability for creation and contact |
| Donor | Manage own profile and donations, review incoming contact requests and grant consent | Active account with donor capability and resource ownership |
| Donor + requester | Use both capability sets | Each route checks its required role |
| Administrator | Review users, reports, cooldown settings, support and in-app alerts | Active admin role verified on every admin API call |

All active signed-in users can access their own notifications and support tickets. The app protects administrator roles and account status by keeping those admin-to-admin mutations outside the web API.

## 6. Features implemented

| Feature | Main UI | API / persisted entity | Status |
| --- | --- | --- | --- |
| Registration, login, logout, account | AuthPage, AccountPage | auth routes / User | Implemented |
| Password-help and deletion requests | AuthPage, AccountPage, AdminAccountRequestsPage | reset-request, deletion-request and admin/account-requests / AccountRequest | Admins issue a one-time temporary password; deletion requests are reviewed, not carried out |
| Donor profile and privacy | DonorProfilePage | donors/me / DonorProfile | Available to provisioned donor accounts |
| Preliminary self-check | DonorProfilePage | No submission API or stored answers | Unavailable pending review |
| Donations and cooldown | DonationsPage, DonorProfilePage | donations/me, donors/me/cooldown / Donation, AppSetting | Self-reported records; calculation requires approval |
| Cooldown reminder | DonorProfilePage, NotificationsPage | cooldown-reminder/claim / Notification | On authenticated use when approved reminder timing applies |
| Public donor search | DonorSearchPage | donors/search / DonorProfile, User, Donation, AppSetting | Requires approved pilot options and cooldown |
| Notice creation and tracking | BloodRequestsPage, NewBloodRequestPage, BloodRequestDetailPage | requests / BloodRequest | Create, read, close, fulfil and expire |
| Reporting and moderation | BloodRequestDetailPage, AdminBloodReportsPage, AdminBloodReportDetailPage | request reports and admin decisions / AbuseReport, AuditLog | Dismiss, hide or close |
| Contact consent | DonorSearchPage, ContactRequestsPage | contact-requests / ContactRequest | Private, explicit, request-specific |
| Inbox notifications | NotificationsPage, PublicLayout | notifications / Notification | In-app with unread count and mark read |
| Emergency alerts | EmergencyAlertsPage | admin/emergency-alerts / EmergencyAlert, Notification, AuditLog | In-app only, preview and confirmed send |
| User management | AdminUsersPage, AdminUserDetailPage | admin/users / User, AuditLog | Search, inspect, suspend and reactivate non-admin accounts |
| Cooldown settings | AdminCooldownSettingsPage | admin/settings/donation-cooldown / AppSetting, AuditLog | Approved values only |
| Support | SupportTicketsPage, NewSupportTicketPage, SupportTicketDetailPage | own and admin support APIs / SupportTicket, AuditLog | Private ownership, admin status and response |
| Install and offline shell | InstallPage, service-worker registration | Static manifest, icons, versioned worker | Browser-dependent install; APIs require connection |

## 7. Technology stack

| Layer | Technology | Use |
| --- | --- | --- |
| Client | JavaScript ES modules, React, React Router, Bootstrap 5 | Component UI, navigation, responsive styling |
| Tooling | Vite, npm lockfiles | Dev server, production bundle, repeatable installs |
| HTTP client | Native Fetch via shared helper | Same-origin API requests and centralized error handling |
| Server | Node.js 24, Express 5 | REST routes, middleware and jobs |
| Persistence | MongoDB Community 8, Mongoose 9 | Documents, relationships, indexes, atomic conditional writes |
| Validation and security | Zod, bcrypt, JWT, cookie-parser, Helmet, express-rate-limit | Input schemas, credentials, cookies, headers and throttling |
| PWA | Web app manifest, native service worker, Cache Storage | Installation and integrity-checked public assets |
| Verification | Node test runner, Chromium with external Playwright driver | Synthetic API and browser workflows |
| Proposed deployment | Nginx, systemd, HTTPS, cron and flock | Reverse proxy, process supervision and expiry schedule, subject to host verification |

## 8. System architecture

```mermaid
flowchart LR
    U[Browser] --> R[React pages and router]
    R --> F[Shared Fetch helper]
    F --> E[Same-origin Express API]
    E --> M[Validation and authorization middleware]
    M --> C[Controller]
    C --> S[Business service]
    S --> D[(MongoDB via Mongoose)]
    J[Expiry command] --> D
    U --> W[Service worker]
    W --> P[Public static cache]
```

The browser sends relative API URLs. The Vite proxy does the local routing, and the deployment design places the static frontend and Express API on the same public origin. Middleware checks inputs, account status and capabilities. Controllers call services and return consistent response envelopes. The worker handles only its public build assets and keeps API requests on the network.

## 9. File structure

```text
LifeLine/
  ARCHITECTURE.md
  README.md
  client/
    index.html, package.json, package-lock.json, vite.config.js
    public/               Manifest, icons and worker template
    src/
      api/ assets/ components/ context/ layouts/
      pages/ routes/ styles/ utils/
    tests/                Chromium pilot rehearsal
    dist/                 Generated at build time, included in release ZIP
  server/
    .env.example, package.json, package-lock.json
    src/
      app.js, server.js
      config/ controllers/ jobs/ middleware/ models/
      routes/ services/ utils/ validators/
    tests/                Node test runner integration suites
  docs/                   Policies, verification, deployment and viva
  scripts/
    package-release.sh
```

## 10. Which file does what?

| File or path | Responsibility |
| --- | --- |
| `client/src/main.jsx`, `App.jsx`, `index.html` | Mounts React, provides the application wrapper, and defines the public HTML entry |
| `client/src/styles/app.css`, `client/public/manifest.webmanifest` | Brand, mobile styling, app metadata and icon paths |
| `client/src/routes/AppRoutes.jsx`, `RequireAuth.jsx`, `RequireAdmin.jsx` | Declares routes and guards navigation |
| `client/src/context/AuthContext.jsx`, `client/src/api/api.js` | Current session and shared Fetch handling |
| `client/src/layouts/PublicLayout.jsx`, `AdminLayout.jsx` | Navigation, content outlets and account actions |
| `client/src/pages/DonorSearchPage.jsx`, `ContactRequestsPage.jsx` | Public filters and private contact workflow |
| `client/src/pages/BloodRequestDetailPage.jsx`, `AdminBloodReportDetailPage.jsx` | Public and owner details, reporting and moderation |
| `client/vite.config.js`, `client/public/service-worker.js` | Build asset list, cache integrity and update rules |
| `server/src/server.js`, `server/src/app.js` | Startup and Express route/middleware configuration |
| `server/src/config/db.js`, `env.js`, `server/.env.example` | MongoDB connectivity, environment validation and safe local setup |
| `server/src/models/` | Entity schemas for users, donations, requests, notifications, support and audit; see section 11 |
| `server/src/routes/`, `controllers/`, `validators/` within `server/src/` | Maps HTTP methods to validated inputs and thin controllers; see section 12 |
| `server/src/middleware/authenticate.js`, `authorize.js`, `requireSameOrigin.js`, `validate.js` | Session, capabilities, same-origin writes and Zod validation |
| `server/src/services/donorCooldownService.js`, `donorSearchService.js` | Shared cooldown and searchable audience |
| `server/src/services/contactRequestService.js`, `notificationService.js` | Consent, scoped phone disclosure and inbox records |
| `server/src/services/bloodRequestService.js`, `bloodReportService.js` | Public notice visibility, status and moderation |
| `server/src/services/auditService.js` | Shared audit intents and outcomes |
| `server/src/jobs/expireBloodRequests.js` | Conditional bulk transition for overdue requests |
| `client/tests/pilot-rehearsal.mjs`, `server/tests/` | Browser workflows and backend integration |
| `scripts/package-release.sh` | Exports committed source, builds and checks the ZIP |
| `ARCHITECTURE.md`, `docs/deployment-readiness.md` | Describes intended Linux hosting and verification; deployment remains an operator task |

## 11. Database design

| Model | Relationship / constrained data | Indexes or unique keys | Sensitive handling |
| --- | --- | --- | --- |
| User | Normalized phone, bcrypt hash, controlled roles and status | Unique phone | Hash and access version excluded by default; admin response uses an allowlist |
| DonorProfile | One User; controlled blood group and visibility, location | Unique user and partial public sort index | Private by default; search maps a limited subset |
| Donation | DonorProfile; date, place and confirmation status | Donor and date | Owner history; owners can correct or delete unconfirmed records |
| AppSetting | Donation cooldown key and stored change history | Single key as document ID | Admin writes; history and audit pointer are internal |
| BloodRequest | Requester User; deadline, units, status, unverified state | Status/sort, status/hidden/deadline, requester/sort | Hidden/actor metadata remains internal |
| AbuseReport | BloodRequest and reporter User; enumerated reason and status | One open report per reporter/request; sortable status | Reporter identity stays private |
| ContactRequest | Requester User, DonorProfile and optional BloodRequest; enumerated state | Partial unique pending combination; inbox and sent indexes | Consent timestamp and keyed digest are private |
| Notification | Recipient User; controlled kind, read timestamp and resource reference | Recipient/date, recipient/unread; unique deduplication keys | Safe content and owner access |
| EmergencyAlert | Sender User; target, UUID and processing outcome | Unique sender/submission and creation sort | History is admin-only; recipient identities omitted |
| AccountRequest | User and password-reset/deletion kind | Unique user/kind | Removed once handled; the temporary password hash is on User |
| SupportTicket | User; controlled category/status, bounded text and embedded replies | Owner/sort and admin creation sort | Owner and admin access; response bodies kept out of audit |
| AuditLog | Actor User, typed target and constrained action/outcome | Document ID | No ordinary API; allowlisted metadata |

There is no EligibilityCheck collection in this release. References are Mongoose ObjectIds unless noted; services enforce ownership and join related data as needed.

```mermaid
erDiagram
    USER ||--o| DONOR_PROFILE : owns
    USER ||--o{ BLOOD_REQUEST : posts
    USER ||--o{ ACCOUNT_REQUEST : submits
    USER ||--o{ SUPPORT_TICKET : opens
    USER ||--o{ NOTIFICATION : receives
    USER ||--o{ AUDIT_LOG : acts
    USER ||--o{ EMERGENCY_ALERT : sends
    USER ||--o{ ABUSE_REPORT : files
    USER ||--o{ CONTACT_REQUEST : starts
    DONOR_PROFILE ||--o{ DONATION : records
    DONOR_PROFILE ||--o{ CONTACT_REQUEST : receives
    BLOOD_REQUEST o|--o{ CONTACT_REQUEST : optionally_links
    BLOOD_REQUEST ||--o{ ABUSE_REPORT : receives
    EMERGENCY_ALERT o|--o{ NOTIFICATION : generates
    APP_SETTING o|--o{ AUDIT_LOG : has_change_history
```

## 12. API design

Paths in the table are relative to `/api`. Route parameters are validated where used. Public list responses are paginated where applicable. Mutation bodies with unexpected protected fields are rejected by strict schemas.

| Methods and paths | Access and purpose |
| --- | --- |
| GET `/health` | Public connectivity check |
| POST `/auth/register`, `/auth/login` | Public registration or authentication |
| POST `/auth/password-reset-request`, `/auth/logout` | Record help request or clear session cookie |
| POST `/auth/temporary-password` | Replace a temporary password and sign in |
| GET `/auth/me` | Current active user |
| GET, POST `/account/deletion-request` | Current user's review request |
| GET `/donors/search`, `/donors/search/options` | Public filtered results and filters |
| GET `/donors/options`; GET, POST, PATCH `/donors/me` | Donor-only options, own profile read/create/edit |
| GET `/donors/me/cooldown`; POST `/donors/me/cooldown-reminder/claim` | Own cooldown and eligible reminder |
| GET, POST `/donations/me`; PATCH, DELETE `/donations/me/:donationId` | Donor's own history, creation, and correction of unconfirmed records |
| GET `/requests`, `/requests/:requestId` | Public, open, visible and unexpired notices |
| POST `/requests` | Requester creates a notice |
| GET `/requests/me`, `/requests/me/:requestId` | Owner's notices and detail |
| PATCH `/requests/:requestId/status` | Owner or admin transition to fulfilled or closed |
| POST `/requests/:requestId/reports` | Active user reports a public notice |
| POST `/contact-requests`; GET `/contact-requests/sent` | Requester sends and lists own requests |
| GET `/contact-requests/inbox`; PATCH `/contact-requests/:contactId/decision` | Donor's inbox and recipient-only decision |
| GET `/contact-requests/:contactId/contact` | Intended requester, accepted phone consent and current conditions |
| GET `/notifications`, `/notifications/unread-count`; PATCH `/notifications/:notificationId/read` | Own inbox, count and mark read |
| GET, POST `/support/tickets`; GET `/support/tickets/:ticketId`; POST `/support/tickets/:ticketId/responses` | Authenticated user's own tickets, creation, detail and replies |
| GET `/admin/session` | Checks admin access |
| GET `/admin/users`, `/admin/users/:userId` | Admin list/filter and safe detail |
| POST `/admin/users/:userId/suspend`, `/admin/users/:userId/reactivate` | Admin status change for permitted accounts |
| GET `/admin/account-requests`; POST `/admin/account-requests/:requestId/temporary-password`, `/admin/account-requests/:requestId/dismiss` | Admin review of password and deletion requests |
| GET `/admin/blood-reports`, `/admin/blood-reports/:reportId`; POST `/admin/blood-reports/:reportId/decision` | Admin moderation |
| GET, PUT `/admin/settings/donation-cooldown` | Admin read/update of approved policy value |
| GET `/admin/emergency-alerts`, `/admin/emergency-alerts/preview`; POST `/admin/emergency-alerts`, `/admin/emergency-alerts/:alertId/retry` | Admin history, preview, send and authorized retry |
| GET `/admin/support/tickets`, `/admin/support/tickets/:ticketId`; PATCH `/admin/support/tickets/:ticketId/status`; POST `/admin/support/tickets/:ticketId/responses` | Admin support inbox and actions |

Example from `GET /api/health` when MongoDB responds:

```json
{"success":true,"data":{"status":"ok","database":"connected"}}
```

Errors use `success: false` and a safe message, with field errors where relevant. Typical status codes are 400 validation, 401 invalid session, 403 disallowed capability, 404 unavailable or concealed records, 409 conflicting state, and 429 rate limit.

## 13. Authentication and security

Registration normalizes the phone and hashes the password with bcrypt cost 12. A successful login issues a JWT for one hour in an HttpOnly cookie scoped to `/api`, SameSite=Lax and Secure in production. The browser uses the shared API helper and AuthContext tracks the safe session view. Express reads current status, roles and access version on protected requests. Suspension invalidates older access versions. Logout clears the cookie. Individual JWT revocation after logout is outside the current session design.

Production configuration requires an HTTPS origin and an explicit signing secret. The server enforces same-origin writes, request size limits, rate limits, Helmet headers, explicit safe response mapping and ownership checks. The deployment also needs TLS termination and restricted database access.

```mermaid
flowchart TD
    A[Credentials sent to login] --> B{bcrypt comparison and active account}
    B -->|Accepted| C[Issue HttpOnly JWT cookie]
    B -->|Denied| D[Generic login error]
    C --> E[Protected API request]
    E --> F{Valid signature expiration and current access version}
    F -->|No| G[401]
    F -->|Yes| H{Required role and ownership}
    H -->|Allowed| I[Return safe response]
    H -->|Denied| J[403 or concealed resource]
```

## 14. Complete user flow diagrams

### A. Registration and login

```mermaid
flowchart LR
    A[Enter phone and password] --> B[Validate and normalize]
    B --> C[Create requester with password hash]
    C --> D[Sign in]
    D --> E[Fetch current account]
```

### B. Donor profile setup

```mermaid
flowchart LR
    A[Provisioned donor signs in] --> B[Load shared options]
    B --> C[Enter blood group and location]
    C --> D[Keep private or choose public visibility]
    D --> E[Save own profile]
```

### C. Donation eligibility

```mermaid
flowchart LR
    A[Donation history] --> C[Shared cooldown service]
    B[Approved policy and setting] --> C
    C --> D[Next date or unavailable state]
    E[Preliminary self-check] --> F[Unavailable pending medical review]
```

### D. Blood request creation

```mermaid
flowchart LR
    A[Requester enters location group units and deadline] --> B[Validate approved location and future deadline]
    B --> C[Store open unverified notice]
    C --> D[Show public notice while visible and current]
```

### E. Donor search and matching

```mermaid
flowchart LR
    A[Choose filters] --> B{Pilot and cooldown configured}
    B -->|No| C[Configuration state and empty results]
    B -->|Yes| D[Select active complete visible eligible donors]
    D --> E[Sort and paginate eligible results]
    E --> F[Return safe display fields and opaque reference]
```

### F. Contact request and consent

```mermaid
flowchart LR
    A[Requester sends opaque reference] --> B[Server rechecks donor and optional linked notice]
    B --> C[Pending request and donor inbox]
    C --> D[Declined]
    C --> E[Accepted with explicit phone consent]
    E --> F[Requester asks to show phone]
    F --> G[Verify owner current account phone and linked notice]
```

### G. Blood request lifecycle

```mermaid
stateDiagram-v2
    [*] --> open
    open --> fulfilled: owner or admin
    open --> closed: owner or admin
    open --> expired: due and unhidden at job run
```

Hiding is a separate visibility marker. At the deadline the public API immediately excludes the request, and the expiry command persists the terminal state when eligible. There is no cancellation action in the current API.

### H. Scheduled expiry

```mermaid
flowchart LR
    A[Proposed cron with flock] --> B[Run expire requests command]
    B --> C[One conditional bulk write]
    C --> D[Set expired and transition time for open unhidden overdue records]
    D --> E[Repeated run leaves terminal rows alone]
```

### I. Admin moderation

```mermaid
flowchart LR
    A[Admin reviews report] --> B[Confirm dismiss hide or close]
    B --> C[Create audit intent]
    C --> D[Apply allowed moderation]
    D --> E[Record outcome]
    F[Admin suspends non-admin account] --> G[Audit and advance access version]
```

### J. Support and audit

```mermaid
flowchart LR
    A[User creates ticket] --> B[Private admin inbox]
    B --> C[Admin changes status or replies]
    C --> D[Audit metadata and outcome]
    C --> E[Owner is notified and reads the reply]
    E --> F[Owner replies on the ticket]
    F --> B
```

### K. PWA installation

```mermaid
flowchart LR
    A[Visit over HTTPS or localhost] --> B[Read manifest and register build worker]
    B --> C[Cache integrity checked public assets]
    C --> D[Browser install option or manual guidance]
    C --> E[Network only APIs]
    C --> F[New build waits for safe activation]
```

## 15. Important business logic

| Rule | Implementation | Verification |
| --- | --- | --- |
| Only active users with current session versions use protected APIs | `authenticate.js`, `authorize.js` | `session.test.js`, `adminAccess.test.js`, `adminUsers.test.js` |
| Donation dates preserve the calendar day and deadlines are UTC instants displayed in Pakistan time | Donation and blood-request validators/services, client calendar helper | `donation.test.js`, `bloodRequests.test.js`, `bloodRequestExpiry.test.js` |
| Approved cooldown comes from one service and can fail closed | `donorCooldownService.js`, `cooldownSettingService.js` | `cooldown.test.js`, `donorSearch.test.js` |
| Reminder is claimed once for the relevant donation and policy | `cooldownReminderService.js`, Notification index | `cooldownReminder.test.js` |
| Eligibility and visibility precede search totals | `donorSearchService.js` | `donorSearch.test.js`, `emergencyAlerts.test.js` |
| Deadline removes public and linked access; job persists expiry | `bloodRequestService.js`, `expireBloodRequests.js` | `bloodRequestExpiry.test.js`, `contactRequests.test.js` |
| Consent is specific to request, phone and active accounts | `contactRequestService.js` | `contactRequests.test.js`, browser rehearsal |
| Moderation preserves reporter privacy and blocks hidden notices | `bloodReportService.js`, `bloodRequestService.js` | `bloodReports.test.js` |
| Alerts target the same eligible audience and deduplicate retries | `emergencyAlertService.js`, `notificationService.js` | `emergencyAlerts.test.js` |
| Sensitive admin writes share an audit trail | `auditService.js` and consuming services | `adminUsers.test.js`, `bloodReports.test.js`, `cooldown.test.js`, `supportTickets.test.js`, `emergencyAlerts.test.js` |
| Browser caches contain only allowlisted public files | `service-worker.js`, `vite.config.js` | Browser rehearsal and [PWA results](pwa-testing.md) |

## 16. Dependencies

Versions below are direct manifest ranges; lockfiles pin the resolved dependency tree, including transitive packages.

| Frontend package | Range | Use |
| --- | --- | --- |
| react, react-dom | ^19.2.0 each | Components and browser rendering |
| react-router | ^7.0.0 | Route matching and navigation |
| bootstrap | ^5.3.8 | Layout and form styles |
| vite | ^7.3.0 | Development server, production bundling, local preview |
| @vitejs/plugin-react | ^5.1.0 | React integration with Vite |

| Backend package | Range | Use |
| --- | --- | --- |
| express | ^5.2.0 | HTTP routing and middleware |
| mongoose | ^9.0.0 | MongoDB models and queries |
| zod | ^4.0.0 | Environment and request validation |
| bcrypt | ^6.0.0 | Password hashing and comparison |
| jsonwebtoken | ^9.0.3 | Token signing and verification |
| cookie-parser | ^1.4.7 | Read the session cookie |
| helmet | ^8.1.0 | HTTP security headers |
| express-rate-limit | ^8.2.0 | Request throttling |

Node supplies the test runner and native Fetch. Local Chromium automation uses Playwright Core supplied by the test environment. It is outside the app dependency tree.

## 17. How the project is implemented

1. Establish the React, Express and MongoDB foundation and database health check.
2. Add authenticated requester sessions, role checks and account requests.
3. Add donor profiles, validated donation records, approved cooldown and in-app reminders.
4. Use the shared eligibility service in donor search. Add the blood request noticeboard, deadlines and reporting.
5. Connect privacy-safe donor references to contact requests and explicit consent. Add in-app notifications.
6. Connect administration, moderation, settings, support and targeted alerts to one audit service.
7. Build an installable web shell, then verify representative frontend and backend workflows using synthetic data.
8. Persist expiry through the standalone command and package the committed release.

## 18. Testing

The release candidate passed 115 backend tests and eight Chromium rehearsal tests, including the parent browser test. The production Vite build passed. The Chromium run covered 360 px mobile and 1,440 px desktop viewports. The [deployment checklist](deployment-readiness.md) records the earlier local HTTPS install check and the unverified live-host checks.

| Area | Method | Evidence and scope |
| --- | --- | --- |
| Accounts, roles, status and throttling | Automated integration | Synthetic HTTP and local MongoDB tests exercise login, authorization and suspension |
| Donor search, cooldown, expiry, contact privacy | Automated integration | Boundary, ownership, allowlist and retry tests on dedicated collections |
| Reports, support, notifications, alerts and audit | Automated integration | Admin flows, authorization and audit failure coverage |
| Phone consent, role navigation, search, noticeboard and support | Local Chromium | Real React UI, API and database on desktop and narrow viewports |
| Service worker, install guidance, browser storage and updates | Local Chromium | Public shell and private API boundaries; see the linked PWA verification |
| Physical Android and iPhone | Manual | Not verified in the Cloud workspace |
| Public HTTPS, scheduled expiry and pilot with real operators | Deployment verification | Pending approved host and configuration |

Use the [testing plan](phase-1-test-plan.md), [synthetic rehearsal](phase-1-pilot-rehearsal.md), [security review](phase-1-security-review.md), and [PWA verification](pwa-testing.md) for individual cases and known gaps.

## 19. Deployment and running the project

Use Node.js 24 and local MongoDB 8. On a Linux host with the official MongoDB systemd service installed, start it with `sudo systemctl start mongod`. Edit the copied environment template and generate a fresh signing secret for stable local sessions. Keep pilot options and cooldown unconfigured until approved.

```sh
npm --prefix client ci
npm --prefix server ci
cp -n server/.env.example server/.env
npm --prefix server run dev
# In a second terminal
npm --prefix client run dev
```

Visit `http://localhost:5173` and check `/api/health`. Use a dedicated loopback test database for the integration suite.

```sh
NODE_ENV=test APP_ORIGIN=http://localhost:5173 MONGODB_URI=mongodb://127.0.0.1:27017/lifedrop_phase1_test npm --prefix server test
npm --prefix client run build
./scripts/package-release.sh
```

The [ZIP run instructions](run-the-zip.md) cover the bundled build and preview port. The proposed operations setup uses Nginx with HTTPS, Express on loopback under systemd, protected environment values and MongoDB access, and cron with flock for the expiry command. See the [deployment checklist](deployment-readiness.md) for operational verification.

## 20. Current limitations and pending work

| Item | Current state | Required next evidence |
| --- | --- | --- |
| Pilot city and areas | Unconfigured without approved data | Owner-approved scope and verified selectors |
| Donation cooldown and reminder timing | Fail closed without approved policy | Approved interval, day boundary, confirmation policy and reminder value |
| Medical self-check | No approved questionnaire or answer handling in this build | Qualified review and versioned content |
| Administrator and donor provisioning | No public privilege assignment | Approved controlled server-side process |
| Live deployment and expiry | Code and proposed schedule ready for evaluation | Verified host, HTTPS, secrets, job runs and monitoring |
| Physical device testing | Local Chromium used | Android and iPhone device evidence |
| Hospital verification and urgent response | Notices are unverified; urgent users are directed to established local services | Separate verification process if approved |
| Delivery channels | In-app notifications only | Separate review if external delivery is ever required |

## 21. Future development plan

| Stage | Work, subject to approval |
| --- | --- |
| Before a live pilot | Obtain pilot and medical approvals, establish controlled roles, verify HTTPS and cron, complete device checks and rehearse support |
| During a limited pilot | Collect usability feedback, validate moderation workload and accessibility, and refine operating procedures |
| After pilot evidence | Evaluate approved hospital verification, broader geography, policy versioning, and optional notification channels with consent |
| Longer term | Reassess architecture and capacity only if measured workloads warrant a change |

## 22. Project advantages and limitations

| Advantage | Related trade-off |
| --- | --- |
| One app and a shared policy service simplify operation | Broader scale needs measurement and deployment validation |
| Donors consent before phone disclosure | Recipients can view a number after authorized disclosure; access control applies to future API retrievals |
| Public pages focus on current, visible requests | Unverified notices still depend on accurate requester input and moderation |
| Installable shell improves repeat access | API workflows still require the network and installation varies by browser |
| Central audit records support accountability | Standalone recovery can require an authorized retry |
| In-app alerts avoid external delivery complexity | Users must open the app to see them |

## 23. Viva questions and answers

### Project basics

1. **What is LifeLine?** It is a web application for public blood requests, donor search and private contact.
2. **Who uses it?** Visitors browse, requesters post and request contact, donors manage consent, and administrators operate the app.
3. **What is the key problem?** People need current requests and a way to reach willing donors without publishing private numbers.
4. **Which workflow is simplest to demonstrate?** Browse the noticeboard, open a notice, and observe the deadline and unverified label.
5. **Does the app determine medical suitability?** Qualified donation-centre staff make that determination. The app applies configured administrative rules.
6. **Why use the web instead of separate native apps?** One responsive frontend serves desktop and mobile browsers and can be installed on supported devices.

### Architecture

7. **What does MERN stand for?** MongoDB, Express, React and Node.js.
8. **Why use Vite?** It supplies the development server, production bundling and a local preview of the build.
9. **Why React Router?** It maps browser paths to pages and layouts and supports direct navigation.
10. **Why Bootstrap?** It provides responsive grids and established form and navigation patterns.
11. **What does a controller do?** It accepts validated request input, calls a service and sends a response.
12. **Where do business rules live?** In backend services so different API paths can call the same logic.
13. **Why put the frontend and API on the same origin?** Relative API paths and cookies work together under one origin, which also supports explicit origin checks on writes.

### Database

14. **Why Mongoose?** It defines document schemas, indexes and queries against MongoDB.
15. **How do users and donor profiles relate?** A profile has a unique user reference. A user can have at most one profile.
16. **Why keep donations separate from the profile?** Donation history can grow independently and cooldown can use the relevant records.
17. **How are pending contact duplicates prevented?** A partial unique index applies to the requester, donor and optional linked notice while the status is pending.
18. **Why use a conditional write for expiry?** The filter checks current status, visibility and deadline at the write and leaves terminal records untouched.
19. **Why store a UTC deadline?** It identifies one instant for every browser. The UI converts that instant for display in Pakistan time.
20. **Why is a donation date different from a request deadline?** The date preserves a calendar day. The deadline represents an exact time.

### Security

21. **How are passwords stored?** As bcrypt hashes with cost factor 12 and validated input length.
22. **How is a JWT delivered to the browser?** The server sets an HttpOnly cookie. The frontend uses the session endpoint to obtain its safe account view.
23. **What limits cross-site requests?** The session cookie uses SameSite=Lax, and Express checks the configured origin for API writes.
24. **What happens on administrator suspension?** A subsequent protected request checks the live account and rejects suspended status. The web tools protect administrator accounts from status changes through those tools.
25. **What does logout do?** It clears the cookie. An independently copied token would rely on expiry or access-version invalidation.
26. **Why use backend checks when the frontend already guards routes?** A client can call the API directly. Express enforces the permission for that request.
27. **How is object ownership enforced?** Services scope queries and actions to the authenticated actor derived by middleware.
28. **Why use response allowlists?** An API sends only approved fields even when its database record contains other data.
29. **What does the audit log record?** It records the actor, target, action, timestamp and limited outcome metadata.
30. **What if an audit write fails?** An intent failure prevents the protected write where that flow requires the intent. When completion is interrupted, supported retries reconcile the outcome.

### Features and business logic

31. **What must a profile satisfy to appear in search?** It must be complete and public, belong to an active donor, match filters and meet the configured cooldown.
32. **Why paginate after eligibility checks?** So totals and page contents reflect the eligible set.
33. **How does a requester get a phone number?** The donor explicitly consents, and the intended requester calls the scoped endpoint, which rechecks consent and current validity.
34. **What if a donor changes the consented phone?** The stored keyed digest no longer matches, so retrieval requires fresh consent.
35. **How are notice deadlines enforced if cron is delayed?** Public visibility and linked contact queries check the deadline immediately. The job persists the expired status.
36. **How does hiding differ from closing?** Hiding adds a visibility marker. Closing changes the persisted request to a terminal status.
37. **Why are hospital names unverified?** Requesters enter the location as text and there is no hospital verification workflow in this release.
38. **Where are alerts delivered?** They are inbox records inside LifeLine.
39. **When does a donation reminder appear?** An authenticated donor can claim it when the approved policy and qualifying donation make it due, once for that donation/policy combination.
40. **How does support stay private?** Owners read their own tickets and responses. Admin support APIs require an active administrator.

### Testing and deployment

41. **What does the backend integration suite use?** The Node test runner, actual Express routes and a dedicated loopback MongoDB database with synthetic fixtures.
42. **What does the browser rehearsal add?** It checks the actual UI, API and database together at desktop and narrow viewport sizes.
43. **What can work offline?** The cached public shell can load. API-dependent workflows need a connection.
44. **How does the service worker update?** It installs a versioned set of verified assets, waits for activation and cleans old caches for its scope.
45. **What is inside the downloadable ZIP?** Built frontend, source, lockfiles, templates and run documentation. Node, npm and MongoDB are external prerequisites.
46. **What remains before live deployment?** Approved policies and role provisioning, an HTTPS host, verified cron and physical-device checks.

### Design decisions

47. **Why is cron appropriate for expiry?** The atomically guarded job can run periodically and a retry is safe. Public deadline enforcement works between runs.
48. **Why keep notifications in-app?** It meets the current scope without requiring device permission or delivery services.
49. **Why keep the medical form unavailable?** There is no approved question set or result policy to implement.
50. **Why keep search, contact and alerts on the same eligibility service?** A policy change then takes effect consistently across those workflows.

## 24. Short viva presentation script

Hello. My project is LifeLine, a Pakistan-first web application for blood requests and private donor contact. The problem is that people looking for blood often need to find a current request or a willing donor quickly. Publicly sharing donor phone numbers can expose donors to unwanted calls. LifeLine separates public discovery from private phone disclosure.

A visitor can open the noticeboard and find current blood requests. A requester can create a notice with its location, blood group, units and deadline. Notices are shown as unverified. A donor can choose whether to make their profile public. Search displays a blood group and location, and the requester can send a contact request. The donor must explicitly agree to share their number. The server checks that the requester is the intended recipient and that the consent is still valid.

I built the frontend with React, Vite and Bootstrap. Express exposes the API, and MongoDB stores records through Mongoose. The session uses an HttpOnly cookie. Every protected route checks the current account, and services check ownership. The same approved cooldown service is used for search, contact and alert targeting. An administrator can review reports, suspend non-admin accounts, manage approved cooldown settings and respond to support tickets. Sensitive changes go through one AuditLog service.

The frontend can be installed where the browser supports it. Its service worker caches public build files. Account, search, support and other API functions still require a network connection. A separate expiry command persists overdue request status, and the public API enforces the deadline even between runs.

I verified the application with synthetic backend tests and local Chromium workflows. The ZIP contains the built frontend, source and setup instructions, so another person can run it locally. A live pilot still needs approved settings, controlled account provisioning, physical-device testing and verified HTTPS and expiry scheduling. Final medical suitability is assessed by qualified donation-centre staff.

## Glossary

| Term | Meaning |
| --- | --- |
| API | HTTP interface that the frontend calls to read or change application records |
| Audit intent | Pre-write audit record that tracks a sensitive action through completion or conflict |
| Cooldown | Approved waiting interval evaluated from qualifying donation records |
| CSRF | Cross-site request forgery, where another site attempts to trigger an authenticated action |
| Idempotent | A repeated action leaves the same intended state and avoids duplicate effects |
| JWT | Signed session token with an expiration |
| Opaque reference | Identifier the browser can send back without seeing the donor's database ID |
| PWA | Progressive Web App, a website with supported installation and browser capabilities |
| PKT | Pakistan Standard Time, UTC+05:00 in this guide |
| Service worker | Browser worker for approved public caching and build updates |
| Synthetic data | Test records created for verification rather than real donor or patient data |
