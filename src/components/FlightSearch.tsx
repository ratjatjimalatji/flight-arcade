import { useId, useState, type FormEvent } from 'react';
import { request, searchFlights, searchPath, type Logger } from '../api';
import { describe } from '../errors';
import type { Exchange, Flight } from '../types';
import { ExchangeView, RequestPreview } from './HttpView';

/**
 * Public search: GET /flights?from=&to=&departureDate=. The API needs all three
 * (or none, which lists everything); anything in between is a 400. It matches
 * cities exactly, so codes are sent in capitals like the stored ones.
 */
export function FlightSearch({ base, log, cities, onResults }: {
  base: string;
  log: Logger;
  cities: string[];
  /** The matching flights, or null when the search is cleared. */
  onResults: (flights: Flight[] | null, label: string) => void;
}) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [date, setDate] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exchange, setExchange] = useState<Exchange | null>(null);
  const id = useId();
  const q = { from: from.trim().toUpperCase(), to: to.trim().toUpperCase(), departureDate: date };
  const filled = [q.from, q.to, q.departureDate].filter(Boolean).length;
  // Only the fields that have a value go in the URL, so a partial search shows the API's real 400.
  const partialPath = `/flights?${new URLSearchParams(Object.entries(q).filter(([, v]) => v))}`;
  const path = filled === 3 ? searchPath(q) : partialPath;

  const send = async (force = false) => {
    if (filled < 3 && !force) {
      setError('Search needs all of: from, to, departureDate. Fill in all three, or send anyway to see the API’s 400.');
      return;
    }
    setBusy(true);
    setError(null);
    let last: Exchange | null = null;
    const tap: Logger = (e) => {
      last = e.exchange;
      log(e);
    };
    try {
      const found = filled === 3 ? await searchFlights(base, tap, q) : await request<Flight[]>(base, 'GET', path, tap);
      onResults(found, `${q.from} → ${q.to} on ${q.departureDate}`);
    } catch (err) {
      setError(describe(err, { method: 'GET', path }));
    } finally {
      setExchange(last);
      setBusy(false);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void send();
  };

  return (
    <form className="search" onSubmit={submit} data-tour="search" aria-labelledby={`${id}-t`}>
      <p id={`${id}-t`} className="eyebrow">DEPARTURES BOARD · GET /flights (public)</p>
      <div className="search-row">
        <div className="field">
          <label htmlFor={`${id}-f`}>From</label>
          <input id={`${id}-f`} list={`${id}-c`} value={from} onChange={(e) => setFrom(e.target.value)} placeholder="JNB" maxLength={20} />
        </div>
        <div className="field">
          <label htmlFor={`${id}-to`}>To</label>
          <input id={`${id}-to`} list={`${id}-c`} value={to} onChange={(e) => setTo(e.target.value)} placeholder="CPT" maxLength={20} />
        </div>
        <div className="field">
          <label htmlFor={`${id}-d`}>Date</label>
          <input id={`${id}-d`} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <button className="btn primary" type="submit" disabled={busy}>{busy ? 'SEARCHING…' : 'SEARCH'}</button>
        <button
          className="btn ghost"
          type="button"
          onClick={() => {
            setFrom('');
            setTo('');
            setDate('');
            setError(null);
            setExchange(null);
            onResults(null, '');
          }}
        >
          Clear
        </button>
      </div>
      <datalist id={`${id}-c`}>{[...new Set(cities)].sort().map((c) => <option key={c} value={c} />)}</datalist>
      {error && !exchange && (
        <p className="desk-error" role="alert">
          {error}{' '}
          {filled > 0 && filled < 3 && !exchange && (
            <button type="button" className="linkish" onClick={() => send(true)}>Send anyway</button>
          )}
        </p>
      )}
      {filled > 0 && <RequestPreview base={base} method="GET" path={path} session={null} open={false} />}
      {exchange && <ExchangeView exchange={exchange} />}
    </form>
  );
}
