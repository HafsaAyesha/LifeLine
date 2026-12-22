import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { createBloodRequest, getDonorSearchOptions } from '../api/api.js';
import { useAuth } from '../context/AuthContext.jsx';

const emptyForm = { bloodGroup: '', city: '', area: '', units: '', hospitalLocation: '', deadline: '' };
const maxLocationLength = 120;
const maxUnits = 20;
const maxDeadlineDays = 60;

function NewRequestForm() {
  const navigate = useNavigate();
  const [form, setForm] = useState(emptyForm);
  const [options, setOptions] = useState(null);
  const [optionsError, setOptionsError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [errors, setErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [pending, setPending] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    getDonorSearchOptions(controller.signal).then((data) => {
      if (!controller.signal.aborted) setOptions(data);
    }).catch((error) => {
      if (!controller.signal.aborted) setOptionsError(error.message);
    });
    return () => controller.abort();
  }, [attempt]);

  if (optionsError) {
    return (
      <>
        <p className="alert alert-danger" role="alert">{optionsError}</p>
        <button type="button" className="btn btn-outline-danger" onClick={() => {
          setOptionsError('');
          setAttempt(attempt + 1);
        }}>Retry loading form</button>
      </>
    );
  }
  if (!options) return <p role="status" className="mb-0">Loading request form…</p>;
  if (!options.locations.length) {
    return <p role="status" className="mb-0">Posting will open when the pilot city and areas are configured.</p>;
  }

  const selectedCity = options.locations.find(({ city }) => city === form.city);

  function change(event) {
    const { name, value } = event.target;
    const nextCity = name === 'city' ? options.locations.find(({ city }) => city === value) : null;
    setForm((current) => ({
      ...current,
      [name]: value,
      ...(name === 'city' && !nextCity?.areas.includes(current.area) ? { area: '' } : {}),
    }));
    setErrors((current) => ({ ...current, [name]: undefined, ...(name === 'city' && { area: undefined }) }));
    setSubmitError('');
  }

  async function submit(event) {
    event.preventDefault();
    setSubmitError('');

    const units = Number(form.units);
    const hospitalLocation = form.hospitalLocation.trim();
    const deadline = new Date(`${form.deadline}+05:00`);
    const validation = {};
    if (!options.bloodGroups.includes(form.bloodGroup)) validation.bloodGroup = 'Choose a blood group.';
    if (!selectedCity) validation.city = 'Choose the pilot city.';
    if (!selectedCity?.areas.includes(form.area)) validation.area = 'Choose an area in the selected city.';
    if (!Number.isSafeInteger(units) || units < 1) validation.units = 'Enter a positive whole number.';
    if (!hospitalLocation || hospitalLocation.length > maxLocationLength) {
      validation.hospitalLocation = `Enter a hospital or location name up to ${maxLocationLength} characters.`;
    }
    if (units > maxUnits) validation.units = `Ask for ${maxUnits} units or fewer.`;
    if (deadline.getTime() > Date.now() + maxDeadlineDays * 86_400_000) {
      validation.deadline = `Choose a deadline within ${maxDeadlineDays} days.`;
    }
    if (!Number.isFinite(deadline.getTime()) || deadline.getTime() <= Date.now()) {
      validation.deadline = 'Choose a future deadline in Pakistan time.';
    }
    setErrors(validation);
    if (Object.keys(validation).length) return;

    setPending(true);
    try {
      const { request } = await createBloodRequest({
        bloodGroup: form.bloodGroup, city: form.city, area: form.area,
        hospitalLocation, units, deadline: deadline.toISOString(),
      });
      navigate(`/requests/me/${request.id}`, { replace: true, state: { posted: true } });
    } catch (error) {
      setSubmitError(error.message);
      setErrors(Object.fromEntries((error.errors ?? [])
        .map(({ field, message }) => [field?.split('.').at(-1), message])
        .filter(([name]) => Object.hasOwn(emptyForm, name))));
      setPending(false);
    }
  }

  function bind(name, hint) {
    return {
      name,
      id: `request-${name}`,
      value: form[name],
      onChange: change,
      required: true,
      'aria-invalid': Boolean(errors[name]),
      'aria-describedby': [errors[name] && `request-${name}-error`, hint].filter(Boolean).join(' ') || undefined,
    };
  }

  function fieldError(name) {
    return errors[name] && <p className="text-danger small mb-0 mt-1" id={`request-${name}-error`} role="alert">{errors[name]}</p>;
  }

  return (
    <form onSubmit={submit} noValidate aria-busy={pending}>
      {submitError && <p className="alert alert-danger" role="alert">{submitError}</p>}
      <fieldset disabled={pending}>
        <div className="row g-3">
          <div className="col-sm-6">
            <label className="form-label fw-semibold" htmlFor="request-bloodGroup">Blood group</label>
            <select className="form-select" {...bind('bloodGroup')}>
              <option value="">Choose a blood group</option>
              {options.bloodGroups.map((group) => <option key={group}>{group}</option>)}
            </select>
            {fieldError('bloodGroup')}
          </div>
          <div className="col-sm-6">
            <label className="form-label fw-semibold" htmlFor="request-units">Units needed</label>
            <input className="form-control" type="number" min="1" max={maxUnits} step="1" inputMode="numeric" {...bind('units')} />
            {fieldError('units')}
          </div>
          <div className="col-12">
            <label className="form-label fw-semibold" htmlFor="request-hospitalLocation">Hospital or donation location</label>
            <input className="form-control" maxLength={maxLocationLength} {...bind('hospitalLocation', 'request-location-help')} />
            <p className="form-text mb-0" id="request-location-help">Enter the public location name without phone numbers or emails.</p>
            {fieldError('hospitalLocation')}
          </div>
          <div className="col-sm-6">
            <label className="form-label fw-semibold" htmlFor="request-city">City</label>
            <select className="form-select" {...bind('city')}>
              <option value="">Choose a city</option>
              {options.locations.map(({ city }) => <option key={city}>{city}</option>)}
            </select>
            {fieldError('city')}
          </div>
          <div className="col-sm-6">
            <label className="form-label fw-semibold" htmlFor="request-area">Area</label>
            <select className="form-select" {...bind('area')} disabled={!selectedCity}>
              <option value="">{selectedCity ? 'Choose an area' : 'Choose a city first'}</option>
              {selectedCity?.areas.map((area) => <option key={area}>{area}</option>)}
            </select>
            {fieldError('area')}
          </div>
          <div className="col-12">
            <label className="form-label fw-semibold" htmlFor="request-deadline">Deadline (Pakistan time)</label>
            <input className="form-control" type="datetime-local" {...bind('deadline', 'request-deadline-help')} />
            <p className="form-text mb-0" id="request-deadline-help">Enter the local date and time in Pakistan, UTC+05:00, up to {maxDeadlineDays} days ahead.</p>
            {fieldError('deadline')}
          </div>
        </div>
        <div className="d-flex flex-wrap align-items-center gap-3 mt-4">
          <button type="submit" className="btn btn-danger">{pending ? 'Posting…' : 'Post request'}</button>
          <Link to="/requests">Cancel</Link>
        </div>
      </fieldset>
    </form>
  );
}

export default function NewBloodRequestPage() {
  const { user } = useAuth();
  return (
    <div className="account-panel mx-auto">
      <Link to="/requests">Blood request noticeboard</Link>
      <h1 className="mt-2 mb-3">Post a blood request</h1>
      <section className="account-section" aria-label="New blood request">
        {user.roles.includes('requester') ? (
          <>
            <p className="text-secondary">Your notice will appear publicly as an unverified request.</p>
            <NewRequestForm />
          </>
        ) : <p className="mb-0">Your account needs the requester role to post a blood request.</p>}
      </section>
    </div>
  );
}
