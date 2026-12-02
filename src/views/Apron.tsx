import { useMemo, useState } from 'react';
import { hasRole, type AirportData, type Flight, type Reservation, type Session } from '../types';
import { PlaneSprite } from '../sprites';
import { formatTime, liveryFor } from '../look';
import { Modal } from '../components/Modal';
import { Manifest, type Scope } from './Manifest';
import { BookingForm } from '../components/BookingForm';
import { FlightEditor } from '../components/FlightEditor';

/** Which window is open over the apron. `editing: null` = a new aircraft. */
type Open =
  | { kind: 'manifest'; id: number }
  | { kind: 'book'; id: number }
  | { kind: 'edit'; id: number | null }
  | null;

export function Apron({ data, session, sample = false, onLogin, onShowTrips }: {
  data: AirportData;
  session: Session | null;
  /** Sample data can't be changed, so it hides the booking and hangar buttons. */
  sample?: boolean;
  onLogin: () => void;
  onShowTrips: () => void;
}) {
  const [open, setOpen] = useState<Open>(null);
  const close = () => setOpen(null);
  const admin = !sample && hasRole(session, 'ADMIN');
  // What GET /reservations covers for this user: everyone's (staff, sample data),
  // only their own (CUSTOMER), or nothing (guest: no token, so it isn't called).
  const scope: Scope = sample || hasRole(session, 'AGENT') ? 'all' : session ? 'own' : 'none';

  // GET /reservations gives the passenger ↔ flight link; group it by flight id.
  const byFlight = useMemo(() => {
    const map = new Map<number, Reservation[]>();
    for (const r of data.reservations) {
      const id = r.flight?.id;
      if (id == null) continue;
      map.set(id, [...(map.get(id) ?? []), r]);
    }
    return map;
  }, [data.reservations]);

  const flights = useMemo(() => [...data.flights].sort((a, b) => a.id - b.id), [data.flights]);
  const flightOf = (id: number | null) => flights.find((f) => f.id === id) ?? null;
  const selected = open?.kind === 'manifest' ? flightOf(open.id) : null;
  const booking = open?.kind === 'book' ? flightOf(open.id) : null;
  const editing = open?.kind === 'edit' ? flightOf(open.id) : null;
  const actions = sample ? 'none' : !session ? 'guest' : admin ? 'admin' : 'crew';

  return (
    <section className="apron" aria-labelledby="apron-title">
      <div className="view-head">
        <h2 id="apron-title">APRON</h2>
        <p className="muted">
          {flights.length} aircraft from <code>GET /flights</code>. The number on each tail is the flight{' '}
          <code>id</code>. {SCOPE_NOTE[scope]}
          {admin && ' The hangar is open: add an aircraft, or EDIT one.'}
        </p>
      </div>

      {flights.length === 0 ? (
        <div className="empty-apron">
          <p className="screen-title">APRON IS EMPTY</p>
          <p>
            <code>GET /flights</code> returned no flights. Create one with <code>POST /flights</code> (see the README of
            flightservices), then press Refresh.
          </p>
          {admin && (
            <button className="btn primary" onClick={() => setOpen({ kind: 'edit', id: null })}>+ NEW AIRCRAFT</button>
          )}
        </div>
      ) : (
        <div className="tarmac">
          <div className="terminal-wall" aria-hidden="true" />
          <ul className="stands">
            {flights.map((f, i) => (
              <Stand
                key={f.id}
                flight={f}
                gate={i + 1}
                pax={byFlight.get(f.id)?.length ?? 0}
                scope={scope}
                actions={actions}
                onOpen={() => setOpen({ kind: 'manifest', id: f.id })}
                onBook={() => (session ? setOpen({ kind: 'book', id: f.id }) : onLogin())}
                onEdit={() => setOpen({ kind: 'edit', id: f.id })}
              />
            ))}
            {admin && (
              <li>
                <button className="new-stand" onClick={() => setOpen({ kind: 'edit', id: null })}>
                  <span className="new-stand-plus" aria-hidden="true">+</span>
                  NEW AIRCRAFT
                  <small>POST /flights</small>
                </button>
              </li>
            )}
          </ul>
        </div>
      )}

      <Modal open={selected != null} onClose={close} labelledBy="manifest-title">
        {selected && <Manifest flight={selected} reservations={byFlight.get(selected.id) ?? []} scope={scope} />}
      </Modal>
      <Modal open={booking != null} onClose={close} labelledBy="booking-title">
        {booking && (
          <BookingForm
            flight={booking}
            onDone={(trips) => {
              close();
              if (trips) onShowTrips();
            }}
          />
        )}
      </Modal>
      <Modal open={open?.kind === 'edit'} onClose={close} labelledBy="hangar-title">
        {open?.kind === 'edit' && (
          <FlightEditor
            key={open.id ?? 'new'}
            flight={editing}
            reservations={editing ? byFlight.get(editing.id)?.length ?? 0 : 0}
            onDone={close}
          />
        )}
      </Modal>
    </section>
  );
}

const SCOPE_NOTE: Record<Scope, string> = {
  all: "Select an aircraft to see who's on board.",
  own: 'A gold ★ marks flights you are booked on. Full passenger lists are for AGENT and up.',
  none: 'Log in at the check-in desk to see your bookings.',
};

function Stand({ flight, gate, pax, scope, actions, onOpen, onBook, onEdit }: {
  flight: Flight;
  gate: number;
  pax: number;
  scope: Scope;
  actions: 'none' | 'guest' | 'crew' | 'admin';
  onOpen: () => void;
  onBook: () => void;
  onEdit: () => void;
}) {
  const livery = liveryFor(flight.operatingAirlines);
  return (
    <li className="stand">
      <div className="gate-sign">
        <span className="gate-no">GATE {String(gate).padStart(2, '0')}</span>
        <span className="gate-flight">{flight.flightNumber}</span>
      </div>
      <button
        className="plane-btn"
        onClick={onOpen}
        aria-label={`Flight ${flight.flightNumber}, tail ${flight.id}, ${flight.operatingAirlines}, ${flight.departureCity} to ${flight.arrivalCity}, ${paxLabel(scope, pax)}. Open manifest.`}
      >
        <PlaneSprite livery={livery} tail={flight.id} />
      </button>
      <dl className="stand-info">
        <div>
          <dt className="sr-only">Route</dt>
          <dd className="route">
            {flight.departureCity} <span aria-hidden="true">→</span>
            <span className="sr-only">to</span> {flight.arrivalCity}
          </dd>
        </div>
        <div>
          <dt className="sr-only">Departs</dt>
          <dd>
            {flight.dateOfDeparture} · {formatTime(flight.estimatedDepartureTime)}
          </dd>
        </div>
        {scope === 'all' && (
          <div>
            <dt className="sr-only">Passengers</dt>
            <dd className={pax ? 'pax' : 'pax none'}>
              {pax} PAX
            </dd>
          </div>
        )}
        {scope === 'own' && pax > 0 && (
          <div>
            <dt className="sr-only">Your booking</dt>
            <dd className="pax mine">★ YOUR SEAT{pax > 1 ? ` ×${pax}` : ''}</dd>
          </div>
        )}
      </dl>
      {actions !== 'none' && (
        <div className="stand-actions">
          {actions === 'guest' ? (
            <button className="mini ghost" onClick={onBook}>LOG IN TO BOOK</button>
          ) : (
            <button className="mini go" onClick={onBook} aria-label={`Book a seat on ${flight.flightNumber}`}>BOOK</button>
          )}
          {actions === 'admin' && (
            <button className="mini" onClick={onEdit} aria-label={`Edit flight ${flight.flightNumber}`}>
              <span aria-hidden="true">🔧</span> EDIT
            </button>
          )}
        </div>
      )}
    </li>
  );
}

function paxLabel(scope: Scope, pax: number): string {
  if (scope === 'all') return `${pax} passenger${pax === 1 ? '' : 's'}`;
  if (scope === 'own') return pax ? `you have ${pax} booking${pax === 1 ? '' : 's'}` : 'not booked';
  return 'log in to see your bookings';
}
