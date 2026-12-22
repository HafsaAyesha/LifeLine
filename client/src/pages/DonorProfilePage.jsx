import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { getDonorOptions, getDonorProfile, saveDonorProfile } from '../api/api.js';
import CooldownSummary from '../components/CooldownSummary.jsx';
import { useAuth } from '../context/AuthContext.jsx';

const emptyProfile = { bloodGroup: '', city: '', area: '', visibility: 'private' };

function profileFields(profile) {
  if (!profile) return emptyProfile;
  const { bloodGroup, city, area, visibility } = profile;
  return { bloodGroup, city, area, visibility };
}

function ProfileForm() {
  const [options, setOptions] = useState(null);
  const [profile, setProfile] = useState(null);
  const [form, setForm] = useState(emptyProfile);
  const [loadError, setLoadError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState('');
  const [saveError, setSaveError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([getDonorProfile(controller.signal), getDonorOptions(controller.signal)])
      .then(([details, choices]) => {
        if (controller.signal.aborted) return;
        setProfile(details.profile);
        setForm(profileFields(details.profile));
        setOptions(choices);
      })
      .catch((error) => {
        if (!controller.signal.aborted) setLoadError(error.message);
      });
    return () => controller.abort();
  }, [attempt]);

  if (loadError) {
    return (
      <>
        <p className="alert alert-danger" role="alert">{loadError}</p>
        <button className="btn btn-outline-danger" type="button" onClick={() => {
          setLoadError('');
          setAttempt((current) => current + 1);
        }}>Try again</button>
      </>
    );
  }
  if (!options) return <p role="status">Loading your donor profile…</p>;

  const { bloodGroups, locations } = options;
  const city = locations.find((location) => location.city === form.city);
  const areas = city?.areas ?? [];
  const fields = profileFields(profile);
  const changes = Object.fromEntries(Object.entries(form).filter(([name, value]) => fields[name] !== value));
  const hasLocations = locations.length > 0;
  const requiresLocation = !profile || 'city' in changes || 'area' in changes;

  function change(event) {
    const { name, value } = event.target;
    setNotice('');
    setSaveError('');
    setForm((current) => ({ ...current, [name]: value, ...(name === 'city' && { area: '' }) }));
  }

  async function save(event) {
    event.preventDefault();
    setPending(true);
    setNotice('');
    setSaveError('');
    try {
      const result = await saveDonorProfile(profile ? changes : form, Boolean(profile));
      setProfile(result.profile);
      setForm(profileFields(result.profile));
      setNotice('Donor profile saved.');
    } catch (error) {
      setSaveError(error.message);
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      {!profile && <p className="text-secondary">Choose your blood group and location to create your profile.</p>}
      {profile && !profile.complete && (
        <p className="alert alert-warning" role="status">Update the location to complete your profile.</p>
      )}
      {!hasLocations && (
        <p className="alert alert-warning" role="status">Profile locations are unavailable until the cities and areas are approved.</p>
      )}
      {saveError && <p className="alert alert-danger" role="alert">{saveError}</p>}
      {notice && <p className="alert alert-success" role="status">{notice}</p>}
      <form onSubmit={save} aria-busy={pending}>
        <fieldset disabled={pending || (!hasLocations && !profile)}>
          <div className="row g-3 mb-4">
            <div className="col-sm-4">
              <label htmlFor="bloodGroup" className="form-label fw-semibold">Blood group</label>
              <select className="form-select" id="bloodGroup" name="bloodGroup" value={form.bloodGroup} onChange={change} required>
                <option value="">Choose a group</option>
                {bloodGroups.map((group) => <option key={group}>{group}</option>)}
              </select>
            </div>
            <div className="col-sm-4">
              <label htmlFor="city" className="form-label fw-semibold">City</label>
              <select className="form-select" id="city" name="city" value={city?.city ?? ''} onChange={change} required={requiresLocation} disabled={!hasLocations}>
                <option value="">Choose a city</option>
                {locations.map((location) => <option key={location.city}>{location.city}</option>)}
              </select>
            </div>
            <div className="col-sm-4">
              <label htmlFor="area" className="form-label fw-semibold">Area</label>
              <select className="form-select" id="area" name="area" value={areas.includes(form.area) ? form.area : ''} onChange={change} required={requiresLocation} disabled={!city}>
                <option value="">Choose an area</option>
                {areas.map((area) => <option key={area}>{area}</option>)}
              </select>
            </div>
          </div>
          <label htmlFor="visibility" className="form-label fw-semibold">Search visibility</label>
          <select className="form-select mb-2" id="visibility" name="visibility" value={form.visibility} onChange={change} aria-describedby="visibility-help">
            {options.visibilities.map((visibility) => (
              <option key={visibility} value={visibility}>{visibility === 'private' ? 'Private' : 'Allow listing'}</option>
            ))}
          </select>
          <p className="form-text mb-3" id="visibility-help">
            A private profile stays out of donor search. If a listing is available, it can show your blood group, city, and area.
          </p>
          {profile?.publicFields && (
            <p className="text-secondary">
              Listing preview · {profile.publicFields.bloodGroup}, {profile.publicFields.city}, {profile.publicFields.area}
            </p>
          )}
          <button className="btn btn-danger" type="submit" disabled={profile && !Object.keys(changes).length}>
            {pending ? 'Saving…' : profile ? 'Save changes' : 'Create profile'}
          </button>
        </fieldset>
      </form>
    </>
  );
}

export default function DonorProfilePage() {
  const { user } = useAuth();
  const donor = user.roles.includes('donor');

  return (
    <div className="account-panel mx-auto">
      <div className="mb-4">
        <Link to="/account">Your account</Link>
        <h1 className="mt-2 mb-0">Donor profile</h1>
        {donor && <Link className="d-inline-block mt-2" to="/donations">View donation history</Link>}
      </div>
      <section className="account-section mb-3" aria-label="Profile details">
        {donor ? <ProfileForm /> : <p className="mb-0">Your account needs the donor role to manage a donor profile.</p>}
      </section>
      {donor && <CooldownSummary />}
      {donor && (
        <section className="account-section" aria-labelledby="self-check-heading">
          <h2 className="h5" id="self-check-heading">Preliminary eligibility self-check</h2>
          <p className="text-secondary">
            This self-check is preliminary only. It is not medical advice or medical clearance. Final eligibility and suitability to donate must be assessed by qualified staff at a donation centre.
          </p>
          <p className="alert alert-warning mb-0" role="status">
            The medically reviewed policy is unavailable. The self-check cannot currently collect answers or provide a result.
          </p>
        </section>
      )}
    </div>
  );
}
