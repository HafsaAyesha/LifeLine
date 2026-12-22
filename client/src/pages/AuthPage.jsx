import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { registerAccount, replaceTemporaryPassword, submitPasswordReset } from '../api/api.js';
import { useAuth } from '../context/AuthContext.jsx';

const emptyForm = { phone: '', email: '', password: '', newPassword: '' };

const copy = {
  login: { title: 'Sign in', intro: 'Use the mobile number linked to your LifeLine account.', action: 'Sign in' },
  register: { title: 'Create an account', intro: 'Get started with a Pakistani mobile number.', action: 'Create account' },
  choose: { title: 'Choose a new password', intro: 'Your temporary password works once. Set your own password to finish signing in.', action: 'Save and sign in' },
  reset: { title: 'Request password help', intro: 'An administrator must verify your identity offline before a reset can be arranged.', action: 'Request help' },
};

export default function AuthPage({ mode }) {
  const { user, loading, login, completeSignIn } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [form, setForm] = useState(emptyForm);
  const [choosingPassword, setChoosingPassword] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitted, setSubmitted] = useState(false);
  const { title, intro, action } = copy[choosingPassword ? 'choose' : mode];

  // Set by the page that asked for a sign-in, and kept while moving between these forms.
  const { from, fromState } = location.state ?? {};
  const returnState = from ? { from, fromState } : undefined;
  const signedInPath = from ?? '/account';
  const signedInState = fromState;
  if (!loading && user && mode !== 'reset') return <Navigate to={signedInPath} replace state={signedInState} />;

  function change(event) {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
    setFieldErrors((current) => ({ ...current, [name]: undefined }));
  }

  async function submit(event) {
    event.preventDefault();
    setError('');
    setFieldErrors({});

    const { phone, email, password, newPassword } = form;
    const chosen = choosingPassword ? 'newPassword' : 'password';
    if ((mode === 'register' || choosingPassword) && (!form[chosen].trim() || [...form[chosen]].length < 12)) {
      setFieldErrors({ [chosen]: 'Use at least 12 characters for your password.' });
      return;
    }
    if (mode !== 'reset' && new TextEncoder().encode(form[chosen]).length > 72) {
      setFieldErrors({ [chosen]: 'Use a password that is at most 72 UTF-8 bytes.' });
      return;
    }

    setPending(true);
    try {
      if (mode === 'register') {
        await registerAccount({ phone: phone.trim(), ...(email.trim() && { email: email.trim() }), password });
        navigate('/login', { replace: true, state: { ...returnState, registered: true } });
      } else if (choosingPassword) {
        const { user: account } = await replaceTemporaryPassword({ phone: phone.trim(), temporaryPassword: password, newPassword });
        completeSignIn(account);
        navigate(signedInPath, { replace: true, state: signedInState });
      } else if (mode === 'login') {
        await login({ phone: phone.trim(), password });
        navigate(signedInPath, { replace: true, state: signedInState });
      } else {
        await submitPasswordReset({ phone: phone.trim() });
        setSubmitted(true);
        setForm(emptyForm);
      }
    } catch (failure) {
      if (mode === 'login' && !choosingPassword && failure.errors?.some(({ field }) => field === 'body.newPassword')) {
        setChoosingPassword(true);
        return;
      }
      // The temporary password was used or expired, so start again from the sign-in form.
      if (choosingPassword && failure.status === 401) {
        setChoosingPassword(false);
        setForm({ ...emptyForm, phone });
      }
      setError(failure.message);
      const errors = {};
      for (const issue of failure.errors ?? []) {
        const name = issue.field?.split('.').at(-1);
        if (['phone', 'email', 'password', 'newPassword'].includes(name)) errors[name] = issue.message;
      }
      setFieldErrors(errors);
    } finally {
      setPending(false);
    }
  }

  function field(name, label, options = {}) {
    const hint = options.hint;
    return (
      <div className="mb-3">
        <label className="form-label fw-semibold" htmlFor={name}>{label}</label>
        <input
          id={name}
          name={name}
          className={`form-control ${fieldErrors[name] ? 'is-invalid' : ''}`}
          value={form[name]}
          onChange={change}
          aria-invalid={Boolean(fieldErrors[name])}
          aria-describedby={fieldErrors[name] ? `${name}-error` : hint ? `${name}-hint` : undefined}
          type={options.type}
          autoComplete={options.autoComplete}
          required={options.required}
        />
        {fieldErrors[name] && <div id={`${name}-error`} className="invalid-feedback" role="alert">{fieldErrors[name]}</div>}
        {hint && !fieldErrors[name] && <div id={`${name}-hint`} className="form-text">{hint}</div>}
      </div>
    );
  }

  return (
    <section className="auth-panel mx-auto">
      <h1 className="mb-2">{title}</h1>
      <p className="text-secondary mb-4">{intro}</p>
      {location.state?.registered && mode === 'login' &&
        <p className="alert alert-success" role="status">Account created. Sign in to continue.</p>}
      {location.state?.signedOut && mode === 'login' &&
        <p className="alert alert-success" role="status">You’re signed out.</p>}
      {submitted ? (
        <p className="alert alert-success" role="status">
          If the account is eligible, your request has been recorded for admin review.
        </p>
      ) : (
        <form onSubmit={submit} aria-busy={pending}>
          {error && <p className="alert alert-danger" role="alert">{error}</p>}
          <fieldset disabled={pending || (loading && mode !== 'reset')}>
            {!choosingPassword && field('phone', 'Mobile number', {
              type: 'tel', autoComplete: mode === 'login' ? 'username' : 'tel', required: true,
              hint: 'Use 03…, +923…, or 00923… format.',
            })}
            {mode === 'register' && field('email', 'Email (optional)', { type: 'email', autoComplete: 'email' })}
            {choosingPassword && field('newPassword', 'New password', {
              type: 'password', autoComplete: 'new-password', required: true, hint: 'At least 12 characters.',
            })}
            {mode !== 'reset' && !choosingPassword && field('password', 'Password', {
              type: 'password', autoComplete: mode === 'register' ? 'new-password' : 'current-password',
              required: true, hint: mode === 'register' ? 'At least 12 characters.' : undefined,
            })}
            <button className="btn btn-danger w-100 mt-2" type="submit">
              {pending ? 'Submitting…' : action}
            </button>
          </fieldset>
        </form>
      )}
      <div className="d-flex flex-wrap gap-3 mt-4">
        {mode === 'login' ? (
          <>
            <Link to="/register" state={returnState}>Create an account</Link>
            <Link to="/password-help">Forgot password?</Link>
          </>
        ) : <Link to="/login" state={returnState}>Back to sign in</Link>}
      </div>
    </section>
  );
}
