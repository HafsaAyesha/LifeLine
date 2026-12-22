import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { deleteRequestedAccount, dismissAccountRequest, getAccountRequests, issueTemporaryPassword } from '../api/api.js';
import { accountRequestKinds } from '../utils/accountRequestLabels.js';
import { formatPakistanDateTime } from '../utils/calendarDate.js';

const confirmLabels = { issue: 'Create password', delete: 'Delete permanently', dismiss: 'Confirm dismissal' };

function unavailableReason({ user }) {
  if (user.roles.includes('admin')) return 'Administrator accounts cannot be reset or deleted here.';
  return 'This account is suspended. Reactivate it before resetting the password.';
}

function AccountRequestCard({ request, onIssued, onDone, reload }) {
  const { id, kind, requestedAt, user, canIssuePassword, canDelete } = request;
  const [action, setAction] = useState('');
  const [verified, setVerified] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  function choose(next) {
    setAction(next);
    setVerified(false);
    setError('');
  }

  async function submit(event) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError('');
    try {
      if (action === 'issue') onIssued({ ...await issueTemporaryPassword(id), phone: user.phone });
      else if (action === 'delete') {
        await deleteRequestedAccount(id);
        onDone('Account deleted.');
      } else {
        await dismissAccountRequest(id);
        onDone('Request dismissed.');
      }
    } catch (failure) {
      setError(failure.message);
      setPending(false);
    }
  }

  return (
    <li className="account-section">
      <h2 className="h5">{accountRequestKinds[kind]}</h2>
      <dl className="row mb-2">
        <dt className="col-sm-4">Mobile number</dt><dd className="col-sm-8" dir="ltr">{user.phone}</dd>
        <dt className="col-sm-4">Account</dt>
        <dd className="col-sm-8 text-break"><Link to={`/admin/users/${user.id}`}>{user.id}</Link> · <span className="text-capitalize">{user.status}</span></dd>
        <dt className="col-sm-4">Requested</dt>
        <dd className="col-sm-8"><time dateTime={requestedAt}>{formatPakistanDateTime(requestedAt)} PKT</time></dd>
      </dl>
      {!canIssuePassword && !canDelete && <p className="text-secondary">{unavailableReason(request)}</p>}
      {error && (
        <div className="alert alert-danger" role="alert">
          <p>{error}</p>
          <button type="button" className="btn btn-sm btn-outline-danger" onClick={reload}>Refresh requests</button>
        </div>
      )}
      {action ? (
        <form onSubmit={submit} className="border-top pt-3">
          <fieldset disabled={pending}>
            {action !== 'dismiss' ? (
              <>
                {action === 'issue' ? (
                  <p>LifeLine shows a temporary password once. It works for 24 hours, and the owner must choose a new password when they use it.</p>
                ) : (
                  <>
                    <p><strong>This cannot be undone.</strong> It erases the phone number, email, password, donor profile, donations, notifications, and support tickets.</p>
                    <p>Open blood requests are closed. Past blood requests and admin records are kept without the person’s name or number.</p>
                  </>
                )}
                <div className="form-check mb-3">
                  <input className="form-check-input" type="checkbox" id={`verified-${id}`} checked={verified}
                    onChange={(event) => setVerified(event.target.checked)} />
                  <label className="form-check-label" htmlFor={`verified-${id}`}>I contacted this person and confirmed they own this account{action === 'delete' && ' and want it deleted'}.</label>
                </div>
              </>
            ) : <p>Dismiss this request? The account stays as it is, and the owner can send a new request.</p>}
            <div className="d-flex flex-wrap gap-2">
              <button type="submit" className="btn btn-danger" disabled={action !== 'dismiss' && !verified}>
                {pending ? 'Saving…' : confirmLabels[action]}
              </button>
              <button type="button" className="btn btn-outline-secondary" onClick={() => choose('')}>Cancel</button>
            </div>
          </fieldset>
        </form>
      ) : (
        <div className="d-flex flex-wrap gap-2">
          {canIssuePassword && <button type="button" className="btn btn-danger" onClick={() => choose('issue')}>Create temporary password</button>}
          {canDelete && <button type="button" className="btn btn-danger" onClick={() => choose('delete')}>Delete account</button>}
          <button type="button" className="btn btn-outline-secondary" onClick={() => choose('dismiss')}>Dismiss request</button>
        </div>
      )}
    </li>
  );
}

export default function AdminAccountRequestsPage() {
  const [params, setParams] = useSearchParams();
  const page = params.get('page') ?? '1';
  const kind = params.get('kind') ?? '';
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState(null);
  const [issued, setIssued] = useState(null);
  const [notice, setNotice] = useState('');
  const requestKey = JSON.stringify([page, kind, attempt]);
  const current = result?.requestKey === requestKey ? result : null;
  const { requests, pagination } = current?.data ?? {};
  const reload = () => setAttempt((count) => count + 1);

  useEffect(() => {
    const controller = new AbortController();
    getAccountRequests({ page, ...(kind ? { kind } : {}) }, controller.signal).then((data) => {
      if (!controller.signal.aborted) setResult({ requestKey, data });
    }).catch((error) => {
      if (!controller.signal.aborted) setResult({ requestKey, error });
    });
    return () => controller.abort();
  }, [page, kind, requestKey]);

  function pageLink(nextPage) {
    return '?' + new URLSearchParams({ ...(kind ? { kind } : {}), page: String(nextPage) });
  }

  return (
    <section className="noticeboard-page mx-auto">
      <header className="noticeboard-header mb-4">
        <h1 className="mb-2">Account requests</h1>
        <p className="mb-0">Call the account’s number and confirm the owner’s identity before you act. Oldest requests appear first.</p>
      </header>
      {issued && (
        <section className="alert alert-success" aria-label="Temporary password">
          <p>Temporary password for <span dir="ltr">{issued.phone}</span></p>
          <p className="h4 text-break" dir="ltr"><code>{issued.temporaryPassword}</code></p>
          <p>Give it to the owner now. You cannot see it again. It expires {formatPakistanDateTime(issued.expiresAt)} PKT.</p>
          <button type="button" className="btn btn-outline-secondary" onClick={() => setIssued(null)}>Hide password</button>
        </section>
      )}
      {notice && <p className="alert alert-success" role="status">{notice}</p>}
      <div className="account-section mb-4">
        <label className="form-label" htmlFor="account-request-kind">Request type</label>
        <select className="form-select" id="account-request-kind" value={kind}
          onChange={({ target }) => setParams(target.value ? { kind: target.value } : {})}>
          <option value="">All requests</option>
          {Object.entries(accountRequestKinds).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </div>
      {!current && <p role="status">Loading account requests…</p>}
      {current?.error && (
        <div className="alert alert-danger" role="alert">
          <p>{current.error.message}</p>
          <button type="button" className="btn btn-outline-danger" onClick={reload}>Retry</button>
        </div>
      )}
      {requests?.length === 0 && <p role="status">{pagination.totalResults ? 'There are no requests on this page.' : 'No pending account requests.'}</p>}
      {requests?.length > 0 && (
        <ul className="list-unstyled d-grid gap-3">
          {requests.map((request) => (
            <AccountRequestCard key={request.id} request={request} reload={reload}
              onIssued={(data) => { setNotice(''); setIssued(data); reload(); }}
              onDone={(message) => { setNotice(message); reload(); }} />
          ))}
        </ul>
      )}
      {pagination && (pagination.page > 1 || pagination.page < pagination.totalPages) && (
        <nav className="d-flex align-items-center flex-wrap gap-2" aria-label="Account request pages">
          {pagination.page > 1 && <Link className="btn btn-outline-secondary"
            to={pageLink(Math.min(pagination.page - 1, Math.max(pagination.totalPages, 1)))}>Previous page</Link>}
          {pagination.page < pagination.totalPages && <Link className="btn btn-outline-secondary"
            to={pageLink(pagination.page + 1)}>Next page</Link>}
        </nav>
      )}
    </section>
  );
}
