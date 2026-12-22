# LifeLine

LifeLine is a Pakistan-first blood donor and blood request PWA. Phase 1 includes a public donor search and blood request noticeboard, private contact requests with explicit donor consent, in-app notifications, support tickets, and administration. The release is available for local evaluation with synthetic data. Live pilot readiness depends on approved settings, administrator provisioning, and deployment verification.

- [Run the release ZIP](docs/run-the-zip.md)
- [Project viva guide](docs/LifeLine_Project_Viva_Guide.md)
- [Architecture and scope](ARCHITECTURE.md)
- [Deployment readiness](docs/deployment-readiness.md)

## Prerequisites

- Node.js 24 LTS and its bundled npm
- MongoDB Community Edition 8.0, listening on `127.0.0.1:27017` for local development

See the [MongoDB Community installation manual](https://www.mongodb.com/docs/v8.0/administration/install-community/) for your operating system. If you already have MongoDB running locally, use that instance. The [development notes](docs/development.md) describe the cloud setup.

## Install and configure

Run from the repository root.

```sh
npm --prefix client ci
npm --prefix server ci
cp -n server/.env.example server/.env
```

The example points to the local `lifedrop` database. Edit `server/.env` if MongoDB uses a different local address or requires credentials. Keep connection strings with credentials in your local environment. The API initializes the user collection and phone uniqueness index at startup.

### Local test settings and roles

The example leaves the cities and donation cooldown empty until real values are approved, so donor profiles, blood requests and donor search stay unavailable. To try them locally with synthetic data:

1. Run `npm --prefix server run setup:local`, then restart the server. It fills in four sample cities with a few areas each (Lahore, Karachi, Islamabad and Rawalpindi) and a 90-day test cooldown in `server/.env`. It keeps any values you already set, except that it replaces the Lahore-only sample from earlier versions. These samples are not approved policy.
2. Register an account in the app, then give it a role:

   ```sh
   npm --prefix server run grant:role -- 03001234567 admin
   npm --prefix server run grant:role -- 03001234567 donor
   ```

   Creating a donor profile needs the donor role. Posting a blood request needs only a registered account. Refresh the app after granting a role.
3. As the admin, open **Cooldown settings** at `/admin/settings/donation-cooldown` and activate the policy.

Donor search lists a public donor only after they have logged a donation and its waiting period has ended. To see one locally, log a donation dated more than 90 days ago.

Each grant is recorded in the AuditLog with the system user who ran it. The command refuses to run when `NODE_ENV=production`, and the server refuses to start in production with the test cooldown.

`client/.env` is optional. Copy `client/.env.example` if you change the API port and need to set `API_PROXY_TARGET`. Vite forwards `/api` to Express without exposing the target as a browser environment variable.

## Run and verify

Start MongoDB first. Then start the two apps from the repository root in separate terminals.

```sh
npm --prefix server run dev
npm --prefix client run dev
```

Open `http://localhost:5173/`. The landing page includes a status panel that checks Express and MongoDB using a relative `/api/health` request. You can also check the Vite proxy directly.

```sh
curl --fail http://localhost:5173/api/health
npm --prefix server test
npm --prefix client run build
```

The health check returns HTTP 200 with `data.database` set to `connected` after a successful MongoDB ping. If MongoDB becomes unavailable after startup, the running API returns HTTP 503. The Express listener uses loopback on port 3001 by default.

`npm --prefix server start` runs Express without watch mode. `npm --prefix client run preview` serves the production build locally on port 4173 and uses the same development API target. Set the server's `APP_ORIGIN` to `http://localhost:4173` when testing writes through preview.

## Upgrading an existing installation

Use the same database URI and signing secret as your previous installation. The existing `lifedrop` database name, session cookie and JWT identifiers, and contact-reference and consent signing labels are kept for compatibility. This lets existing sessions, contact links, and consent records remain valid under the same configuration. The GitHub repository and its earlier release snapshots retain their original names.

## PWA caching and updates

Open **Install help** at `/install` for Android, iPhone, and desktop instructions and an explanation of in-app alerts. The page offers a native install prompt when the browser makes one available. See the [PWA verification results](docs/pwa-testing.md) for the browser and device coverage.

Production builds register a native service worker on HTTPS or localhost. The worker installs an exact list of public files from the Vite build: the launch HTML, hashed JavaScript and CSS, emitted public images or fonts, the manifest, and its icons. Installation fetches the files without cookies and verifies their build hashes before adding them to Cache Storage.

Caches are named `bakhsh-static:<encoded scope>:<build hash>`. LifeLine retains this cache namespace from earlier builds so activation can remove older caches for the same scope. Deploy the generated worker and the matching static files together. Serve the worker script with revalidation enabled.

All `/api` traffic goes directly to the network with HTTP caching disabled for controlled pages. Other HTML routes, query variations, external resources, and files outside the build list are excluded from Cache Storage. An offline visit to the app launch URL can load the public shell after installation. Account access, donor search, and other API workflows require a connection. Offline requests fail, and forms are never queued for later submission.

When a new worker finishes installing, it waits until the old pages close or a user chooses **Reload to update** after saving their work. The button activates the new worker and reloads the requesting tab once. Other open tabs keep their current page and can reload when ready. If installation fails, the currently active version keeps serving its files.

## Account registration

`POST /api/auth/register` accepts JSON with `phone`, `password`, and optional `email`. Provide a Pakistani mobile number in domestic `03…`, international `+923…`, or international dialing `00923…` format. Spaces and hyphens between digit groups are allowed. LifeLine stores the number as `+923…`.

Passwords must be at least 12 characters and at most 72 UTF-8 bytes. This limit prevents bcrypt from truncating the password. Provided email addresses are trimmed and lowercased.

Registration returns HTTP 201 with the new account. It starts with the requester role and active status. Phone verification is a separate admin-assisted workflow. HTTP 400 indicates invalid input, and HTTP 409 indicates the normalized phone number is already registered.

## Sign-in and sessions

| Endpoint | Behavior |
| --- | --- |
| `POST /api/auth/login` | Accepts JSON with `phone` and `password`. Returns the signed-in user's account and sets a one-hour HttpOnly cookie. |
| `GET /api/auth/me` | Returns the active account associated with the cookie. Returns HTTP 401 if a valid session is unavailable. |
| `POST /api/auth/logout` | Clears the browser cookie. |

State-changing API requests must send an `Origin` that exactly matches `APP_ORIGIN`. The default is `http://localhost:5173`, so use that address to open Vite. Set `APP_ORIGIN` to the frontend origin if you use a different host or port. Browsers send this header on same-origin POST requests. Set it explicitly when using a command-line HTTP client.

Production requires an HTTPS `APP_ORIGIN` and a strong `JWT_SECRET`. Generate a secret with the command below and put it in the local server environment. Development uses a process-local key when the variable is unset, so sessions expire on server restart in that configuration.

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

The cookie uses `SameSite=Lax` and `Path=/api`, with `Secure` enabled in production. Logout clears the cookie on the current browser. The server rejects tokens for missing or inactive accounts even before token expiry. Run production Express behind the loopback Nginx proxy and have Nginx set `X-Forwarded-For` from `$remote_addr` so rate limits use the client address.

For a role-specific route, place `authenticate` before `authorize('donor')` (or the relevant role). The middleware reads roles from the current account. A route that accesses a user's record must also check ownership in its service.

## Account pages and requests

The React client provides registration at `/register`, sign-in at `/login`, an authenticated overview and sign-out at `/account`, and password help at `/password-help`. The overview displays the fields returned by `/api/auth/me`. Account details are currently read-only.

- `POST /api/auth/password-reset-request` accepts a mobile number and returns a generic HTTP 202.
- `GET /api/account/deletion-request` returns the signed-in account's pending request or `null`.
- `POST /api/account/deletion-request` records the signed-in account's pending request and returns HTTP 202.

Administrators open **Account requests** at `/admin/account-requests` to see pending requests with the account's phone number, oldest first.

- `GET /api/admin/account-requests?page=1&limit=20` takes an optional `kind` of `password-reset` or `deletion`.
- `POST /api/admin/account-requests/:requestId/temporary-password` takes `confirm: true` and returns a one-time password that lasts 24 hours. It is shown once and stored only as a hash.
- `POST /api/admin/account-requests/:requestId/dismiss` takes `confirm: true` and closes the request without changing the account.
- `POST /api/admin/account-requests/:requestId/delete-account` takes `confirm: true` and permanently erases the account that asked for deletion.
- `POST /api/auth/temporary-password` accepts `phone`, `temporaryPassword` and `newPassword`, then signs the owner in. Signing in with a temporary password at `/login` leads to this step.

See [Account request review](docs/account-requests.md) for the safeguards and what deletion erases or keeps.

## Donor profiles

Accounts with the existing donor role can manage their profile at `/donor-profile`. The authenticated API provides `GET /api/donors/options` and `GET`, `POST`, and `PATCH /api/donors/me`. The server derives ownership from the signed-in account.

Set `PILOT_LOCATIONS` to a JSON array of approved cities and their area names, in the shape `[{"city":"<approved city>","areas":["<approved area>"]}]`. Add one object per city, and use each city name once. The default is an empty array until those values are approved. For local testing, see [Local test settings and roles](#local-test-settings-and-roles). A donor-role enablement process for a live pilot is still pending.

Profiles start private. The public-field allowlist contains blood group, city, and area. The server excludes private and incomplete profiles from that projection. Profile completeness only describes the profile fields. The preliminary self-check currently displays its disclaimer and an unavailable state while the reviewed policy is pending.

## Donation records

Signed-in donors with an existing profile can log and browse their own donation history at `/donations`. `POST /api/donations/me` accepts `donationDate` in `YYYY-MM-DD` format and `place`. `GET /api/donations/me?page=1` lists the donor’s records, newest donation first, in pages of 20.

The date is stored as UTC midnight to preserve the exact submitted calendar day. The API returns it as a date-only value, and dates after the current day in Pakistan are rejected. The server resolves the donor profile from the signed-in account.

New records are self-reported and unconfirmed. Donors can correct or delete their own unconfirmed records with `PATCH` and `DELETE /api/donations/me/:donationId`. Confirmed records cannot be changed. Each date can be logged once, and dates before 1950 are rejected. Changing a date or deleting a record also removes its reminder, and the cooldown uses the corrected history. Decisions about who may confirm records remain pending.

## Donation cooldown

The private donor profile reads `GET /api/donors/me/cooldown`. The calculation uses the latest donation that qualifies under the active policy and treats the calculated date as the first day after the waiting period. Calendar comparisons use the current date in Pakistan. The result describes the cooldown alone. Donation-centre staff assess final suitability.

There is currently no approved default. A deployment with a reviewed policy can set `APPROVED_DONATION_COOLDOWN` to a JSON object with `version`, a positive integer `intervalDays`, and an explicit boolean `countUnconfirmed`. Leave it unset until the interval and treatment of self-reported records are approved. The environment value defines the policy an admin may activate. The active selection and its change history are stored in MongoDB. An active setting stops producing results if it no longer matches the approved configuration.

Open **Cooldown settings** in the administrator navigation at `/admin/settings/donation-cooldown`. The page displays the reviewed interval in calendar days and its activation state. Controls are available only when the approved policy is configured. Activating the displayed policy or deactivating it requires confirmation.

The admin-only `GET /api/admin/settings/donation-cooldown` returns the approved policy and current setting. The matching `PUT` accepts `{ "enabled": true, "version": "<approved version>", "confirm": true }` to activate or `{ "enabled": false, "confirm": true }` to deactivate. The admin page also sends the reviewed policy it displayed so the server can reject a stale confirmation if those values changed. The server takes the interval from its approved configuration.

Each change records the authenticated actor, timestamp and previous and new setting in the existing AuditLog, in addition to the AppSetting change history. If an interruption leaves the audit outcome pending after a successful setting write, retrying an update finalizes that outcome without reapplying the change. Donor views and search calculate from saved donation records using the current policy.

## In-app donation reminder

A signed-in donor’s account page calls `POST /api/donors/me/cooldown-reminder/claim`. The server uses the same latest qualifying donation and Pakistan calendar date as the cooldown calculation. An approved policy can include `reminderDaysAfterDonation`, a positive integer counting elapsed calendar days after that donation. Include it only when the reminder timing is approved. A cooldown policy without a reminder offset still calculates cooldown normally. The pilot has no default reminder offset.

The first account-page claim on or after the configured date records one in-app reminder per recipient, qualifying donation, and policy version. The claim returns no donation identifiers. Later refreshes and sign-ins leave that reminder claimed, including on other devices. A newer qualifying donation establishes a new schedule. This is an in-app banner displayed in the account page.

## Public donor search

`GET /api/donors/search` accepts optional `bloodGroup`, `city`, and `area` filters. Use approved pilot names for city and area. An area alone matches every approved city that has an area with that name. URL-encode a positive blood group such as `O+` as `O%2B`.

Pagination starts at page 1 with a default limit of 20 and a maximum limit of 50. The API returns `data.donors`, `data.status`, and `data.pagination` with `page`, `limit`, `totalResults`, and `totalPages`. Results are sorted by profile creation time newest first, with descending internal profile ID breaking ties. Totals count only active donors with complete, public profiles who have reached their next eligible date under the approved cooldown policy.

The search display fields are blood group, city, and area. Each result also includes an opaque contact reference. If the approved cooldown or pilot locations are unavailable, the API returns an empty list with `policy_not_configured` or `locations_not_configured`. A configured search returns `ready`, including when there are zero matches.

The public React page is at `/donor-search`. It reads blood groups and approved locations from `GET /api/donors/search/options`, uses the same-source search API for each page, and displays only blood group, city, and area.

## Blood request API

Use `GET /api/requests` and `GET /api/requests/:requestId` for open notices with future deadlines. The public list accepts `page` and `limit` (default 20, maximum 50) and sorts newest first by creation time, then by descending request ID. Every current notice is marked `unverified`.

A signed-in requester can send `POST /api/requests` with `hospitalLocation`, `city`, `area`, `bloodGroup`, `units`, and `deadline`. Send an ISO 8601 deadline with an explicit offset or UTC marker. For example, `+05:00` represents Pakistan Standard Time. The API stores and returns the instant in UTC. A request can ask for up to 20 units with a deadline up to 60 days ahead. Enter a location name without phone numbers or email addresses. Creation uses the approved city and area list.

Signed-in users can read their own notices, including terminal and expired records, at `GET /api/requests/me` and `GET /api/requests/me/:requestId`. The owner or an active admin can send `PATCH /api/requests/:requestId/status` with status `fulfilled` or `closed` on an open request. Closing removes the notice from public view and preserves the record. Fulfilled and closed notices stay terminal. The API records the authenticated actor and time with the transition and keeps that metadata private.

The public noticeboard is at `/requests`, with public detail pages at `/requests/:requestId`. Signed-in users can browse their own notices at `/requests/me` and open a private detail page to close or fulfil an active notice. Requesters can post at `/requests/new` using the same approved location options as donor search. The form takes deadlines in Pakistan time and the noticeboard displays them in that timezone.

At the deadline, public access and linked contact eligibility end immediately. `npm --prefix server run expire:requests` persists the terminal `expired` status and transition time for unhidden overdue requests that are still open. Owners retain their request history, and administrators can filter reports by expired request status. Hidden records remain under moderation. See the [deployment checklist](docs/deployment-readiness.md) for the proposed five-minute cron schedule and live HTTPS verification.

## Blood request reports and moderation

Signed-in users can report a public notice from its detail page or through `POST /api/requests/:requestId/reports`. The reasons are misleading information, duplicate request, inappropriate content, and suspected abuse. An explanation is optional and limited to 240 characters. The API allows one open report per reporter and request and limits submissions to 10 per minute per account. The request owner sees neither report content nor reporter identity.

Administrators can open **Moderation** at `/admin/blood-reports` to review individual reports. The list is paginated and can be filtered by report status or the stored request status. Dismissing a report leaves the request visible. Hiding takes it out of public listings, public details, and related donor-search request selection. Closing uses the existing terminal request status. Hidden and closed requests stay available for review in the admin queue, and requests remain unverified.

- `GET /api/admin/blood-reports?page=1&limit=20` accepts optional `status` and `requestStatus` filters.
- `GET /api/admin/blood-reports/:reportId` returns request details and the report's reason and explanation.
- `POST /api/admin/blood-reports/:reportId/decision` accepts `action` (`dismiss`, `hide`, or `close`), `confirm: true`, and a short decision `reason` on the first attempt.

The existing AuditLog records the authenticated moderator, request and report IDs, action, report category, and outcome. The decision reason stays on the private report record. The original moderator can resume an interrupted decision using the same audit entry.

## Private contact requests

Public donor search adds an opaque `contactRef` to each result. Submit it in the body of the contact request. The reference hides the donor's database ID and the API rechecks availability on each submission. Restarting without a configured JWT secret or rotating that secret invalidates outstanding search references.

| Endpoint | Access |
| --- | --- |
| `POST /api/contact-requests` | A requester submits `contactRef` and optionally `requestId`. A link must point to their own open, unexpired public request for the same blood group. |
| `GET /api/contact-requests/sent` | The requester lists their sent requests. |
| `GET /api/contact-requests/inbox` | A donor lists requests sent to their own profile. |
| `PATCH /api/contact-requests/:contactId/decision` | The recipient sends `{"status":"DECLINED"}` or explicitly consents with `{"status":"ACCEPTED","consentToSharePhone":true}`. |
| `GET /api/contact-requests/:contactId/contact` | Only the intended requester can retrieve the accepted phone number. |

The API limits creation to 10 attempts per requester per minute and prevents duplicate pending requests for the same requester, donor, and linked request (or no link). Requests remain pending until the donor decides. Retrieval requires explicit consent, the same active donor account and phone number, and a still-valid linked blood request when one was supplied. The server stores a keyed digest of the consented number, so a changed number or JWT secret requires fresh consent. The inbox and sent list contain request status and timestamps without participant identities or phone numbers.

Requesters can use **Request Contact** on donor search results and track their requests at `/contact-requests/sent`. Donors review incoming requests at `/contact-requests/inbox` and must explicitly agree to share their account phone number before accepting. On an accepted request, the requester selects **Show phone number** to retrieve the consented number. The page clears the number when hidden or left.

## In-app notifications

Open **Notifications** in the signed-in navigation to see your inbox and unread count. A new contact request creates a notification for the donor. A decision creates a notification for the requester. A support reply notifies the ticket owner and links to the ticket. Links open the relevant contact page and contain no phone numbers or participant identifiers. Previously claimed cooldown reminders also appear in the inbox.

- `GET /api/notifications?page=1&limit=20` lists your notifications, newest first.
- `GET /api/notifications/unread-count` returns your unread count.
- `PATCH /api/notifications/:notificationId/read` marks your notification read. A retry preserves the original read time.

The navigation refreshes its count when you open a page or mark a notification read. Contact writes and notification writes use the existing standalone MongoDB deployment. If a notification write fails, the completed contact action stays available in the contact inbox or sent list, and the action response reports the notification failure.

## Administrator access

Active administrators can open **Admin dashboard** from their account page or go directly to `/admin`. The dashboard links to Users, Account requests, Moderation, Cooldown settings, Support inbox, and Emergency alerts. The admin layout displays the signed-in administrator's account ID and uses the regular sign-out flow.

The layout checks access through `GET /api/admin/session` on entry and when opening another admin page. Paging and filtering within a page use its own protected API. Every route under `/api/admin` verifies the current account and role. An inactive account receives HTTP 401 and an active account without the admin role receives HTTP 403.

Public registration creates requester accounts. The application has no route to grant or remove admin roles, suspend or reactivate administrator accounts, or delete them. Submitting an account deletion request records the request for review and leaves the account active. These controls also prevent the last active administrator from losing access through the application.

For local testing, `npm --prefix server run grant:role` [makes a registered account an administrator](#local-test-settings-and-roles). It does not run in production, where no first-admin bootstrap or trusted role-assignment procedure is approved. Before deployment, the project owner should explicitly approve a one-time server-side bootstrap restricted to an authorized operator, using a verified account and no shared or default credentials. Any future process that changes administrator roles or status should keep at least one active administrator even during concurrent changes and record the actor, target, change, and outcome in the existing AuditLog. Direct database access is operational access and falls outside the web application's controls.

## Administrative user management

Open **Users** in the administrator navigation to search by exact account ID, normalized mobile number, or email and filter by role or status. Lists are paginated. Account views display ID, roles, status, creation time, and donor profile completion where applicable. Search can match a known contact value without returning it in the response. Private fields remain outside the admin list and detail responses. The Account requests page shows the phone number of an account with a pending request, so an administrator can contact its owner.

- `GET /api/admin/users?page=1&limit=20` takes optional `q`, `role`, and `status` filters. The maximum page size is 50.
- `GET /api/admin/users/:userId` returns the administrative account view.
- `POST /api/admin/users/:userId/suspend` takes a brief `reason`.
- `POST /api/admin/users/:userId/reactivate` reactivates a suspended account.

Suspension invalidates the account's current sessions and previously granted phone-sharing permissions for both sides of a contact request. Reactivation requires a fresh sign-in and leaves donor profile data and cooldown policy intact. Administrators can review other administrator accounts, with status changes reserved for a separately approved trusted process.

Status changes use the existing AuditLog. The latest suspension reason stays on the private account record. An audit record is created before the account write. If an interruption leaves an applied change's audit outcome pending, retrying the same action finalizes that record without applying the change again. Review the refreshed account status after an API error.

## Admin emergency alerts

Active admins can open **Emergency alerts** from their account page at `/admin/emergency-alerts`. Choose one approved city, optionally narrow by exact blood group, and review the audience count before confirming. Sending checks the same visibility, profile completeness, active donor role, and cooldown eligibility as donor search. An unavailable approved city or cooldown policy prevents sending. The pilot has no approved recipient cap in the repository.

- `GET /api/admin/emergency-alerts/preview?city=...&bloodGroup=...` returns the current eligible count without recipient details. The blood group is optional.
- `POST /api/admin/emergency-alerts` validates the message and target, requires `confirm: true`, and takes a client-generated version 4 UUID as `submissionId`. Reusing it for the same submission returns the existing alert.
- `GET /api/admin/emergency-alerts?page=1&limit=20` lists admin-only history, newest first.
- `POST /api/admin/emergency-alerts/:alertId/retry` requires `confirm: true` and the original sender's admin account.

This alert creates an in-app notification only. It does not send SMS, email, or push notifications. The audit record stores the authenticated sender, target, reference, and outcome. It excludes the alert message and recipient details. If a batch partially fails, history reports how many notifications were recorded and how many eligible recipients remain without one. On a confirmed retry, the server checks current eligibility using the original targeting criteria and preserves previously recorded notifications. An interrupted attempt has no final counts until it completes or is retried. A notification count records inbox entries and does not measure who has read them.

## Support tickets

Signed-in users can open **Support tickets** from their account at `/support` to submit a request, track its status, and read administrator responses. The categories are Account, Technical issue, and Other. Subjects are limited to 120 characters and messages and responses to 2,000 characters. Submit at most five requests per minute per account. The form asks users to leave out passwords, OTPs, private medical information, and other people's personal information.

- `GET /api/support/tickets?page=1&limit=20` and `GET /api/support/tickets/:ticketId` list and read the signed-in user's own tickets.
- `POST /api/support/tickets` accepts `category`, `subject`, and `message`. The server identifies the ticket owner from the session.
- `POST /api/support/tickets/:ticketId/responses` lets the owner reply with a `message` and `submissionId`. A reply reopens a closed ticket. The limits are 10 replies per minute and 200 responses per ticket.
- `GET /api/admin/support/tickets` and `GET /api/admin/support/tickets/:ticketId` serve the admin inbox at `/admin/support`. The inbox filters by category and status.
- `PATCH /api/admin/support/tickets/:ticketId/status` accepts an open or closed `status` and `confirm: true`. A status change leaves the original ticket and responses available.
- `POST /api/admin/support/tickets/:ticketId/responses` accepts `message` and a response `submissionId` (a version 4 UUID). Retrying with the same ID and text keeps a single response.

Replies are available in the owner's ticket detail, and each administrator reply sends the owner one in-app notification. The inbox marks open tickets where the user replied last. AuditLog records the administrator, ticket reference, action, timestamp, outcome, and status transition when applicable. Audit entries omit the subject, ticket body, and response text. A retry can finalize a pending audit outcome for an update already applied to the ticket.

## Administrative audit trail

Sensitive administrator writes use one [audit service](server/src/services/auditService.js) and one AuditLog collection. See the [coverage and recovery notes](docs/audit-coverage.md) for the audited operations, allowed metadata, and behavior when audit storage fails.
