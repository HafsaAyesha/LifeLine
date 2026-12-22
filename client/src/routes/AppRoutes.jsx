import { Link, Route, Routes } from 'react-router';
import AdminAccountRequestsPage from '../pages/AdminAccountRequestsPage.jsx';
import AdminBloodReportDetailPage from '../pages/AdminBloodReportDetailPage.jsx';
import AdminBloodReportsPage from '../pages/AdminBloodReportsPage.jsx';
import AdminCooldownSettingsPage from '../pages/AdminCooldownSettingsPage.jsx';
import AdminLayout from '../layouts/AdminLayout.jsx';
import PublicLayout from '../layouts/PublicLayout.jsx';
import AdminUserDetailPage from '../pages/AdminUserDetailPage.jsx';
import AdminUsersPage from '../pages/AdminUsersPage.jsx';
import AdminDashboardPage from '../pages/AdminDashboardPage.jsx';
import AccountPage from '../pages/AccountPage.jsx';
import AuthPage from '../pages/AuthPage.jsx';
import BloodRequestDetailPage from '../pages/BloodRequestDetailPage.jsx';
import BloodRequestsPage from '../pages/BloodRequestsPage.jsx';
import ContactRequestsPage from '../pages/ContactRequestsPage.jsx';
import DonorProfilePage from '../pages/DonorProfilePage.jsx';
import DonorSearchPage from '../pages/DonorSearchPage.jsx';
import DonationsPage from '../pages/DonationsPage.jsx';
import EmergencyAlertsPage from '../pages/EmergencyAlertsPage.jsx';
import HealthPage from '../pages/HealthPage.jsx';
import InstallPage from '../pages/InstallPage.jsx';
import NewBloodRequestPage from '../pages/NewBloodRequestPage.jsx';
import NotificationsPage from '../pages/NotificationsPage.jsx';
import NewSupportTicketPage from '../pages/NewSupportTicketPage.jsx';
import SupportTicketDetailPage from '../pages/SupportTicketDetailPage.jsx';
import SupportTicketsPage from '../pages/SupportTicketsPage.jsx';
import RequireAdmin from './RequireAdmin.jsx';
import RequireAuth from './RequireAuth.jsx';

export default function AppRoutes() {
  return (
    <Routes>
      <Route element={<PublicLayout />}>
        <Route index element={<HealthPage />} />
        <Route path="install" element={<InstallPage />} />
        <Route path="donor-search" element={<DonorSearchPage />} />
        <Route path="requests" element={<BloodRequestsPage key="public-requests" />} />
        <Route path="requests/:requestId" element={<BloodRequestDetailPage />} />
        <Route path="login" element={<AuthPage key="login" mode="login" />} />
        <Route path="register" element={<AuthPage key="register" mode="register" />} />
        <Route path="password-help" element={<AuthPage key="reset" mode="reset" />} />
        <Route element={<RequireAuth />}>
          <Route path="account" element={<AccountPage />} />
          <Route path="support" element={<SupportTicketsPage key="own-support" />} />
          <Route path="support/new" element={<NewSupportTicketPage />} />
          <Route path="support/:ticketId" element={<SupportTicketDetailPage key="own-ticket" />} />
          <Route path="admin" element={<RequireAdmin />}>
            <Route element={<AdminLayout />}>
              <Route index element={<AdminDashboardPage />} />
              <Route path="users" element={<AdminUsersPage />} />
              <Route path="users/:userId" element={<AdminUserDetailPage />} />
              <Route path="account-requests" element={<AdminAccountRequestsPage />} />
              <Route path="blood-reports" element={<AdminBloodReportsPage />} />
              <Route path="blood-reports/:reportId" element={<AdminBloodReportDetailPage />} />
              <Route path="settings/donation-cooldown" element={<AdminCooldownSettingsPage />} />
              <Route path="support" element={<SupportTicketsPage key="admin-support" admin />} />
              <Route path="support/:ticketId" element={<SupportTicketDetailPage key="admin-ticket" admin />} />
              <Route path="emergency-alerts" element={<EmergencyAlertsPage />} />
            </Route>
          </Route>
          <Route path="notifications" element={<NotificationsPage />} />
          <Route path="donor-profile" element={<DonorProfilePage />} />
          <Route path="donations" element={<DonationsPage />} />
          <Route path="requests/new" element={<NewBloodRequestPage />} />
          <Route path="requests/me" element={<BloodRequestsPage key="own-requests" own />} />
          <Route path="requests/me/:requestId" element={<BloodRequestDetailPage own />} />
          <Route path="contact-requests/inbox" element={<ContactRequestsPage inbox />} />
          <Route path="contact-requests/sent" element={<ContactRequestsPage />} />
        </Route>
        <Route path="*" element={
          <>
            <h1 className="h2">Page not found</h1>
            <Link to="/">Back to LifeLine</Link>
          </>
        } />
      </Route>
    </Routes>
  );
}
