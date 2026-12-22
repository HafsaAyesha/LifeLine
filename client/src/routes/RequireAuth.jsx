import { Navigate, Outlet, useLocation } from 'react-router';
import { useAuth } from '../context/AuthContext.jsx';

export default function RequireAuth() {
  const { pathname, search } = useLocation();
  const { user, loading, error, retry, signedOut } = useAuth();

  if (loading) return <p role="status">Checking your session…</p>;
  if (error) {
    return (
      <div className="auth-panel mx-auto">
        <h1 className="h3">Could not check your session</h1>
        <p role="alert">{error}</p>
        <button type="button" className="btn btn-outline-danger" onClick={retry}>Try again</button>
      </div>
    );
  }
  return user ? <Outlet /> : <Navigate to="/login" replace state={signedOut ? { signedOut } : { from: pathname + search }} />;
}
