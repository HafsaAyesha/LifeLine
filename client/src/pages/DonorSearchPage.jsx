import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { getDonorSearchOptions, searchDonors } from '../api/api.js';
import ContactRequestAction from '../components/ContactRequestAction.jsx';
import DonorSearchResult from '../components/DonorSearchResult.jsx';
import EmergencyNotice from '../components/EmergencyNotice.jsx';
import { useAuth } from '../context/AuthContext.jsx';

const emptyFilters = { bloodGroup: '', city: '', area: '' };

function SearchUnavailable({ title }) {
  return (
    <div role="status">
      <p className="fw-semibold mb-2">{title}</p>
      <EmergencyNotice />
    </div>
  );
}

export default function DonorSearchPage() {
  const { user, loading: sessionLoading, error: sessionError } = useAuth();
  const [options, setOptions] = useState(null);
  const [optionsError, setOptionsError] = useState('');
  const [optionsAttempt, setOptionsAttempt] = useState(0);
  const [filters, setFilters] = useState(emptyFilters);
  const [submitted, setSubmitted] = useState(null);
  const [results, setResults] = useState({ phase: 'initial' });
  const request = useRef(null);
  const resultsHeading = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    getDonorSearchOptions(controller.signal).then((data) => {
      if (!controller.signal.aborted) setOptions(data);
    }).catch((error) => {
      if (!controller.signal.aborted) setOptionsError(error.message);
    });
    return () => controller.abort();
  }, [optionsAttempt]);

  useEffect(() => () => request.current?.abort(), []);

  const city = options?.locations.find((location) => location.city === filters.city);
  const areas = city?.areas ?? [];
  const loading = results.phase === 'loading';
  const pendingChanges = submitted && Object.keys(emptyFilters).some((key) => filters[key] !== submitted[key]);

  function changeCity(event) {
    const value = event.target.value;
    const nextCity = options.locations.find((location) => location.city === value);
    setFilters((current) => ({
      ...current,
      city: value,
      area: nextCity?.areas.includes(current.area) ? current.area : '',
    }));
  }

  async function runSearch(params) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setSubmitted(params);
    setResults({ phase: 'loading' });
    resultsHeading.current?.focus();

    try {
      const data = await searchDonors(params, controller.signal);
      if (!controller.signal.aborted) setResults({ phase: 'success', data });
    } catch (error) {
      if (!controller.signal.aborted) {
        setResults({ phase: 'error', message: error.message, errors: error.errors });
      }
    }
  }

  function reset() {
    request.current?.abort();
    setFilters(emptyFilters);
    setSubmitted(null);
    setResults({ phase: 'initial' });
  }

  function renderResults() {
    if (results.phase === 'initial') {
      return <p className="text-secondary mb-0">Choose filters to narrow your search, or search all listed donors.</p>;
    }
    if (loading) return <p className="mb-0" role="status">Searching for donors…</p>;
    if (results.phase === 'error') {
      return (
        <>
          <div className="alert alert-danger" role="alert">
            <p className={results.errors?.length ? 'mb-2' : 'mb-0'}>{results.message}</p>
            {results.errors?.length > 0 && (
              <ul className="mb-0">{results.errors.map(({ field, message }) => <li key={field}>{message}</li>)}</ul>
            )}
          </div>
          <button className="btn btn-outline-danger" type="button" onClick={() => runSearch(submitted)}>Retry search</button>
        </>
      );
    }

    const { status, donors, pagination } = results.data;
    if (status === 'policy_not_configured') {
      return <SearchUnavailable title="Search is unavailable until the cooldown policy is configured." />;
    }
    if (status === 'locations_not_configured') {
      return <SearchUnavailable title="Search is unavailable until the pilot locations are configured." />;
    }

    return (
      <>
        {pagination.totalResults === 0 ? <SearchUnavailable title="No donors match this search." /> : (
          <>
            <p className="text-secondary mb-3" role="status">
              {pagination.totalResults} {pagination.totalResults === 1 ? 'result' : 'results'} · Page {pagination.page} of {pagination.totalPages}
            </p>
            {donors.length === 0 ? <SearchUnavailable title="There are no results on this page." /> : (
              <>
                {!sessionLoading && !sessionError && !user && (
                  <p className="mb-3">
                    <Link to="/login" state={{ from: '/donor-search' }}>Sign in</Link> or <Link to="/register" state={{ from: '/donor-search' }}>create an account</Link> to request contact.
                  </p>
                )}
                <ul className="list-unstyled d-grid gap-2 mb-0">
                  {donors.map(({ bloodGroup, city: donorCity, area, contactRef }) => (
                    <li key={contactRef}>
                      <DonorSearchResult bloodGroup={bloodGroup} city={donorCity} area={area}>
                        {contactRef && user?.roles.includes('requester') && (
                          <ContactRequestAction key={user.id} contactRef={contactRef} bloodGroup={bloodGroup} />
                        )}
                      </DonorSearchResult>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}
        {(pagination.page > 1 || pagination.totalPages > 1) && (
          <nav aria-label="Donor search pages" className="d-flex flex-wrap gap-2 mt-4">
            <button className="btn btn-outline-secondary" type="button" disabled={pagination.page <= 1}
              onClick={() => runSearch({ ...submitted, page: Math.min(pagination.page - 1, Math.max(1, pagination.totalPages)) })}>
              Previous page
            </button>
            <button className="btn btn-outline-secondary" type="button" disabled={pagination.page >= pagination.totalPages}
              onClick={() => runSearch({ ...submitted, page: pagination.page + 1 })}>
              Next page
            </button>
          </nav>
        )}
      </>
    );
  }

  return (
    <div className="donor-search-page mx-auto">
      <header className="donor-search-header mb-4">
        <h1 className="mb-2">Find blood donors</h1>
        <p className="mb-0">Search public donor listings by blood group and area.</p>
      </header>

      <div className="row g-4 align-items-start">
        <section className="col-lg-4" aria-labelledby="donor-search-filters">
          <div className="donor-search-panel p-3 p-sm-4">
            <h2 className="h5 mb-3" id="donor-search-filters">Filters</h2>
            {optionsError ? (
              <>
                <p className="alert alert-danger" role="alert">{optionsError}</p>
                <button type="button" className="btn btn-outline-danger" onClick={() => {
                  setOptionsError('');
                  setOptionsAttempt((current) => current + 1);
                }}>Retry loading filters</button>
              </>
            ) : !options ? (
              <p className="mb-0" role="status">Loading search filters…</p>
            ) : (
              <form onSubmit={(event) => {
                event.preventDefault();
                runSearch({ ...filters, page: 1 });
              }}>
                <div className="row g-3">
                  <div className="col-sm-4 col-lg-12">
                    <label className="form-label fw-semibold" htmlFor="search-blood-group">Blood group</label>
                    <select className="form-select" id="search-blood-group" value={filters.bloodGroup}
                      onChange={(event) => setFilters({ ...filters, bloodGroup: event.target.value })}>
                      <option value="">All blood groups</option>
                      {options.bloodGroups.map((group) => <option key={group}>{group}</option>)}
                    </select>
                  </div>
                  <div className="col-sm-4 col-lg-12">
                    <label className="form-label fw-semibold" htmlFor="search-city">City</label>
                    <select className="form-select" id="search-city" value={filters.city}
                      onChange={changeCity} disabled={!options.locations.length}>
                      <option value="">{options.locations.length ? 'All pilot locations' : 'Pilot city unavailable'}</option>
                      {options.locations.map(({ city: name }) => <option key={name}>{name}</option>)}
                    </select>
                  </div>
                  <div className="col-sm-4 col-lg-12">
                    <label className="form-label fw-semibold" htmlFor="search-area">Area</label>
                    <select className="form-select" id="search-area" value={filters.area} disabled={!city}
                      onChange={(event) => setFilters({ ...filters, area: event.target.value })}>
                      <option value="">{city ? 'All areas' : 'Choose a city first'}</option>
                      {areas.map((area) => <option key={area}>{area}</option>)}
                    </select>
                  </div>
                  <div className="col-12 d-flex flex-wrap gap-2">
                    <button className="btn btn-danger flex-grow-1" type="submit" disabled={loading}>Search</button>
                    <button className="btn btn-outline-secondary" type="button" onClick={reset}>Reset</button>
                  </div>
                </div>
                {pendingChanges && <p className="form-text mb-0 mt-2">Search to apply your filter changes.</p>}
              </form>
            )}
          </div>
        </section>

        <section className="col-lg-8" aria-labelledby="donor-search-results">
          <div className="donor-search-panel p-3 p-sm-4">
            <div className="border-bottom pb-3 mb-3">
              <h2 className="h5 mb-2" id="donor-search-results" ref={resultsHeading} tabIndex={-1}>Search results</h2>
              <p className="text-secondary small mb-0">
                Newest profiles appear first. Search applies LifeLine’s visibility and cooldown rules.
                Qualified donation-centre staff assess final suitability.
              </p>
            </div>
            {renderResults()}
          </div>
        </section>
      </div>
    </div>
  );
}
