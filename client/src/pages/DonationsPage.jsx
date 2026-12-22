import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { deleteDonation, getDonationHistory, logDonation, updateDonation } from '../api/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { formatCalendarDate } from '../utils/calendarDate.js';

const emptyForm = { donationDate: '', place: '' };

function saveFailure(error) {
  const issue = error.errors?.find(({ field }) => field === 'body.donationDate' || field === 'body.place');
  return { message: issue?.message ?? error.message, field: issue?.field };
}

function DonationItem({ donation, onChanged }) {
  const { id, donationDate, place, confirmationStatus } = donation;
  const [mode, setMode] = useState('view');
  const [form, setForm] = useState({ donationDate, place });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const changes = Object.fromEntries(Object.entries({ ...form, place: form.place.trim() })
    .filter(([name, value]) => value !== donation[name]));

  function open(next) {
    setForm({ donationDate, place });
    setError('');
    setMode(next);
  }

  async function submit(event) {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      if (mode === 'delete') await deleteDonation(id);
      else await updateDonation(id, changes);
      onChanged(mode === 'delete' ? 'Donation deleted.' : 'Donation updated.');
    } catch (failure) {
      setError(saveFailure(failure).message);
      setSaving(false);
    }
  }

  const change = ({ target }) => setForm((current) => ({ ...current, [target.name]: target.value }));

  return (
    <li className="list-group-item px-0 py-3">
      <div className="d-flex flex-wrap justify-content-between align-items-start gap-2">
        <div className="text-break">
          <div className="fw-semibold">{place}</div>
          <time className="text-secondary" dateTime={donationDate}>{formatCalendarDate(donationDate)}</time>
        </div>
        <span className="badge rounded-pill text-bg-light">
          {confirmationStatus === 'confirmed' ? 'Confirmed' : 'Self-reported'}
        </span>
      </div>
      {confirmationStatus !== 'confirmed' && (mode === 'view' ? (
        <div className="d-flex gap-2 mt-2">
          <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => open('edit')}
            aria-label={`Edit donation at ${place}`}>Edit</button>
          <button type="button" className="btn btn-sm btn-outline-danger" onClick={() => open('delete')}
            aria-label={`Delete donation at ${place}`}>Delete</button>
        </div>
      ) : (
        <form onSubmit={submit} className="mt-3" aria-label={mode === 'delete' ? 'Delete donation' : 'Edit donation'}>
          <fieldset disabled={saving}>
            {mode === 'delete' ? <p>Delete this donation? Your cooldown is recalculated from your remaining donations.</p> : (
              <div className="row g-3 mb-3">
                <div className="col-sm-5">
                  <label htmlFor={`date-${id}`} className="form-label">Corrected date</label>
                  <input id={`date-${id}`} className="form-control" type="date" name="donationDate" required
                    value={form.donationDate} onChange={change} />
                </div>
                <div className="col-sm-7">
                  <label htmlFor={`place-${id}`} className="form-label">Corrected place</label>
                  <input id={`place-${id}`} className="form-control" name="place" required maxLength={120}
                    value={form.place} onChange={change} />
                </div>
              </div>
            )}
            {error && <p className="alert alert-danger" role="alert">{error}</p>}
            <div className="d-flex flex-wrap gap-2">
              <button type="submit" className="btn btn-sm btn-danger"
                disabled={mode === 'edit' && (!form.place.trim() || !Object.keys(changes).length)}>
                {saving ? 'Saving…' : mode === 'delete' ? 'Confirm deletion' : 'Save correction'}
              </button>
              <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => setMode('view')}>Cancel</button>
            </div>
          </fieldset>
        </form>
      ))}
    </li>
  );
}

function DonationHistory() {
  const [form, setForm] = useState(emptyForm);
  const [selection, setSelection] = useState({ page: 1 });
  const [history, setHistory] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [saveError, setSaveError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    getDonationHistory(selection.page, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setHistory(data);
      })
      .catch((error) => {
        if (!controller.signal.aborted) setLoadError(error);
      });
    return () => controller.abort();
  }, [selection]);

  function showPage(page) {
    setHistory(null);
    setLoadError(null);
    setSelection({ page });
  }

  function change(event) {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
    setNotice('');
    setSaveError(null);
  }

  async function save(event) {
    event.preventDefault();
    setNotice('');
    setSaveError(null);
    if (!form.place.trim()) {
      setSaveError({ message: 'Enter the place where you donated.' });
      return;
    }

    setSaving(true);
    try {
      await logDonation({ donationDate: form.donationDate, place: form.place.trim() });
      setForm(emptyForm);
      setNotice('Donation saved as self-reported.');
      showPage(1);
    } catch (error) {
      setSaveError(saveFailure(error));
    } finally {
      setSaving(false);
    }
  }

  if (loadError?.status === 404) {
    return <p className="account-section"><Link to="/donor-profile">Create your donor profile</Link> to log and view donations.</p>;
  }
  if (loadError) {
    return (
      <div className="account-section">
        <p className="alert alert-danger" role="alert">{loadError.message}</p>
        <button type="button" className="btn btn-outline-danger" onClick={() => showPage(selection.page)}>Try again</button>
      </div>
    );
  }

  return (
    <>
      {notice && <p className="alert alert-success" role="status">{notice}</p>}
      <section className="account-section mb-3" aria-labelledby="log-donation-heading">
        <h2 className="h5 mb-3" id="log-donation-heading">Log a donation</h2>
        <p className="text-secondary">Use the date and place where you donated. Records are saved as self-reported, and you can correct them later.</p>
        {saveError && <p id="donation-error" className="alert alert-danger" role="alert">{saveError.message}</p>}
        <form onSubmit={save} aria-busy={saving}>
          <fieldset disabled={saving || !history}>
            <div className="row g-3 mb-3">
              <div className="col-sm-5">
                <label htmlFor="donationDate" className="form-label fw-semibold">Donation date</label>
                <input className="form-control" type="date" id="donationDate" name="donationDate"
                  value={form.donationDate} onChange={change} required
                  aria-invalid={saveError?.field === 'body.donationDate'}
                  aria-describedby={saveError?.field === 'body.donationDate' ? 'donation-error' : undefined} />
              </div>
              <div className="col-sm-7">
                <label htmlFor="place" className="form-label fw-semibold">Place</label>
                <input className="form-control" id="place" name="place"
                  value={form.place} onChange={change} maxLength={120} required
                  aria-invalid={saveError?.field === 'body.place'}
                  aria-describedby={saveError?.field === 'body.place' ? 'donation-error' : undefined} />
              </div>
            </div>
            <button type="submit" className="btn btn-danger">{saving ? 'Saving…' : 'Save donation'}</button>
          </fieldset>
        </form>
      </section>

      <section className="account-section" aria-labelledby="donation-history-heading">
        <h2 className="h5 mb-3" id="donation-history-heading">Donation history</h2>
        {!history ? <p role="status" className="mb-0">Loading donation history…</p> :
          history.donations.length === 0 ? (
            <p className="text-secondary mb-0">{selection.page === 1 ? 'No donations logged yet.' : 'No donations on this page.'}</p>
          ) : (
            <ul className="list-group list-group-flush">
              {history.donations.map((donation) => (
                <DonationItem key={donation.id} donation={donation} onChanged={(message) => {
                  setNotice(message);
                  setSaveError(null);
                  // Deleting the last record on a page leaves nothing to show there.
                  showPage(history.donations.length === 1 ? Math.max(1, selection.page - 1) : selection.page);
                }} />
              ))}
            </ul>
          )}
        {history && (selection.page > 1 || history.hasMore) && (
          <nav className="d-flex gap-2 mt-3" aria-label="Donation history pages">
            <button type="button" className="btn btn-outline-secondary" disabled={saving || selection.page === 1}
              onClick={() => showPage(selection.page - 1)}>Previous</button>
            <button type="button" className="btn btn-outline-secondary" disabled={saving || !history.hasMore}
              onClick={() => showPage(selection.page + 1)}>Next</button>
          </nav>
        )}
      </section>
    </>
  );
}

export default function DonationsPage() {
  const { user } = useAuth();
  return (
    <div className="account-panel mx-auto">
      <div className="mb-4">
        <Link to="/donor-profile">Donor profile</Link>
        <h1 className="mt-2 mb-0">Your donations</h1>
      </div>
      {user.roles.includes('donor') ? (
        <DonationHistory />
      ) : <p className="account-section">Your account needs the donor role to log or view donations.</p>}
    </div>
  );
}
