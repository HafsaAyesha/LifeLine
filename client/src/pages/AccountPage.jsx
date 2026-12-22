import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { getDeletionRequest, submitDeletionRequest } from '../api/api.js';
import DonationCooldownReminder from '../components/DonationCooldownReminder.jsx';
import SignOutButton from '../components/SignOutButton.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { formatPakistanDateTime } from '../utils/calendarDate.js';

export default function AccountPage() {
  const { user } = useAuth();
  const [deletion, setDeletion] = useState(null);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [deletionError, setDeletionError] = useState('');
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    getDeletionRequest(controller.signal).then(({ request }) => {
      if (!controller.signal.aborted) setDeletion(request);
    }).catch((error) => {
      if (!controller.signal.aborted) setDeletionError(error.message);
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [attempt]);

  async function submitDeletion(event) {
    event.preventDefault();
    setPending(true);
    setDeletionError('');
    try {
      const { request } = await submitDeletionRequest();
      setDeletion(request);
      setConfirming(false);
    } catch (error) {
      setDeletionError(error.message);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="account-panel mx-auto">
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-3 mb-4">
        <h1 className="mb-0">Your account</h1>
        <SignOutButton disabled={pending} onPendingChange={setSigningOut} />
      </div>
      {user.roles.includes('donor') && <DonationCooldownReminder key={user.id} />}

      <section className="account-section mb-3">
        <h2 className="h5 mb-3">Account details</h2>
        <dl className="row mb-2">
          <dt className="col-sm-4">Mobile number</dt><dd className="col-sm-8">{user.phone}</dd>
          <dt className="col-sm-4">Email</dt><dd className="col-sm-8 text-break">{user.email || 'No email added'}</dd>
          <dt className="col-sm-4">Roles</dt><dd className="col-sm-8 text-capitalize">{user.roles.join(', ')}</dd>
          <dt className="col-sm-4">Account status</dt><dd className="col-sm-8 text-capitalize">{user.status}</dd>
        </dl>
        <p className="text-secondary mb-0">An administrator handles phone verification separately.</p>
        <div className="d-flex flex-wrap gap-3 mt-3">
          {user.roles.includes('donor') && <Link to="/donor-profile">Manage donor profile</Link>}
          {user.roles.includes('admin') && <Link to="/admin">Admin dashboard</Link>}
          {user.roles.includes('admin') && <Link to="/admin/emergency-alerts">Emergency alerts</Link>}
          <Link to="/support">Support tickets</Link>
          <Link to="/requests/me">My blood requests</Link>
          {user.roles.includes('donor') && <Link to="/contact-requests/inbox">Contact inbox</Link>}
          {user.roles.includes('requester') && <Link to="/contact-requests/sent">Sent contact requests</Link>}
        </div>
      </section>

      <section className="account-section mb-3">
        <h2 className="h5 mb-2">Password help</h2>
        <Link to="/password-help">Request an admin-assisted password reset</Link>
      </section>

      <section className="account-section">
        <h2 className="h5 mb-2">Account deletion</h2>
        <p className="text-secondary">
          An administrator will contact you to confirm, then permanently erase your phone number, email, password, donor profile,
          donations, notifications, and support tickets. Your past blood requests are kept without your name or number.
          Nothing is erased until then.
        </p>
        {deletionError && <p className="alert alert-danger" role="alert">{deletionError}</p>}
        {loading ? <p role="status" className="mb-0">Checking for a pending request…</p> : deletion ? (
          <p className="alert alert-warning mb-0" role="status">
            Pending review. Requested {formatPakistanDateTime(deletion.requestedAt)} PKT.
          </p>
        ) : confirming ? (
          <form onSubmit={submitDeletion} className="d-flex flex-wrap gap-2">
            <button type="submit" className="btn btn-danger" disabled={pending || signingOut}>
              {pending ? 'Submitting…' : 'Confirm deletion request'}
            </button>
            <button type="button" className="btn btn-outline-secondary" disabled={pending} onClick={() => {
              setConfirming(false);
              setDeletionError('');
              setLoading(true);
              setAttempt((current) => current + 1);
            }}>Cancel</button>
          </form>
        ) : deletionError ? (
          <button type="button" className="btn btn-outline-secondary" onClick={() => {
            setDeletionError('');
            setLoading(true);
            setAttempt((current) => current + 1);
          }}>Try again</button>
        ) : (
          <button type="button" className="btn btn-outline-danger" disabled={signingOut} onClick={() => setConfirming(true)}>
            Request account deletion
          </button>
        )}
      </section>
    </div>
  );
}
