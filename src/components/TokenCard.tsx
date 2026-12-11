import { CLAIMS, decodeJwt } from '../jwt';
import type { Session } from '../types';
import { JsonBlock } from './HttpView';

/**
 * The boarding pass, opened up: the token the API issued at POST /auth/login,
 * split into its three parts and decoded. Anyone holding a JWT can read it;
 * only the server's secret can make a signature that matches.
 */
export function TokenCard({ session }: { session: Session }) {
  const jwt = decodeJwt(session.token);
  const p = jwt?.payload ?? {};
  const time = (v: unknown) => (typeof v === 'number' ? new Date(v * 1000).toLocaleString() : '—');

  return (
    <article className="token-card">
      <p className="eyebrow">YOUR TOKEN · from POST /auth/login</p>
      <h2 id="token-title">BOARDING PASS = JWT</h2>
      {!jwt ? (
        <p className="desk-error">This token isn't a JWT (three dot-separated parts). Is this an older API or mock?</p>
      ) : (
        <>
          <p className="muted">Three base64url parts joined with dots. Shortened here, never shown in full:</p>
          <p className="jwt-parts" aria-label="Token parts">
            <span className="jwt-h" title="Header">{jwt.parts[0].slice(0, 16)}…</span>.
            <span className="jwt-p" title="Payload">{jwt.parts[1].slice(0, 24)}…</span>.
            <span className="jwt-s" title="Signature">{jwt.parts[2].slice(0, 8)}…</span>
          </p>
          <div className="jwt-grid">
            <section>
              <h3 className="http-h jwt-h">HEADER</h3>
              <JsonBlock value={jwt.header} label="Decoded header" />
            </section>
            <section>
              <h3 className="http-h jwt-p">PAYLOAD (claims)</h3>
              <JsonBlock value={jwt.payload} label="Decoded payload" />
            </section>
          </div>
          <dl className="kv jwt-claims">
            {['sub', 'roles', 'iss', 'iat', 'exp', 'alg'].map((k) => {
              const v = k === 'alg' ? jwt.header.alg : p[k];
              if (v === undefined) return null;
              return (
                <div key={k} className="jwt-claim">
                  <dt><code>{k}</code> = {k === 'iat' || k === 'exp' ? time(v) : JSON.stringify(v)}</dt>
                  <dd className="muted">{CLAIMS[k]}</dd>
                </div>
              );
            })}
          </dl>
          <p className="jwt-note">
            <span className="jwt-s">SIGNATURE</span> HMAC-SHA256 of header + payload with the server's secret
            (<code>JWT_SECRET</code>). Change one letter of the payload and the API rejects the token with 401.
            That's why the role can't be edited here: it's readable, not writable.
          </p>
        </>
      )}
      <p className="muted">
        Kept in <code>sessionStorage</code> (gone when the tab closes) and sent on every request as{' '}
        <code>Authorization: Bearer …</code>. Requests that carried it show a 🔑 in the radio log.
      </p>
    </article>
  );
}
