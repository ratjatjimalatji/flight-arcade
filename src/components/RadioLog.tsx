import { useState } from 'react';
import type { ApiLogEntry } from '../types';

/**
 * Every HTTP call the frontend made. Each line opens the inspector with the
 * request that went out and the response JSON that came back.
 */
export function RadioLog({ entries, onInspect }: { entries: ApiLogEntry[]; onInspect: (e: ApiLogEntry) => void }) {
  const [open, setOpen] = useState(false);
  const last = entries[0];
  return (
    <footer className="radio" data-tour="radio-log">
      <div className="radio-bar">
        <button className="radio-toggle" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          RADIO LOG {open ? '▾' : '▸'}
          {last ? (
            <span className="radio-last">
              <Key on={last.authed} />
              {last.method} {last.path} <Status s={last.status} /> {last.ms}ms
            </span>
          ) : (
            <span className="radio-last muted">no requests yet</span>
          )}
        </button>
        {last && (
          <button className="radio-inspect" onClick={() => onInspect(last)}>
            INSPECT <span className="sr-only">the last request</span>
          </button>
        )}
      </div>
      {open && (
        <ol className="radio-list">
          {entries.map((e) => (
            <li key={e.id}>
              <button className="radio-row" onClick={() => onInspect(e)}
                aria-label={`${e.method} ${e.path}, status ${e.status}. Inspect request and response.`}>
                <span className="muted">{e.at.toLocaleTimeString()}</span>
                <span><Key on={e.authed} />{e.method}</span>
                <span className="radio-path">{e.path}</span>
                <Status s={e.status} />
                <span className="muted">{e.ms}ms</span>
              </button>
            </li>
          ))}
        </ol>
      )}
    </footer>
  );
}

/** Marks calls that carried the bearer token. */
function Key({ on }: { on: boolean }) {
  if (!on) return null;
  return (
    <span className="radio-key" title="Sent with Authorization: Bearer token">
      <span aria-hidden="true">🔑</span>
      <span className="sr-only">with token, </span>
    </span>
  );
}

function Status({ s }: { s: number | 'ERR' }) {
  const ok = typeof s === 'number' && s < 400;
  return <span className={ok ? 'ok' : 'bad'}>{s}</span>;
}
