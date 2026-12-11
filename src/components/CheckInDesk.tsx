import { useId, useState, type FormEvent } from 'react';
import { describe, passwordProblem, usernameProblem } from '../errors';
import type { Exchange } from '../types';
import { ExchangeView, RequestPreview } from './HttpView';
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
  const [exchange, setExchange] = useState<Exchange | null>(null);
  const [checked, setChecked] = useState<{ username?: string; password?: string }>({});
  const userId = useId();
  const passId = useId();
  const plainHttp = /^http:\/\//i.test(apiBase) && !/^http:\/\/(localhost|127\.0\.0\.1)[:/]/i.test(apiBase);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    // RegisterRequest's rules, checked here first. Login only needs both fields filled in.
    const c =
      tab === 'register'
        ? { username: usernameProblem(username.trim()) ?? undefined, password: passwordProblem(password) ?? undefined }
        : { username: username.trim() ? undefined : 'Enter your username.', password: password ? undefined : 'Enter your password.' };
    setChecked(c);
    if (c.username || c.password) return;
    setBusy(true);
    setError(null);
    setExchange(null);
    let last: Exchange | null = null;
    const tap: Logger = (entry) => {
      last = entry.exchange;
      log(entry);
    };
    try {
      if (tab === 'register') await register(apiBase, username.trim(), password, tap);
      onSession(await login(apiBase, username.trim(), password, tap));
    } catch (err) {
      setError(explain(err, tab));
      setExchange(last);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="desk" onSubmit={submit} noValidate>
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
          aria-invalid={checked.username ? true : undefined}
          onChange={(e) => {
            setUsername(e.target.value);
            setChecked((c) => ({ ...c, username: undefined }));
          }}
        />
        {checked.username && <small className="field-error">{checked.username}</small>}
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
          aria-invalid={checked.password ? true : undefined}
          onChange={(e) => {
            setPassword(e.target.value);
            setChecked((c) => ({ ...c, password: undefined }));
          }}
        />
        {checked.password && <small className="field-error">{checked.password}</small>}
        {tab === 'register' && <small className="muted">8–72 characters</small>}
      </div>

      <RequestPreview base={apiBase} method="POST" path={`/auth/${tab}`} session={null}
        body={{ username: username.trim(), password }} open={false} />
      {error && <p className="desk-error" role="alert">{error}</p>}
      {exchange && <ExchangeView exchange={exchange} compact />}
      {tab === 'login' && (
        <p className="muted desk-how">
          The password is sent once. The answer is a signed token (JWT) that every later request carries in an{' '}
          <code>Authorization: Bearer …</code> header.
        </p>
      )}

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
  if (err.status === 401) return 'Invalid username or password (401). The API gives the same answer for an unknown user, so usernames can’t be guessed.';
  if (err.status === 409) return 'That username is already taken (409). Pick another, or log in.';
  if (err.status === 400 && err.apiMessage) return `The API rejected it (400): ${err.apiMessage}.`;
  if (err.status === 404 || err.status === 405) {
    return `This API has no /auth/${tab} (${err.status}). It needs the flightservices build with logins (feature/13-jwt-login or later).`;
  }
  return describe(err, { method: 'POST', path: `/auth/${tab}` });
}
