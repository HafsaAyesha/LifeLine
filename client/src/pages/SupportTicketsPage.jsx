import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { getSupportTickets } from '../api/api.js';
import { formatPakistanDateTime } from '../utils/calendarDate.js';
import { supportCategories, supportStatuses } from '../utils/supportTicketLabels.js';

export default function SupportTicketsPage({ admin = false }) {
  const [params, setParams] = useSearchParams();
  const page = params.get('page') ?? '1';
  const category = admin ? params.get('category') ?? '' : '';
  const status = admin ? params.get('status') ?? '' : '';
  const requestKey = JSON.stringify([page, category, status]);
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const filters = { page, ...(category ? { category } : {}), ...(status ? { status } : {}) };
    getSupportTickets(filters, admin, controller.signal).then((data) => {
      if (!controller.signal.aborted) setResult({ requestKey, attempt, data });
    }).catch((error) => {
      if (!controller.signal.aborted) setResult({ requestKey, attempt, error });
    });
    return () => controller.abort();
  }, [requestKey, page, category, status, admin, attempt]);

  const current = result?.requestKey === requestKey && result.attempt === attempt ? result : null;
  const { tickets, pagination } = current?.data ?? {};

  function changeFilter(event) {
    const { name, value } = event.target;
    const next = new URLSearchParams(params);
    if (value) next.set(name, value);
    else next.delete(name);
    next.delete('page');
    setParams(next);
  }

  function pageLink(nextPage) {
    const next = new URLSearchParams(params);
    next.set('page', String(nextPage));
    return '?' + next.toString();
  }

  return (
    <section className="noticeboard-page mx-auto">
      <header className="noticeboard-header mb-4">
        <h1 className={admin ? 'mb-0' : undefined}>{admin ? 'Support inbox' : 'My support tickets'}</h1>
        {!admin && <Link className="btn btn-light" to="new">New support request</Link>}
      </header>
      {admin && (
        <div className="account-section row g-3 mx-0 mb-4">
          <div className="col-sm-6">
            <label className="form-label" htmlFor="ticket-list-category">Category</label>
            <select className="form-select" id="ticket-list-category" name="category" value={category} onChange={changeFilter}>
              <option value="">All categories</option>
              {Object.entries(supportCategories).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </div>
          <div className="col-sm-6">
            <label className="form-label" htmlFor="ticket-list-status">Status</label>
            <select className="form-select" id="ticket-list-status" name="status" value={status} onChange={changeFilter}>
              <option value="">All statuses</option>
              {Object.entries(supportStatuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </div>
        </div>
      )}
      {!current && <p role="status">Loading tickets…</p>}
      {current?.error && (
        <div className="alert alert-danger" role="alert">
          <p>{current.error.message}</p>
          <button type="button" className="btn btn-outline-danger" onClick={() => setAttempt((count) => count + 1)}>Retry</button>
        </div>
      )}
      {tickets?.length === 0 && <p role="status">{admin ? 'No tickets match these filters.' : 'You have no tickets on this page.'}</p>}
      {tickets?.length > 0 && (
        <ul className="list-unstyled d-grid gap-3">
          {tickets.map((ticket) => (
            <li key={ticket.id} className="account-section">
              <h2 className="h5 text-break"><Link to={{ pathname: ticket.id, search: params.toString() }}>{ticket.subject}</Link></h2>
              {ticket.status === 'open' && ticket.lastReplyBy === (admin ? 'owner' : 'admin') && (
                <p className="mb-2"><span className="badge text-bg-warning">{admin ? 'User replied' : 'Support replied'}</span></p>
              )}
              <p className="mb-0">{supportCategories[ticket.category]} · {supportStatuses[ticket.status]} · Updated{' '}
                <time dateTime={ticket.updatedAt}>{formatPakistanDateTime(ticket.updatedAt)} PKT</time>
              </p>
            </li>
          ))}
        </ul>
      )}
      {pagination && (pagination.page > 1 || pagination.page < pagination.totalPages) && (
        <nav className="d-flex align-items-center flex-wrap gap-2" aria-label="Support ticket pages">
          {pagination.page > 1 && <Link className="btn btn-outline-secondary"
            to={pageLink(Math.min(pagination.page - 1, Math.max(pagination.totalPages, 1)))}>Previous page</Link>}
          {pagination.totalPages > 0 && <span>Page {pagination.page} of {pagination.totalPages}</span>}
          {pagination.page < pagination.totalPages && <Link className="btn btn-outline-secondary"
            to={pageLink(pagination.page + 1)}>Next page</Link>}
        </nav>
      )}
    </section>
  );
}
