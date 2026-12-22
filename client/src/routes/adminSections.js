export const adminSections = [
  {
    path: '/admin/users', nav: 'Users', title: 'User management', action: 'Manage users',
    description: 'Find accounts, review account details, and suspend or reactivate users.',
  },
  {
    path: '/admin/account-requests', nav: 'Account requests', title: 'Account requests', action: 'Review account requests',
    description: 'Help people who forgot their password and review account deletion requests.',
  },
  {
    path: '/admin/blood-reports', nav: 'Moderation', title: 'Blood request moderation', action: 'Review blood reports',
    description: 'Review reported requests and decide whether to dismiss a report, hide a request, or close it.',
  },
  {
    path: '/admin/settings/donation-cooldown', nav: 'Cooldown settings', title: 'Donation cooldown', action: 'Open cooldown settings',
    description: 'Review the approved interval used by donor cooldown checks and search.',
  },
  {
    path: '/admin/support', nav: 'Support inbox', title: 'Support inbox', action: 'Open support inbox',
    description: 'Read tickets, reply to their owners, and update ticket status.',
  },
  {
    path: '/admin/emergency-alerts', nav: 'Emergency alerts', title: 'Emergency alerts', action: 'Manage emergency alerts',
    description: 'Preview an in-app alert audience or review alert history.',
  },
];
