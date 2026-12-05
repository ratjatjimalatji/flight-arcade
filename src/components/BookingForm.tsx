import { useId, useRef, useState, type FormEvent } from 'react';
import { bookSeat, type BookingInput } from '../api';
import { useAction } from '../crew';
import { fieldErrors, focusFirstError, PASSENGER_EMAIL } from '../errors';
import { PlaneSprite, SeatedSprite } from '../sprites';
import { formatTime, liveryFor, lookFor } from '../look';
import type { Flight, Reservation } from '../types';
import { BoardingPass } from './BoardingPass';
import { ExchangeView, RequestPreview } from './HttpView';

// The Passenger entity's limits. The API only checks them when it saves the
// row, so a longer value (or an email its regex rejects) comes back as a 500
// instead of a clear 400: catch them here.
const LIMITS = { name: 256, email: 50, phone: 10 };

/** API field name → this form's field. */
const ALIASES = { passengerFirstName: 'first', passengerLastName: 'last', passengerEmail: 'email', passengerPhone: 'phone' };

/** POST /reservations: books a seat on `flight` for a new passenger owned by the logged-in user. */
export function BookingForm({ flight, onDone }: { flight: Flight; onDone: (showTrips: boolean) => void }) {
  const { run, busy, error, failure, exchange, crew } = useAction();
  const [first, setFirst] = useState('');
  const [last, setLast] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [checked, setChecked] = useState<Record<string, string>>({});
  const [booked, setBooked] = useState<Reservation | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const id = useId();
  const livery = liveryFor(flight.operatingAirlines);

  const body: BookingInput = {
    flightId: flight.id,
    passengerFirstName: first.trim(),
    passengerLastName: last.trim(),
    ...(email.trim() ? { passengerEmail: email.trim() } : {}),
    ...(phone.trim() ? { passengerPhone: phone.replace(/\s+/g, '') } : {}),
  };
  // Client checks first; after a send, the API's own 400 messages per field.
  const errs: Record<string, string> = { ...fieldErrors(failure, ALIASES), ...checked };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const c: Record<string, string> = {};
    if (!body.passengerFirstName) c.first = 'Enter a first name.';
    if (!body.passengerLastName) c.last = 'Enter a last name.';
    if (body.passengerEmail && !PASSENGER_EMAIL.test(body.passengerEmail)) c.email = 'Invalid email address, e.g. name@example.co.za.';
    if (body.passengerPhone && !/^\+?\d{1,10}$/.test(body.passengerPhone)) c.phone = 'Use up to 10 digits.';
    setChecked(c);
    if (Object.keys(c).length) {
      requestAnimationFrame(() => focusFirstError(formRef.current));
      return;
    }
    const r = await run((ctx) => bookSeat(ctx, body));
    if (r) setBooked(r);
    else requestAnimationFrame(() => focusFirstError(formRef.current));
  };

  const edit = (k: string, set: (v: string) => void) => (v: string) => {
    set(v);
    if (checked[k]) {
      setChecked((c) => {
        const next = { ...c };
        delete next[k];
        return next;
      });
    }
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
          {exchange && <ExchangeView exchange={exchange} role={crew?.ctx.session.role} compact />}
          <div className="row">
            <button className="btn primary" onClick={() => onDone(true)}>GO TO MY TRIPS</button>
            <button className="btn" onClick={() => onDone(false)}>Back to the apron</button>
          </div>
        </>
      ) : (
        <form ref={formRef} onSubmit={submit} className="booking-form" noValidate>
          <div className="cabin" aria-hidden="true" style={{ borderColor: livery }}>
            <span className="seat-new"><SeatedSprite look={lookFor(9000 + first.length + last.length * 3)} /></span>
            <span className="cabin-empty">{first || last ? `${first} ${last}`.trim() : 'your seat'}</span>
          </div>
          <div className="two">
            <Field id={`${id}-first`} label="First name *" value={first} onChange={edit('first', setFirst)} max={LIMITS.name} autoComplete="given-name" error={errs.first} />
            <Field id={`${id}-last`} label="Last name *" value={last} onChange={edit('last', setLast)} max={LIMITS.name} autoComplete="family-name" error={errs.last} />
            <Field id={`${id}-email`} label="Email" type="email" value={email} onChange={edit('email', setEmail)} max={LIMITS.email} autoComplete="email" error={errs.email} />
            <Field id={`${id}-phone`} label="Phone" type="tel" inputMode="tel" value={phone} onChange={edit('phone', setPhone)} max={14} autoComplete="tel" hint="10 digits max, e.g. 0825550101" error={errs.phone} />
          </div>
          {crew && <RequestPreview base={crew.ctx.base} method="POST" path="/reservations" session={crew.ctx.session} body={body} />}
          {error && <p className="desk-error" role="alert">{error}</p>}
          {exchange && error && <ExchangeView exchange={exchange} role={crew?.ctx.session.role} compact />}
          <div className="row">
            <button className="btn primary" type="submit" disabled={busy}>{busy ? 'BOOKING…' : 'BOOK SEAT'}</button>
            <span className="muted">No card details: the API doesn't take payment.</span>
          </div>
        </form>
      )}
    </div>
  );
}

export function Field({ id, label, value, onChange, max, hint, error, ...rest }: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  max?: number;
  hint?: string;
  /** From the client check or the API's 400 (fieldErrors). Shown under the input and announced with it. */
  error?: string;
  type?: string;
  required?: boolean;
  autoComplete?: string;
  pattern?: string;
  placeholder?: string;
  minLength?: number;
  inputMode?: 'text' | 'tel' | 'email';
}) {
  const describedBy = [error && `${id}-err`, hint && `${id}-hint`].filter(Boolean).join(' ') || undefined;
  return (
    <div className={error ? 'field has-error' : 'field'}>
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        name={id}
        value={value}
        maxLength={max}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        onChange={(e) => onChange(e.target.value)}
        {...rest}
      />
      {error && <small id={`${id}-err`} className="field-error">{error}</small>}
      {hint && <small id={`${id}-hint`} className="muted">{hint}</small>}
    </div>
  );
}
