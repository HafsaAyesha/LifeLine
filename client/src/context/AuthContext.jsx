import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { getCurrentAccount, sessionEvents, signIn, signOut } from '../api/api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [session, setSession] = useState({ user: null, signedOut: false });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const startupRequest = useRef(null);

  useEffect(() => {
    const invalidate = () => setSession({ user: null, signedOut: false });
    sessionEvents.addEventListener('invalid', invalidate);
    return () => sessionEvents.removeEventListener('invalid', invalidate);
  }, []);

  useEffect(() => {
    let active = true;
    startupRequest.current ??= getCurrentAccount();
    startupRequest.current.then(({ user: account }) => {
      if (active) setSession({ user: account, signedOut: false });
    }).catch((failure) => {
      if (active && failure.status !== 401) setError(failure.message);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [attempt]);

  function retry() {
    startupRequest.current = null;
    setError('');
    setLoading(true);
    setAttempt((current) => current + 1);
  }

  function completeSignIn(account) {
    setSession({ user: account, signedOut: false });
    setError('');
  }

  async function login(credentials) {
    const { user: account } = await signIn(credentials);
    completeSignIn(account);
  }

  async function logout() {
    await signOut();
    setSession({ user: null, signedOut: true });
  }

  return (
    <AuthContext.Provider value={{ ...session, loading, error, retry, login, completeSignIn, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
