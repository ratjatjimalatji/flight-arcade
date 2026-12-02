import { useId, useState, type FormEvent } from 'react';
import { bookSeat } from '../api';
import { useAction } from '../crew';
import { PlaneSprite, SeatedSprite } from '../sprites';
import { formatTime, liveryFor, lookFor } from '../look';
import type { Flight, Reservation } from '../types';
import { BoardingPass } from './BoardingPass';

// The Passenger entity's limits. The API only checks them when it saves the
// row, so a longer value comes back as a 500 instead of a clear 400: catch it here.
const LIMITS = { name: 256, email: 50, phone: 10 };

/** POST /reservations: books a seat on `flight` for a new passenger owned by the logged-in user. */
export function BookingForm({ flight, onDone }: { flight: Flight; onDone: (showTrips: boolean) => void }) {
  const { run, busy, error } = useAction();
  const [first, setFirst] = useState('');
  const [last, setLast] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [booked, setBooked] = useState<Reservation | null>(null);
  const id = useId();
  const livery = liveryFor(flight.operatingAirlines);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const r = await run((ctx) =>
      bookSeat(ctx, {
        flightId: flight.id,
        passengerFirstName: first.trim(),
        passengerLastName: last.trim(),
        passengerEmail: email.trim() || undefined,
        passengerPhone: phone.trim() || undefined,
      }),
    );
    if (r) setBooked(r);
  };

  return (
    <div className="booking">
      <p className="eyebrow">BOOK A SEAT · POST /reservations</p>
      <header className="booking-head">
        <div className="manifest-plane"><PlaneSprite livery={livery} tail={flight.id} scale={2} /></div>
        <div>
          <h2 id="booking-title">{flight.flightNumber} <span className="muted">{flight.operatingAirlines}</span></h2>
          <p>{flight.departureCity} → {flight.arrivalCity} · {flight.dateOfDeparture} {formatTime(flight.estimatedDepartureTime)}</p>
        </div>
      </header>

      {booked ? (
        <>
          <p className="ok booking-done" role="status">✔ Booked. Here's the boarding pass:</p>
          <BoardingPass reservation={booked} readOnly />
          <div className="row">
            <button className="btn primary" onClick={() => onDone(true)}>GO TO MY TRIPS</button>
            <button className="btn" onClick={() => onDone(false)}>Back to the apron</button>
          </div>
        </>
      ) : (
        <form onSubmit={submit} className="booking-form">
          <div className="cabin" aria-hidden="true" style={{ borderColor: livery }}>
            <span className="seat-new"><SeatedSprite look={lookFor(9000 + first.length + last.length * 3)} /></span>
            <span className="cabin-empty">{first || last ? `${first} ${last}`.trim() : 'your seat'}</span>
          </div>
          <div className="two">
            <Field id={`${id}-f`} label="First name *" value={first} onChange={setFirst} max={LIMITS.name} required autoComplete="given-name" />
            <Field id={`${id}-l`} label="Last name *" value={last} onChange={setLast} max={LIMITS.name} required autoComplete="family-name" />
            <Field id={`${id}-e`} label="Email" type="email" value={email} onChange={setEmail} max={LIMITS.email} autoComplete="email" />
            <Field id={`${id}-p`} label="Phone" type="tel" value={phone} onChange={setPhone} max={LIMITS.phone} autoComplete="tel" hint="10 digits max, e.g. 0825550101" />
          </div>
          {error && <p className="desk-error" role="alert">{error}</p>}
          <div className="row">
            <button className="btn primary" type="submit" disabled={busy}>{busy ? 'BOOKING…' : 'BOOK SEAT'}</button>
            <span className="muted">No card details: the API doesn't take payment.</span>
          </div>
        </form>
      )}
    </div>
  );
}

export function Field({ id, label, value, onChange, max, hint, ...rest }: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  max?: number;
  hint?: string;
  type?: string;
  required?: boolean;
  autoComplete?: string;
  pattern?: string;
  placeholder?: string;
}) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} value={value} maxLength={max} onChange={(e) => onChange(e.target.value)} {...rest} />
      {hint && <small className="muted">{hint}</small>}
    </div>
  );
}
