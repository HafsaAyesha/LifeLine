import { useState } from 'react';
import { Link } from 'react-router';
import { reportBloodRequest } from '../api/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { bloodReportReasons } from '../utils/bloodReportLabels.js';

export default function BloodRequestReportForm({ requestId, initiallyOpen }) {
  const { user, loading } = useAuth();
  const [open, setOpen] = useState(initiallyOpen);
  const [reason, setReason] = useState('');
  const [explanation, setExplanation] = useState('');
  const [pending, setPending] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');

  async function submit(event) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError('');
    try {
      await reportBloodRequest(requestId, { reason, ...(explanation.trim() ? { explanation } : {}) });
      setSubmitted(true);
    } catch (failure) {
      setError(failure.errors?.[0]?.message || failure.message);
    } finally {
      setPending(false);
    }
  }

  if (loading) return null;
  return (
    <section className="account-section my-3" aria-labelledby="report-request-heading">
      <h2 className="h5" id="report-request-heading">Report blood request</h2>
      {submitted ? <p className="mb-0" role="status">Report submitted.</p> : !user ? (
        <Link to="/login" state={{ from: `/requests/${requestId}`, fromState: { report: true } }}>Sign in to report this request</Link>
      ) : !open ? (
        <button type="button" className="btn btn-outline-secondary" onClick={() => setOpen(true)}>Report request</button>
      ) : (
        <form onSubmit={submit}>
          <fieldset disabled={pending}>
            <label className="form-label" htmlFor="report-reason">Reason</label>
            <select className="form-select mb-3" id="report-reason" required value={reason}
              onChange={(event) => setReason(event.target.value)}>
              <option value="">Choose a reason</option>
              {Object.entries(bloodReportReasons).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
            <label className="form-label" htmlFor="report-explanation">Explanation (optional)</label>
            <textarea id="report-explanation" className="form-control" maxLength={240} value={explanation}
              onChange={(event) => setExplanation(event.target.value)} aria-describedby="report-explanation-help" />
            <p className="form-text" id="report-explanation-help">Leave out contact details and private information.</p>
            {error && <p className="alert alert-danger" role="alert">{error}</p>}
            <div className="d-flex flex-wrap gap-2">
              <button type="submit" className="btn btn-danger">{pending ? 'Submitting…' : 'Submit report'}</button>
              <button type="button" className="btn btn-outline-secondary" onClick={() => setOpen(false)}>Cancel</button>
            </div>
          </fieldset>
        </form>
      )}
    </section>
  );
}
