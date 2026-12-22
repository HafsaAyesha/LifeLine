# Account request review

LifeLine records a pending request with an internal user ID, request type, and timestamp. The account request record contains no copy of the phone, email, password, verification evidence, or free-text notes. Duplicate submissions leave the existing timestamp intact.

## Password reset

A visitor supplies the mobile number used to sign in. A syntactically valid request receives the same HTTP 202 response whether an active account exists or not. An eligible account gets a pending record. The response confirms neither account existence nor message delivery.

Administrators work through pending requests at `/admin/account-requests`. The page shows the account's phone number so the administrator can contact the owner and verify their identity offline. A live pilot still needs an approved verification procedure.

After confirming the owner's identity, the administrator creates a temporary password. LifeLine shows it once, stores only its hash, and accepts it for 24 hours. Signing in with it requires a new password before a session starts. The previous password keeps working until then, so an unfinished reset does not lock anyone out. Finishing the reset ends the account's older sessions and keeps existing phone-sharing consent. The AuditLog records who issued the password and when, without the password.

Administrator and suspended accounts cannot receive a temporary password here. An administrator who forgets their password needs help from whoever operates the server.

## Account deletion

Only a signed-in account can request its own deletion or read its pending status. Submission never suspends an account, deletes records, or changes identifiers. Administrators see the request at `/admin/account-requests` and either dismiss it, which notifies the owner, or confirm the owner's identity offline and delete the account. Deletion is permanent. Administrator accounts cannot be deleted here.

| Erased | Kept, linked only to a random account ID |
| --- | --- |
| Phone, email, password hash and the rest of the account record | Blood requests. Open ones are closed. |
| Donor profile and donation history | Contact request history. Pending ones are declined and phone-sharing consent is removed. |
| Notifications and support tickets | Reports the person filed and their moderation decisions |
| Pending account requests | AuditLog entries, including who deleted the account and when |

The project owner chose this split on 22 December 2026. The kept records contain no name, phone, email or profile, but free text typed into a hospital location or report explanation is kept as written. A live pilot still needs its privacy owner to approve this policy, any time limits on kept records, and how database backups are handled.

Access ends before anything is erased. If deletion is interrupted, the request stays in the queue, cannot be dismissed, and running the deletion again finishes it. The phone number can be registered again afterwards.
