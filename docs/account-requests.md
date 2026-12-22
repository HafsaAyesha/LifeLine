# Account request review

LifeLine records a pending request with an internal user ID, request type, and timestamp. The account request record contains no copy of the phone, email, password, verification evidence, or free-text notes. Duplicate submissions leave the existing timestamp intact.

## Password reset

A visitor supplies the mobile number used to sign in. A syntactically valid request receives the same HTTP 202 response whether an active account exists or not. An eligible account gets a pending record. The response confirms neither account existence nor message delivery.

Administrators work through pending requests at `/admin/account-requests`. The page shows the account's phone number so the administrator can contact the owner and verify their identity offline. A live pilot still needs an approved verification procedure.

After confirming the owner's identity, the administrator creates a temporary password. LifeLine shows it once, stores only its hash, and accepts it for 24 hours. Signing in with it requires a new password before a session starts. The previous password keeps working until then, so an unfinished reset does not lock anyone out. Finishing the reset ends the account's older sessions and keeps existing phone-sharing consent. The AuditLog records who issued the password and when, without the password.

Administrator and suspended accounts cannot receive a temporary password here. An administrator who forgets their password needs help from whoever operates the server.

## Account deletion

Only a signed-in account can request its own deletion or read its pending status. Administrators see the request at `/admin/account-requests`. They can dismiss it, which notifies the owner, or suspend the account from its details page. Submission never suspends an account, deletes records, or changes identifiers.

The current user record is the only implemented account model containing direct identifiers. It holds the normalized phone, optional email, and password hash. The request record links to the user by ID. Future donor profiles, eligibility checks, donations, blood requests, contact requests, notifications, reports, and audit records require data review before any deletion tool is enabled.

Before enabling deletion or anonymization, approve which records have a specific retention purpose, how long they are retained, and which identifiers must be removed. The authorized process must then revoke access, remove direct identifiers and credentials from the account, check linked records and logs for identifiers, and remove or irreversibly anonymize unnecessary copies. Preserve only records covered by the approved policy and record the reviewer, decision, timestamp, and outcome without copying personal identifiers into the audit entry. Requests remain pending while this policy and the administrative process are unresolved.
