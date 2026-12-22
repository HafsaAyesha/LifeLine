export class ApiError extends Error {
  constructor(message, status, errors = []) {
    super(message);
    this.status = status;
    this.errors = errors;
  }
}

export const sessionEvents = new EventTarget();

async function request(path, { method = 'GET', body, signal, cache, authenticated = false } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  let response;
  try {
    response = await fetch(`/api${path}`, {
      credentials: 'same-origin',
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
      cache,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ApiError('Could not reach LifeLine. Try again.');
  }

  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.success) {
    if (authenticated && !signal?.aborted) {
      if (response.status === 401) sessionEvents.dispatchEvent(new Event('invalid'));
      if (response.status === 403 && path.startsWith('/admin/') && path !== '/admin/session') {
        sessionEvents.dispatchEvent(new Event('admin-recheck'));
      }
    }
    throw new ApiError(
      typeof payload?.message === 'string' ? payload.message : 'LifeLine could not complete the request. Try again.',
      response.status,
      Array.isArray(payload?.errors) ? payload.errors : [],
    );
  }

  return payload.data;
}

export const getHealth = (options) => request('/health', options);
export const getCurrentAccount = () => request('/auth/me');
export const signIn = (body) => request('/auth/login', { method: 'POST', body });
export const registerAccount = (body) => request('/auth/register', { method: 'POST', body });
export const signOut = () => request('/auth/logout', { method: 'POST' });
export const replaceTemporaryPassword = (body) => request('/auth/temporary-password', { method: 'POST', body });
export const submitPasswordReset = (body) => request('/auth/password-reset-request', { method: 'POST', body });
export const getDeletionRequest = (signal) => request('/account/deletion-request', { signal, authenticated: true });
export const submitDeletionRequest = () => request('/account/deletion-request', {
  method: 'POST', authenticated: true,
});
export const getDonorOptions = (signal) => request('/donors/options', { signal, authenticated: true });
export const getDonorSearchOptions = (signal) => request('/donors/search/options', { signal });
export function searchDonors({ bloodGroup, city, area, page }, signal) {
  const query = new URLSearchParams({ page: String(page) });
  if (bloodGroup) query.set('bloodGroup', bloodGroup);
  if (city) query.set('city', city);
  if (area) query.set('area', area);
  return request(`/donors/search?${query}`, { signal });
}
export const getDonorProfile = (signal) => request('/donors/me', { signal, authenticated: true });
export const getDonorCooldown = (signal) => request('/donors/me/cooldown', { signal, authenticated: true });
export const claimDonorCooldownReminder = () => request('/donors/me/cooldown-reminder/claim', {
  method: 'POST', authenticated: true,
});
export const saveDonorProfile = (body, updating) => request('/donors/me', {
  method: updating ? 'PATCH' : 'POST', body, authenticated: true,
});
export const getDonationHistory = (page, signal) => request(`/donations/me?page=${page}`, {
  signal, authenticated: true,
});
export const logDonation = (body) => request('/donations/me', {
  method: 'POST', body, authenticated: true,
});
export const updateDonation = (id, body) => request(`/donations/me/${encodeURIComponent(id)}`, {
  method: 'PATCH', body, authenticated: true,
});
export const deleteDonation = (id) => request(`/donations/me/${encodeURIComponent(id)}`, {
  method: 'DELETE', authenticated: true,
});
export const getBloodRequests = (page, own, signal) => request(
  `/requests${own ? '/me' : ''}?${new URLSearchParams({ page: String(page) })}`,
  { signal, authenticated: own },
);
export const getBloodRequest = (id, own, signal) => request(
  `/requests${own ? '/me' : ''}/${encodeURIComponent(id)}`, { signal, authenticated: own },
);
export const createBloodRequest = (body) => request('/requests', { method: 'POST', body, authenticated: true });
export const updateBloodRequestStatus = (id, status) => request(
  `/requests/${encodeURIComponent(id)}/status`, { method: 'PATCH', body: { status }, authenticated: true },
);

export const sendContactRequest = (body, signal) => request('/contact-requests', {
  method: 'POST', body, signal, authenticated: true,
});
export const getContactRequests = (page, inbox, signal) => request(
  `/contact-requests/${inbox ? 'inbox' : 'sent'}?${new URLSearchParams({ page: String(page) })}`,
  { signal, authenticated: true },
);
export const decideContactRequest = (id, body, signal) => request(
  `/contact-requests/${encodeURIComponent(id)}/decision`,
  { method: 'PATCH', body, signal, authenticated: true },
);
export const getConsentedContact = (id, signal) => request(
  `/contact-requests/${encodeURIComponent(id)}/contact`,
  { signal, cache: 'no-store', authenticated: true },
);

export const notificationEvents = new EventTarget();

export const getNotifications = (page, signal) => request(
  `/notifications?${new URLSearchParams({ page: String(page) })}`, { signal, authenticated: true },
);
export const getUnreadNotificationCount = (signal) => request('/notifications/unread-count', {
  signal, authenticated: true,
});
export async function markNotificationRead(id, signal) {
  const data = await request(`/notifications/${encodeURIComponent(id)}/read`, {
    method: 'PATCH', signal, authenticated: true,
  });
  notificationEvents.dispatchEvent(new Event('change'));
  return data;
}

export const checkAdminSession = (signal) => request('/admin/session', { signal, authenticated: true });

const emergencyAlerts = '/admin/emergency-alerts';
export const getEmergencyAlertHistory = (page, signal) => request(
  `${emergencyAlerts}?${new URLSearchParams({ page: String(page) })}`, { signal, authenticated: true },
);
export const previewEmergencyAlert = (target) => request(
  `${emergencyAlerts}/preview?${new URLSearchParams(target)}`, { authenticated: true },
);
export const sendEmergencyAlert = (body) => request(emergencyAlerts, { method: 'POST', body, authenticated: true });
export const retryEmergencyAlert = (id) => request(`${emergencyAlerts}/${encodeURIComponent(id)}/retry`, {
  method: 'POST', body: { confirm: true }, authenticated: true,
});

const adminUsers = '/admin/users';
export const getAdminUsers = (filters, signal) => request(
  `${adminUsers}?${new URLSearchParams(filters)}`, { signal, authenticated: true },
);
export const getAdminUser = (id, signal) => request(`${adminUsers}/${encodeURIComponent(id)}`, {
  signal, authenticated: true,
});
export const changeAdminUserStatus = (id, action, body) => request(
  `${adminUsers}/${encodeURIComponent(id)}/${action}`, { method: 'POST', body, authenticated: true },
);

export const reportBloodRequest = (id, body) => request(`/requests/${encodeURIComponent(id)}/reports`, {
  method: 'POST', body, authenticated: true,
});
const bloodReports = '/admin/blood-reports';
export const getBloodReports = (filters, signal) => request(`${bloodReports}?${new URLSearchParams(filters)}`, {
  signal, authenticated: true,
});
export const getBloodReport = (id, signal) => request(`${bloodReports}/${encodeURIComponent(id)}`, {
  signal, authenticated: true,
});
export const decideBloodReport = (id, body) => request(`${bloodReports}/${encodeURIComponent(id)}/decision`, {
  method: 'POST', body, authenticated: true,
});

const cooldownSettings = '/admin/settings/donation-cooldown';
export const getCooldownSettings = (signal) => request(cooldownSettings, { signal, authenticated: true });
export const updateCooldownSettings = (body) => request(cooldownSettings, { method: 'PUT', body, authenticated: true });

const supportTickets = '/support/tickets';
const adminSupportTickets = '/admin/support/tickets';

export const getSupportTickets = (filters, admin, signal) => request(
  `${admin ? adminSupportTickets : supportTickets}?${new URLSearchParams(filters)}`,
  { signal, authenticated: true },
);
export const getSupportTicket = (id, admin, signal) => request(
  `${admin ? adminSupportTickets : supportTickets}/${encodeURIComponent(id)}`, { signal, authenticated: true },
);
export const submitSupportTicket = (body) => request(supportTickets, { method: 'POST', body, authenticated: true });
export const updateSupportTicket = (id, status) => request(
  `${adminSupportTickets}/${encodeURIComponent(id)}/status`,
  { method: 'PATCH', body: { status, confirm: true }, authenticated: true },
);
export const respondToSupportTicket = (id, admin, body) => request(
  `${admin ? adminSupportTickets : supportTickets}/${encodeURIComponent(id)}/responses`, { method: 'POST', body, authenticated: true },
);

const accountRequests = '/admin/account-requests';
export const getAccountRequests = (filters, signal) => request(
  `${accountRequests}?${new URLSearchParams(filters)}`, { signal, authenticated: true },
);
export const issueTemporaryPassword = (id) => request(
  `${accountRequests}/${encodeURIComponent(id)}/temporary-password`, { method: 'POST', body: { confirm: true }, authenticated: true },
);
export const dismissAccountRequest = (id) => request(
  `${accountRequests}/${encodeURIComponent(id)}/dismiss`, { method: 'POST', body: { confirm: true }, authenticated: true },
);
export const deleteRequestedAccount = (id) => request(
  `${accountRequests}/${encodeURIComponent(id)}/delete-account`, { method: 'POST', body: { confirm: true }, authenticated: true },
);
