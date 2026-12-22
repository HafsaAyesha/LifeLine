# Administrative audit coverage

All application audit writes pass through `server/src/services/auditService.js` into the existing AuditLog collection. New entries record an authenticated actor, action, target type, target ID or setting key, creation time, and outcome. Permissions and same-origin checks run before the administrative service is called.

| Administrative operation | Audit action | Additional metadata |
| --- | --- | --- |
| Suspend or reactivate an account | `user.suspend`, `user.reactivate` | Action identifies the status change. The latest suspension reason stays on the private account record. |
| Create a temporary password or dismiss a reset request | `passwordReset.issue`, `passwordReset.dismiss` | Account ID. The password is never recorded. |
| Dismiss or complete an account deletion request | `accountDeletion.dismiss`, `accountDeletion.complete` | Account ID |
| Dismiss a blood request report | `bloodReport.dismiss` | Report ID and its controlled reason category |
| Hide or close a reported request | `bloodRequest.hide`, `bloodRequest.close` | Report ID and its controlled reason category. The moderator's explanation stays on the private report record. |
| Directly close or fulfil another user's blood request as an administrator | `bloodRequest.close`, `bloodRequest.fulfill` | Request ID. An owner's ordinary status change continues to record actor and time on the request itself. |
| Activate or deactivate the approved cooldown setting | `setting.donationCooldown.change` | Setting key and previous and new approved policy snapshots |
| Close or reopen a support ticket | `supportTicket.status` | Previous and new status |
| Reply to a support ticket | `supportTicket.respond` | Ticket ID |
| Create an emergency alert or retry an incomplete send | `emergencyAlert.send` | Pilot city, optional blood group, and notification counts. A retry uses the alert's existing entry. |
| Grant or remove privileged roles, assign support tickets, cancel alerts | No application operation | These actions have no application routes. |

The audit service selects metadata per action. It omits credentials, contact details, eligibility answers, free-text reasons, alert messages, and support content. Older audit entries may contain historical free-text reasons. Normal model reads exclude that legacy field. The application provides no audit data viewing, editing, or deletion route. The admin alert history reads alert records and their delivery counts. Audit review uses restricted operational database access.

## Write failures and recovery

The pilot runs standalone MongoDB, which cannot use multi-document transactions for these writes. The service records an audit intent before a sensitive write. If intent creation fails, the action returns an API error before the change or alert delivery begins. A known concurrency conflict is recorded as a conflict.

If a domain write or outcome update fails after the intent is recorded, the API reports an error. The intent can remain pending if the write outcome is unknown. Account, request, report, support, and setting records retain the audit reference for applied changes. Retrying uses that reference to finalize the outcome without repeating the completed change. When a direct request closure or fulfilment was already applied, the API still returns its usual terminal-state conflict after repairing the audit outcome.

An alert can leave partial notification records if its delivery or outcome write fails. Retrying deduplicates notifications for that alert. If the audit outcome is already complete and only the alert history write was interrupted, retry repairs the history from the recorded counts. An interrupted intent with no linked applied record requires operator review. Do not infer success from an intent alone.
