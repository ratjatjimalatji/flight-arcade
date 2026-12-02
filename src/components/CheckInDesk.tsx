import { useId, useState, type FormEvent } from 'react';
import { ApiError, login, register, type Logger } from '../api';
import type { Session } from '../types';

type Tab = 'login' | 'register';

/**
 * Login and registration. Logging in swaps the password for a token (the
 * "boarding pass"); after that only the token is sent. A new account is always
 * a CUSTOMER, and is logged in straight after it is created.
 */
export function CheckInDesk({ apiBase, log, notice, onSession }: {
  apiBase: string;
  log: Logger;
  /** Why the desk opened on its own, e.g. an expired token. */
  notice: string | null;
  onSession: (s: Session) => void;
}) {
  const [tab, setTab] = useState<Tab>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const userId = useId();
  const passId = useId();
  const plainHttp = /^http:\/\//i.test(apiBase) && !/^http:\/\/(localhost|127\.0\.0\.1)[:/]/i.test(apiBase);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (tab === 'register') await register(apiBase, username.trim(), password, log);
      onSession(await login(apiBase, username.trim(), password, log));
    } catch (err) {
      setError(explain(err, tab));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="desk" onSubmit={submit} noValidate={false}>
      <p className="eyebrow">CHECK-IN DESK · POST /auth/{tab}</p>
      <h2 id="desk-title">{tab === 'login' ? 'LOG IN' : 'NEW ACCOUNT'}</h2>
      {notice && <p className="desk-notice" role="status">{notice}</p>}

      <div className="tabs" role="group" aria-label="Log in or create an account">
        <button type="button" aria-pressed={tab === 'login'} onClick={() => { setTab('login'); setError(null); }}>
          LOG IN
        </button>
        <button type="button" aria-pressed={tab === 'register'} onClick={() => { setTab('register'); setError(null); }}>
          NEW ACCOUNT
        </button>
      </div>

      <div className="field">
        <label htmlFor={userId}>Username</label>
        <input
          id={userId}
          autoComplete="username"
          required
          minLength={tab === 'register' ? 3 : undefined}
          maxLength={50}
          pattern={tab === 'register' ? '[A-Za-z0-9._\\-]+' : undefined}
          value={username}
          onChange={(e) => setUsername(e.target.value)}
        />
        {tab === 'register' && <small className="muted">3–50 letters, digits, . _ or -</small>}
      </div>
      <div className="field">
        <label htmlFor={passId}>Password</label>
        <input
          id={passId}
          type="password"
          autoComplete={tab === 'login' ? 'current-password' : 'new-password'}
          required
          minLength={tab === 'register' ? 8 : undefined}
          maxLength={72}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {tab === 'register' && <small className="muted">8–72 characters</small>}
      </div>

      {error && <p className="desk-error" role="alert">{error}</p>}

      <div className="row">
        <button className="btn primary" type="submit" disabled={busy}>
          {busy ? 'PRINTING…' : tab === 'login' ? 'PRINT BOARDING PASS' : 'CREATE ACCOUNT'}
        </button>
        <span className="muted">Guests can still browse flights.</span>
      </div>

      {plainHttp && (
        <p className="desk-warn">
          This API uses plain <code>http://</code>: your password and token are not encrypted on the way. Use a test
          password until it's behind HTTPS.
        </p>
      )}
    </form>
  );
}

function explain(err: unknown, tab: Tab): string {
  if (!(err instanceof ApiError)) return err instanceof Error ? err.message : String(err);
  if (err.status === 401) return 'Invalid username or password.';
  if (err.status === 409) return 'That username is already taken. Pick another, or log in.';
  if (err.status === 400 && err.apiMessage) return err.apiMessage;
  if (err.status === 404 || err.status === 405) {
    return `This API has no /auth/${tab}. It needs the flightservices version with logins (develop branch).`;
  }
  return err.message;
}
