import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, health, loadAirport, loadApiBase, loadSession, normaliseBase, saveApiBase, saveSession } from './api';
import { SAMPLE_DATA } from './sampleData';
import { hasRole, type AirportData, type ApiLogEntry, type Role, type Session } from './types';
import { CrewContext, type Crew } from './crew';
import { Apron } from './views/Apron';
import { Terminal } from './views/Terminal';
import { Trips } from './views/Trips';
import { Tower } from './views/Tower';
import { ConnectionBar } from './components/ConnectionBar';
import { RadioLog } from './components/RadioLog';
import { CheckInDesk } from './components/CheckInDesk';
import { CrewBadge } from './components/CrewBadge';
import { Modal } from './components/Modal';
import { ExchangeView } from './components/HttpView';
import { GuideMenu, TourGuide } from './components/TourGuide';
import { markSeen, seenTours, TOURS, type Tour, type View } from './tours';

export type Source = 'live' | 'sample';

type State =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; data: AirportData; source: Source; loadedAt: Date };

/** The airport areas, in sign order, with the lowest role each one needs. */
const AREAS: { view: View; label: string; api: string; min: Role | null }[] = [
  { view: 'apron', label: 'APRON', api: 'GET /flights', min: null },
  { view: 'trips', label: 'MY TRIPS', api: 'your bookings', min: 'CUSTOMER' },
  { view: 'terminal', label: 'TERMINAL', api: 'GET /passengers', min: 'AGENT' },
  { view: 'tower', label: 'TOWER', api: '/admin/users', min: 'ADMIN' },
];

export default function App() {
  const [apiBase, setApiBase] = useState(loadApiBase);
  const [session, setSessionState] = useState<Session | null>(loadSession);
  const [view, setView] = useState<View>('apron');
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [log, setLog] = useState<ApiLogEntry[]>([]);
  const [desk, setDesk] = useState<{ open: boolean; notice: string | null }>({ open: false, notice: null });
  const nextLogId = useRef(1);
  const [inspecting, setInspecting] = useState<ApiLogEntry | null>(null);
  const [healthStatus, setHealthStatus] = useState<string | null>(null);
  const [tour, setTour] = useState<Tour | null>(null);
  const [seen, setSeen] = useState(seenTours);

  const addLog = useCallback((e: Omit<ApiLogEntry, 'id' | 'at'>) => {
    setLog((prev) => [{ ...e, id: nextLogId.current++, at: new Date() }, ...prev].slice(0, 30));
  }, []);

  const setSession = useCallback((s: Session | null) => {
    saveSession(s);
    setSessionState(s);
  }, []);

  /** The token ran out or was rejected: drop it and send the user back to the desk. */
  const expire = useCallback(() => {
    setSession(null);
    setDesk({ open: true, notice: 'Your boarding pass expired. Log in again to carry on.' });
  }, [setSession]);

  /** `quiet` keeps the current screen up while reloading (after a write). */
  const refresh = useCallback(
    async (base: string, s: Session | null, quiet = false) => {
      if (!quiet) {
        setState({ kind: 'loading' });
        // Public and independent of the data: a 404 means an older build without Actuator.
        setHealthStatus(null);
        health(base, addLog).then(
          (h) => setHealthStatus(h?.status ?? '?'),
          (err) => setHealthStatus(err instanceof ApiError && err.status ? String(err.status) : 'DOWN'),
        );
      }
      try {
        const data = await loadAirport(base, s, addLog);
        setState({ kind: 'ready', data, source: 'live', loadedAt: new Date() });
      } catch (err) {
        if (s && err instanceof ApiError && err.status === 401) {
          expire(); // reloads as a guest through the effect below
          return;
        }
        const message = err instanceof ApiError || err instanceof Error ? err.message : String(err);
        setState({ kind: 'error', message });
      }
    },
    [addLog, expire],
  );

  useEffect(() => {
    refresh(apiBase, session);
  }, [apiBase, session, refresh]);

  const sample = state.kind === 'ready' && state.source === 'sample';

  // Shared by every write. Memoised: views load data in effects that depend on it.
  const crew = useMemo<Crew | null>(
    () =>
      session && !sample
        ? {
            ctx: { base: apiBase, session, log: addLog },
            reload: () => refresh(apiBase, session, true),
            onUnauthorized: expire,
          }
        : null,
    [apiBase, session, sample, addLog, refresh, expire],
  );

  // Areas a role can't open fall back to the apron (e.g. after logging out).
  const allowed = (min: Role | null) => min == null || hasRole(session, min);
  const shown: View = allowed(AREAS.find((a) => a.view === view)!.min) ? view : 'apron';

  const changeBase = (raw: string) => {
    const base = normaliseBase(raw);
    saveApiBase(base);
    if (base === apiBase) refresh(base, session);
    else setApiBase(base);
  };

  const openDesk = () => setDesk({ open: true, notice: null });

  const canRun = (t: Tour) => t.role == null || hasRole(session, t.role);
  const startTour = (t: Tour) => {
    setInspecting(null);
    setTour(t);
  };
  // Offer the most specific tour this user hasn't seen: their role's, else the guest one.
  const offer = session
    ? TOURS.filter((t) => t.role && hasRole(session, t.role) && !seen.has(t.id) && t.id !== 'jwt').pop() ??
      (!seen.has('jwt') ? TOURS.find((t) => t.id === 'jwt') : undefined)
    : !seen.has('guest')
      ? TOURS.find((t) => t.id === 'guest')
      : undefined;
  const dismiss = (id: Tour['id']) => {
    markSeen(id);
    setSeen(seenTours());
  };

  return (
    <CrewContext.Provider value={crew}>
      <div className="app">
        <header className="topbar">
          <div className="brand">
            <span className="brand-mark" aria-hidden="true">✈</span>
            <div>
              <h1>FLIGHTSERVICES</h1>
              <p className="brand-sub">Ground control for your Spring Boot API</p>
            </div>
          </div>
          <nav className="signs" aria-label="Airport areas" data-tour="signs">
            {AREAS.map(({ view: v, label, api, min }) => {
              // Guests don't get a trips sign at all: they have no trips.
              if (v === 'trips' && !session) return null;
              const ok = allowed(min);
              const name = v === 'trips' && hasRole(session, 'AGENT') ? 'BOOKINGS' : label;
              return (
                <button
                  key={v}
                  data-tour={`${v}-sign`}
                  className={`sign${ok ? '' : ' locked'}`}
                  aria-pressed={shown === v}
                  aria-disabled={!ok}
                  onClick={() => ok && setView(v)}
                  title={ok ? undefined : `For ${min} accounts and up`}
                >
                  <span className="sign-label">
                    {!ok && <span aria-hidden="true">🔒</span>}
                    {name}
                  </span>
                  <small>{ok ? (v === 'trips' && name === 'BOOKINGS' ? 'all reservations' : api) : min === 'ADMIN' ? 'ADMIN only' : `${min} and up`}</small>
                </button>
              );
            })}
          </nav>
          {session ? (
            <CrewBadge
              session={session}
              onLogout={() => {
                setSession(null);
                setView('apron'); // the next person to log in starts on the apron
              }}
              onExpired={expire}
            />
          ) : (
            <button className="desk-btn" data-tour="desk" onClick={openDesk}>CHECK-IN DESK</button>
          )}
        </header>

        <ConnectionBar
          apiBase={apiBase}
          status={state.kind === 'ready' ? state.source : state.kind}
          loadedAt={state.kind === 'ready' ? state.loadedAt : null}
          onSubmit={changeBase}
          onRefresh={() => refresh(apiBase, session)}
          health={healthStatus}
          extra={<GuideMenu tours={TOURS} canRun={canRun} onStart={startTour} />}
        />

        {offer && !tour && state.kind === 'ready' && !sample && (
          <div className="tour-offer" role="status">
            <span>
              {session ? `New ${session.role} features here.` : 'New here?'} Take the {offer.steps.length}-step tour:{' '}
              <b>{offer.title}</b>
            </span>
            <button className="btn primary" onClick={() => startTour(offer)}>START</button>
            <button className="btn ghost" onClick={() => dismiss(offer.id)}>No thanks</button>
          </div>
        )}

        <main className="stage">
          {state.kind === 'loading' && (
            <div className="screen-message" role="status">
              <p className="blink">CONTACTING TOWER…</p>
              <p className="muted">
                GET {apiBase}/flights{session ? ', /reservations' : ''}
                {hasRole(session, 'AGENT') ? ', /passengers' : ''}
              </p>
            </div>
          )}

          {state.kind === 'error' && (
            <div className="screen-message error" role="alert">
              <p className="screen-title">NO RADIO CONTACT</p>
              <p>{state.message}</p>
              <ul className="checklist">
                <li>Start the app on EC2: <code>java -jar flightservices.jar</code></li>
                <li>Use the instance's current Public IPv4 DNS (it changes after stop/start)</li>
                <li>Keep <code>/flightservices</code> on the end — it's the context path</li>
              </ul>
              <div className="row">
                <button className="btn primary" onClick={() => refresh(apiBase, session)}>Try again</button>
                <button
                  className="btn"
                  onClick={() => setState({ kind: 'ready', data: SAMPLE_DATA, source: 'sample', loadedAt: new Date() })}
                >
                  Use sample data
                </button>
              </div>
            </div>
          )}

          {state.kind === 'ready' && shown === 'apron' && (
            // Sample data has everyone's bookings, so show it as staff would see it.
            <Apron
              data={state.data}
              session={sample ? null : session}
              sample={sample}
              base={apiBase}
              log={addLog}
              onLogin={openDesk}
              onShowTrips={() => setView('trips')}
            />
          )}
          {state.kind === 'ready' && shown === 'trips' && session && (
            <Trips data={state.data} session={session} onBrowse={() => setView('apron')} />
          )}
          {state.kind === 'ready' && shown === 'terminal' && <Terminal data={state.data} />}
          {state.kind === 'ready' && shown === 'tower' && <Tower />}
        </main>

        <RadioLog entries={log} onInspect={setInspecting} />

        <Modal open={inspecting != null} onClose={() => setInspecting(null)} labelledBy="inspect-title">
          {inspecting && (
            <article className="inspector">
              <p className="eyebrow">REQUEST INSPECTOR · {inspecting.at.toLocaleTimeString()} · {inspecting.ms}ms</p>
              <h2 id="inspect-title">
                {inspecting.method} {inspecting.path}
              </h2>
              <ExchangeView exchange={inspecting.exchange} role={session?.role} />
            </article>
          )}
        </Modal>

        {tour && (
          <TourGuide
            tour={tour}
            onView={setView}
            onClose={() => {
              dismiss(tour.id);
              setTour(null);
            }}
          />
        )}

        <Modal open={desk.open} onClose={() => setDesk({ open: false, notice: null })} labelledBy="desk-title">
          <CheckInDesk
            apiBase={apiBase}
            log={addLog}
            notice={desk.notice}
            onSession={(s) => {
              setSession(s);
              setDesk({ open: false, notice: null });
            }}
          />
        </Modal>
      </div>
    </CrewContext.Provider>
  );
}
