# Live pilot policy and authorized onboarding

**Live pilot policy and organizational onboarding are PENDING APPROVAL.** The repository defines a one-city scope and technical controls. It contains no formally approved operating policy or appointed operators for a live pilot. The project owner must identify the authorized decision-makers where none are defined below.

## Decisions before accepting real users or requests

| Pending decision | Existing written scope or technical control | Required approval and release impact |
| --- | --- | --- |
| Geographic scope and who can participate | Architecture calls for one city. Unset locations prevent location-dependent workflows. Public accounts start as requesters. | Project owner or authorized pilot operator approves the city, areas, participants and access policy. Without it, there is no approved live audience or location configuration. |
| Staffing and roles | Admin permissions are checked on the current active account. Moderation actions are audited. A local-only command grants roles outside production. No first-admin or trusted-role provisioning workflow exists for a live pilot. | Project owner authorizes named operators, permissions, availability and escalation cover. Without it, there is no approved operator to oversee accounts or notices. |
| Moderation and abusive requests | Users can report, admins can dismiss, hide or close, and notice location labels remain unverified. | Authorized pilot leadership approves review responsibilities, response timelines, appeals and abuse escalation. Until then, technical controls have no agreed operating process. |
| User support and incidents | Private tickets and admin responses are available. Reset/deletion requests are recorded for review. | Authorized support and privacy operators approve intake, incident escalation and identity checks. This blocks handling real support cases or exercising account recovery and deletion. |
| Donor consent and privacy | Public results are allowlisted. Phone sharing requires explicit consent and a valid linked notice if supplied. Private APIs bypass PWA Cache Storage. | Pilot and privacy owners approve consent communication, contact expectations, access, retention, sharing and removal. Unapproved real contact and personal-data processing block launch. |
| Medical scope and disclaimer | The self-check is unavailable. Staff decide final suitability. Cooldown and treatment of unconfirmed donations are configured only with a reviewed policy. | Qualified reviewer approves medical wording, cooldown and qualifying evidence. Authorized pilot leadership decides whether the pilot can operate while the self-check is disabled. See [self-check review](self-check-review.md). |
| Suspension and complaints | Admins may suspend ordinary accounts, which invalidates existing sessions and consent. Reactivation needs fresh login and consent. | Authorized pilot leadership approves triggers, appeals, incident follow-up and admin oversight. |
| Emergency escalation | Public guidance directs urgent cases to local services. Alerts are admin-only and in-app. | Pilot leadership approves emergency wording, escalation responsibility and when in-app broadcasts may be used. No external delivery is implied. |
| Monitoring, reporting, pause and expansion | Operators can inspect audit outcomes and alert history. Phase 1 has a defined scope and release checklist. | Pilot owner approves data-minimized metrics, reporting cadence, pause criteria, escalation triggers and conditions for any expansion. |

## Account onboarding

| Account or process | Implemented behavior | Pending authorization or safeguard |
| --- | --- | --- |
| Public requester | Self-registers with a unique normalized phone and password. The API assigns only requester. Sign-in uses an HttpOnly cookie. | Approve participant invitation or acceptance rules and any real identity or phone checks. Phone verification is not implied by registration. |
| Donor and dual-role accounts | A donor can create a private profile and choose listing visibility. Existing roles can coexist. | Approve a restricted donor-role enablement and verification process. No public role change or approved donation confirmation workflow exists. |
| Administrator and moderator | Active accounts already assigned admin can use admin endpoints. Administrative status and role changes are protected from public routes. There is no separate moderator role. | Project owner must approve a one-time initial administrator bootstrap and subsequent role assignment and recovery. Use a verified account, an authorized server-side operator, individual credentials, restricted access and an operational audit. The local `grant:role` command refuses to run in production and is not an authorized live bootstrap. |
| Suspension, recovery and deletion | Suspension/reactivation is administrator-only for ordinary accounts and audited. Administrators can issue a one-time temporary password for a reset request. They can also dismiss a deletion request or permanently delete the account. | Approve identity verification, secure recovery or deletion operations, support responsibilities and complaint escalation. Approve what [account deletion](account-requests.md#account-deletion) erases and keeps. |

Before opening registration to real participants, record approvals, named owners, emergency contacts, launch gates and pause authority in the organization's approved operating policy. See the [release checklist](phase-1-pilot-rehearsal.md) for technical and production verification.
