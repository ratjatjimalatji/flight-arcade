import { maskHeaders, maskSecrets, requestHeaders, type Method } from '../api';
import { requiredRole } from '../errors';
import { meaning } from '../httpMeaning';
import type { Exchange, Role, Session } from '../types';

/** JSON with light syntax colour. `null` body shows as "(empty body)". */
export function JsonBlock({ value, label }: { value: unknown; label?: string }) {
  if (value === null || value === undefined || value === '') {
    return <p className="json-empty">(empty body)</p>;
  }
  const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
  return (
    <pre className="json" aria-label={label} tabIndex={0}>
      {typeof value === 'string' ? text : colour(text)}
    </pre>
  );
}

function colour(json: string) {
  // Split into keys, strings, and literals; everything else stays plain.
  const parts = json.split(/("(?:\\.|[^"\\])*"(?:\s*:)?|\b(?:true|false|null)\b|-?\d+(?:\.\d+)?)/g);
  return parts.map((p, i) => {
    if (!p) return null;
    if (/^".*:$/s.test(p)) return <span key={i} className="j-key">{p}</span>;
    if (p.startsWith('"')) return <span key={i} className="j-str">{p}</span>;
    if (/^(true|false|null|-?\d)/.test(p)) return <span key={i} className="j-lit">{p}</span>;
    return p;
  });
}

function Headers({ headers }: { headers: Record<string, string> }) {
  return (
    <dl className="http-headers">
      {Object.entries(headers).map(([k, v]) => (
        <div key={k}>
          <dt>{k}:</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * BEFORE: exactly what will be sent if you press the button, built from the
 * form as you type. The token and any password are masked.
 */
export function RequestPreview({ base, method, path, session, body, open = true }: {
  base: string;
  method: Method;
  path: string;
  session: Session | null;
  body?: unknown;
  open?: boolean;
}) {
  const role = requiredRole(method, path);
  return (
    <details className="http http-before" open={open}>
      <summary>
        <span className="http-tag">BEFORE</span> Request to send ·{' '}
        <code>
          {method} {path}
        </code>
        <span className={`http-role${role ? '' : ' public'}`}>{role ? `${role}+` : 'public'}</span>
      </summary>
      <p className="http-line">
        <b>{method}</b> {base}
        {path}
      </p>
      <Headers headers={maskHeaders(requestHeaders(session, body !== undefined))} />
      {body !== undefined && <JsonBlock value={maskSecrets(body)} label="Request body" />}
    </details>
  );
}

/** Tomcat sends no reason phrase (statusText is ""), so fill in the standard one. */
const REASON: Record<number, string> = {
  200: 'OK', 201: 'Created', 204: 'No Content', 400: 'Bad Request', 401: 'Unauthorized',
  403: 'Forbidden', 404: 'Not Found', 409: 'Conflict', 500: 'Internal Server Error',
};
const reason = (r: { status: number; statusText: string }) => r.statusText || REASON[r.status] || '';

/** AFTER: what was actually sent and what came back. */
export function ExchangeView({ exchange, role, compact = false }: { exchange: Exchange; role?: Role; compact?: boolean }) {
  const { request: q, response: r } = exchange;
  const m = meaning(exchange, role);
  const body = (
    <div className="http-pair">
      <section aria-label="Request that was sent">
        <h3 className="http-h">REQUEST</h3>
        <p className="http-line">
          <b>{q.method}</b> {q.url}
        </p>
        <Headers headers={q.headers} />
        {q.body !== null && <JsonBlock value={q.body} label="Request body" />}
      </section>
      <section aria-label="Response that came back">
        <h3 className="http-h">RESPONSE</h3>
        {r ? (
          <>
            <p className="http-line">
              <b className={r.status < 400 ? 'ok' : 'bad'}>{r.status}</b> {reason(r)}
            </p>
            <JsonBlock value={r.body} label="Response body" />
          </>
        ) : (
          <p className="bad">No response.</p>
        )}
      </section>
    </div>
  );
  // Compact: next to a form that already shows the explanation, so just the status and the JSON.
  if (compact) {
    return (
      <details className={`http http-after is-${m.tone}`}>
        <summary>
          <span className="http-tag">AFTER</span>
          <b className={`http-status is-${m.tone}`}>{r ? `${r.status} ${reason(r)}` : 'No response'}</b>
          <span className="muted">· show the request and the response JSON</span>
        </summary>
        {body}
      </details>
    );
  }
  return (
    <div className={`http http-after is-${m.tone}`}>
      <p className={`http-meaning is-${m.tone}`} role="status">
        <span className="http-tag">AFTER</span> {m.text}
      </p>
      {body}
    </div>
  );
}
