import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import { getSupportTicket, respondToSupportTicket, updateSupportTicket } from '../api/api.js';
import { formatPakistanDateTime } from '../utils/calendarDate.js';
import { supportCategories, supportStatuses } from '../utils/supportTicketLabels.js';

const replyCopy = {
  admin: {
    label: 'Response to ticket owner', help: 'The ticket owner can read this response. Leave out private information.',
    action: 'Send response', sent: 'Response sent to the ticket owner.',
  },
  owner: {
    label: 'Your reply', help: 'Leave out passwords, OTPs, and private medical information.',
    action: 'Send reply', sent: 'Reply sent.',
  },
};

function TicketReplyForm({ ticket, admin, onUpdate, reload }) {
  const { label, help, action, sent } = replyCopy[admin ? 'admin' : 'owner'];
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const submission = useRef(null);

  async function submit(event) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setFeedback(null);
    submission.current ??= crypto.randomUUID();
    try {
      const { ticket: saved, notificationRecorded } = await respondToSupportTicket(
        ticket.id, admin, { message, submissionId: submission.current },
      );
      submission.current = null;
      setMessage('');
      setFeedback({ message: sent + (notificationRecorded === false ? ' LifeLine could not create their notification.' : '') });
      onUpdate(saved);
    } catch (error) {
      setFeedback({ error: error.errors?.[0]?.message || error.message });
      reload();
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit}>
      {feedback?.message && <p className="alert alert-success" role="status">{feedback.message}</p>}
      {feedback?.error && <p className="alert alert-danger" role="alert">{feedback.error}</p>}
      <fieldset disabled={saving}>
        <label htmlFor="support-response" className="form-label">{label}</label>
        <textarea id="support-response" className="form-control" value={message} required rows={4} maxLength={2000}
          onChange={(event) => { submission.current = null; setMessage(event.target.value); }} aria-describedby="support-response-help" />
        <p id="support-response-help" className="form-text">
          {help}{!admin && ticket.status === 'closed' && ' Replying reopens this ticket.'}
        </p>
        <button type="submit" className="btn btn-danger" disabled={!message.trim()}>{saving ? 'Saving…' : action}</button>
      </fieldset>
    </form>
  );
}

function TicketAdminActions({ ticket, onUpdate, reload }) {
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const nextStatus = ticket.status === 'open' ? 'closed' : 'open';
  const statusAction = nextStatus === 'closed' ? 'Close ticket' : 'Reopen ticket';

  async function save(event, action) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setFeedback(null);
    try {
      const { ticket: saved } = await action();
      onUpdate(saved);
    } catch (error) {
      setFeedback({ error: error.errors?.[0]?.message || error.message });
      setConfirming(false);
      reload();
    } finally {
      setSaving(false);
    }
  }

  function saveStatus(event) {
    return save(event, async () => {
      const result = await updateSupportTicket(ticket.id, nextStatus);
      setFeedback({ message: 'Ticket status updated.' });
      setConfirming(false);
      return result;
    });
  }

  return (
    <section className="account-section mt-3">
      <h2 className="h5">Manage ticket</h2>
      {feedback?.message && <p className="alert alert-success" role="status">{feedback.message}</p>}
      {feedback?.error && <p className="alert alert-danger" role="alert">{feedback.error}</p>}
      {confirming ? (
        <form onSubmit={saveStatus} className="mb-3">
          <p>Change the ticket status to {supportStatuses[nextStatus].toLowerCase()}?</p>
          <div className="d-flex flex-wrap gap-2">
            <button type="submit" className="btn btn-danger" disabled={saving}>Confirm status change</button>
            <button type="button" className="btn btn-outline-secondary" disabled={saving} autoFocus onClick={() => setConfirming(false)}>Cancel</button>
          </div>
        </form>
      ) : (
        <button type="button" className="btn btn-outline-secondary mb-3" disabled={saving} onClick={() => setConfirming(true)}>
          {statusAction}
        </button>
      )}
      <div className="border-top pt-3">
        <TicketReplyForm ticket={ticket} admin onUpdate={onUpdate} reload={reload} />
      </div>
    </section>
  );
}

function TicketDetail({ id, admin }) {
  const location = useLocation();
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const reload = () => setAttempt((count) => count + 1);

  useEffect(() => {
    const controller = new AbortController();
    getSupportTicket(id, admin, controller.signal).then((data) => {
      if (!controller.signal.aborted) setResult(data);
    }).catch((error) => {
      if (!controller.signal.aborted) setResult((previous) => ({ ...previous, error }));
    });
    return () => controller.abort();
  }, [id, admin, attempt]);

  const { ticket, error } = result ?? {};

  return (
    <section className="account-panel mx-auto">
      <header className="noticeboard-header mb-4">
        <h1>Support ticket</h1>
        <Link className="btn btn-outline-light" to={{ pathname: admin ? '/admin/support' : '/support', search: location.search }}>
          {admin ? 'Back to inbox' : 'Back to my tickets'}
        </Link>
      </header>
      {!result && <p role="status">Loading ticket…</p>}
      {location.state?.submitted && ticket && <p role="status" className="alert alert-success">Support request submitted.</p>}
      {error && (
        <div className="alert alert-danger" role="alert">
          <p>{error.message}</p>
          <button type="button" className="btn btn-outline-danger" onClick={reload}>Retry</button>
        </div>
      )}
      {ticket && (
        <>
          <article className="account-section">
            <h2 className="h5 text-break">{ticket.subject}</h2>
            <p>{supportCategories[ticket.category]} · <span className="fw-semibold">{supportStatuses[ticket.status]}</span>{' '}·{' '}
              <time dateTime={ticket.createdAt}>{formatPakistanDateTime(ticket.createdAt)} PKT</time>
            </p>
            {admin && <p className="text-break">
              Account <Link to={`/admin/users/${ticket.userId}`}>{ticket.userId}</Link>
            </p>}
            <p className="text-break mb-0" style={{ whiteSpace: 'pre-wrap' }}>{ticket.message}</p>
          </article>
          <section className="account-section mt-3">
            <h2 className="h5">Responses</h2>
            {ticket.responses.length === 0 ? <p className="mb-0">No responses yet.</p> : (
              <ul className="list-unstyled mb-0">
                {ticket.responses.map((response, index) => (
                  <li key={index} className="border-top pt-2">
                    <span className="fw-semibold">{response.author === 'owner' ? (admin ? 'Ticket owner' : 'You') : 'Support'}</span>{' '}
                    <time className="small text-secondary" dateTime={response.createdAt}>{formatPakistanDateTime(response.createdAt)} PKT</time>
                    <p className="text-break" style={{ whiteSpace: 'pre-wrap' }}>{response.message}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>
          {!admin && (
            <section className="account-section mt-3" aria-label="Reply to support">
              <TicketReplyForm ticket={ticket} onUpdate={(saved) => setResult({ ticket: saved })} reload={reload} />
            </section>
          )}
          {admin && <TicketAdminActions ticket={ticket} onUpdate={(saved) => setResult({ ticket: saved })} reload={reload} />}
        </>
      )}
    </section>
  );
}

export default function SupportTicketDetailPage({ admin = false }) {
  const { ticketId } = useParams();
  return <TicketDetail key={ticketId} id={ticketId} admin={admin} />;
}
