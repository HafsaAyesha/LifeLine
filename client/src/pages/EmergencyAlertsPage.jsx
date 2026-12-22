import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  getDonorSearchOptions, getEmergencyAlertHistory, previewEmergencyAlert, retryEmergencyAlert, sendEmergencyAlert,
} from '../api/api.js';
import { formatPakistanDateTime } from '../utils/calendarDate.js';

const inAppOnly = 'This alert creates an in-app notification only. It does not send SMS, email, or push notifications.';
const emptyDraft = { city: '', bloodGroup: '', message: '' };

function AlertOutcome({ alert }) {
  const { status, recipientCount, createdCount, failedCount } = alert;
  if (status === 'processing') return <p className="mb-0">Recording started. Final counts are unavailable.</p>;

  return (
    <dl className="row mb-0">
      <dt className="col-sm-6">Recipients</dt><dd className="col-sm-6">{recipientCount}</dd>
      <dt className="col-sm-6">Notifications recorded</dt><dd className="col-sm-6">{createdCount}</dd>
      <dt className="col-sm-6">Failed to record</dt><dd className="col-sm-6 mb-0">{failedCount}</dd>
    </dl>
  );
}

function AlertForm({ options, onChange }) {
  const [draft, setDraft] = useState(emptyDraft);
  const [preview, setPreview] = useState(null);
  const [result, setResult] = useState(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  function change(event) {
    setDraft({ ...draft, [event.target.name]: event.target.value });
    setPreview(null);
    setConfirmed(false);
    setError('');
  }

  function target() {
    return { city: draft.city, ...(draft.bloodGroup ? { bloodGroup: draft.bloodGroup } : {}) };
  }

  async function review(event) {
    event.preventDefault();
    setError('');
    setBusy('preview');
    setConfirmed(false);
    try {
      const { count } = await previewEmergencyAlert(target());
      setPreview({ count, submissionId: crypto.randomUUID() });
    } catch (failure) {
      setPreview(null);
      setError(failure.message);
    } finally {
      setBusy('');
    }
  }

  async function send() {
    if (busy || !confirmed || !preview?.count) return;
    setError('');
    setBusy('send');
    try {
      const { alert } = await sendEmergencyAlert({
        ...target(), message: draft.message, submissionId: preview.submissionId, confirm: true,
      });
      setResult(alert);
    } catch (failure) {
      setError(failure.errors?.[0]?.message || failure.message);
    } finally {
      onChange();
      setBusy('');
    }
  }

  if (result) return (
    <div className="noticeboard-panel p-3 p-sm-4 mb-4">
      <section aria-label="Alert result" role="status" className="mb-3">
        <h2 className="h5">Alert result</h2>
        <AlertOutcome alert={result} />
      </section>
      <button type="button" className="btn btn-outline-danger" onClick={() => {
        setDraft(emptyDraft);
        setResult(null);
        setPreview(null);
        setConfirmed(false);
      }}>Compose another alert</button>
    </div>
  );

  return (
    <form className="noticeboard-panel p-3 p-sm-4 mb-4" onSubmit={review}>
      <h2 className="h5 mb-3">Compose alert</h2>
      <fieldset disabled={Boolean(busy)}>
        <div className="row g-3">
          <div className="col-sm-6">
            <label className="form-label" htmlFor="alert-city">City</label>
            <select className="form-select" id="alert-city" name="city" required value={draft.city} onChange={change}>
              <option value="">Choose a city</option>
              {options.locations.map(({ city }) => <option key={city}>{city}</option>)}
            </select>
          </div>
          <div className="col-sm-6">
            <label className="form-label" htmlFor="alert-blood-group">Blood group</label>
            <select className="form-select" id="alert-blood-group" name="bloodGroup" value={draft.bloodGroup} onChange={change}>
              <option value="">All blood groups in the selected city</option>
              {options.bloodGroups.map((group) => <option key={group}>{group}</option>)}
            </select>
          </div>
          <div className="col-12">
            <label className="form-label" htmlFor="alert-message">Message</label>
            <textarea className="form-control" name="message" id="alert-message" rows="3" maxLength={240}
              required value={draft.message} onChange={change} aria-describedby="alert-message-help" />
            <div id="alert-message-help" className="form-text">Use public information only. Leave out personal and medical details.</div>
          </div>
        </div>
        <button type="submit" className="btn btn-outline-danger mt-3" disabled={Boolean(preview?.count)}>
          {busy === 'preview' ? 'Checking audience…' : 'Preview audience'}
        </button>
        {preview && (
          <div className="border-top pt-3 mt-3">
            <p role="status">
              {preview.count} eligible {preview.count === 1 ? 'donor' : 'donors'} in {draft.city}
              {draft.bloodGroup ? ` with blood group ${draft.bloodGroup}` : ' across all blood groups'}.
              {' '}Eligibility is checked again when you send.
            </p>
            {preview.count > 0 && (
              <>
                <div className="form-check mb-3">
                  <input className="form-check-input" type="checkbox" id="alert-confirm" checked={confirmed}
                    onChange={(event) => setConfirmed(event.target.checked)} />
                  <label className="form-check-label" htmlFor="alert-confirm">I confirm this message and audience for an in-app alert.</label>
                </div>
                <button type="button" className="btn btn-danger" disabled={!confirmed} onClick={send}>
                  {busy === 'send' ? 'Recording alert…' : 'Send in-app alert'}
                </button>
              </>
            )}
          </div>
        )}
      </fieldset>
      {error && <p className="alert alert-danger mt-3 mb-0" role="alert">{error}</p>}
    </form>
  );
}

function AlertHistory({ page, version, onChange }) {
  const [history, setHistory] = useState(null);
  const [error, setError] = useState('');
  const [retryId, setRetryId] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    getEmergencyAlertHistory(page, controller.signal).then((data) => {
      if (!controller.signal.aborted) setHistory({ data, page, version });
    }).catch((failure) => {
      if (!controller.signal.aborted) setHistory({ error: failure.message, page, version });
    });
    return () => controller.abort();
  }, [page, version]);

  async function retry(id) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await retryEmergencyAlert(id);
      setRetryId(null);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
      onChange();
    }
  }

  const current = history?.page === page && history.version === version ? history : null;
  const pagination = current?.data?.pagination;
  return (
    <section className="noticeboard-panel p-3 p-sm-4" aria-labelledby="alert-history">
      <h2 className="h5" id="alert-history">Alert history</h2>
      <button type="button" className="btn btn-sm btn-outline-secondary mb-3" onClick={onChange}>Refresh history</button>
      {!current && <p role="status" className="mb-0">Loading alert history…</p>}
      {current?.error && <p role="alert" className="alert alert-danger mb-0">{current.error}</p>}
      {error && <p role="alert" className="alert alert-danger">{error}</p>}
      {current?.data?.alerts.length === 0 && <p className="mb-0">There are no alerts on this page.</p>}
      {current?.data?.alerts.map((alert) => (
        <article className="border-top py-3" key={alert.id}>
          <h3 className="h6 text-break">{alert.message}</h3>
          <p className="small text-secondary mb-2">
            {alert.city} · {alert.bloodGroup ?? 'All blood groups'} · {formatPakistanDateTime(alert.createdAt)} PKT
          </p>
          <p className="small text-secondary mb-2 text-break">Sender account {alert.senderId}</p>
          <AlertOutcome alert={alert} />
          {alert.canRetry && (
            retryId === alert.id ? (
              <div className="mt-2">
                <p>Retry with the same criteria and current donor eligibility. Existing notifications will be kept.</p>
                <div className="d-flex flex-wrap gap-2">
                  <button type="button" className="btn btn-outline-danger" disabled={busy} onClick={() => retry(alert.id)}>
                    Confirm retry
                  </button>
                  <button type="button" className="btn btn-outline-secondary" disabled={busy}
                    onClick={() => setRetryId(null)}>Cancel</button>
                </div>
              </div>
            ) : <button type="button" className="btn btn-sm btn-outline-danger mt-2" disabled={busy}
              onClick={() => setRetryId(alert.id)}>Retry alert</button>
          )}
        </article>
      ))}
      {pagination && (pagination.page > 1 || pagination.totalPages > 1) && (
        <nav className="d-flex flex-wrap gap-3" aria-label="Alert history pages">
          {pagination.page > 1 && <Link to={`?page=${Math.min(pagination.page - 1, Math.max(1, pagination.totalPages))}`}>Previous page</Link>}
          {pagination.page < pagination.totalPages && <Link to={`?page=${pagination.page + 1}`}>Next page</Link>}
        </nav>
      )}
    </section>
  );
}

export default function EmergencyAlertsPage() {
  const [params] = useSearchParams();
  const page = params.get('page') ?? '1';
  const [version, setVersion] = useState(0);
  const [options, setOptions] = useState(null);
  const [optionsError, setOptionsError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const refresh = () => setVersion((current) => current + 1);

  useEffect(() => {
    const controller = new AbortController();
    getDonorSearchOptions(controller.signal).then((data) => {
      if (!controller.signal.aborted) setOptions(data);
    }).catch((failure) => {
      if (!controller.signal.aborted) setOptionsError(failure.message);
    });
    return () => controller.abort();
  }, [attempt]);

  return (
    <div className="account-panel mx-auto">
      <header className="noticeboard-header mb-4">
        <h1 className="mb-2">Emergency alerts</h1>
        <p className="mb-0">{inAppOnly}</p>
      </header>
      {optionsError ? (
        <div className="alert alert-danger" role="alert">
          <p>{optionsError}</p>
          <button type="button" className="btn btn-outline-danger" onClick={() => {
            setOptionsError('');
            setAttempt((current) => current + 1);
          }}>Retry loading cities</button>
        </div>
      ) : !options ? <p role="status">Loading cities…</p> : options.locations.length ? (
        <AlertForm options={options} onChange={refresh} />
      ) : <p role="status">Alerts are unavailable until the approved cities are configured.</p>}
      <AlertHistory page={page} version={version} onChange={refresh} />
    </div>
  );
}
