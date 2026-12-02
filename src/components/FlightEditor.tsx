import { useId, useState, type FormEvent } from 'react';
import { deleteFlight, saveFlight, type FlightInput } from '../api';
import { useAction } from '../crew';
import { PlaneSprite } from '../sprites';
import { liveryFor } from '../look';
import type { Flight } from '../types';
import { Field } from './BookingForm';

/** Every text field on Flight is @NotBlank @Size(max = 20). */
const MAX = 20;

/**
 * ADMIN hangar: POST /flights (flight = null) or PUT /flights/{id}, plus
 * DELETE /flights/{id}. The plane preview repaints as the airline changes.
 */
export function FlightEditor({ flight, reservations, onDone }: {
  flight: Flight | null;
  /** Reservations on this flight; deleting is refused (409) while there are any. */
  reservations: number;
  onDone: () => void;
}) {
  const { run, busy, error } = useAction();
  const [form, setForm] = useState(() => toForm(flight));
  const [confirmDelete, setConfirmDelete] = useState(false);
  const id = useId();
  const set = (k: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const saved = await run((ctx) => saveFlight(ctx, flight?.id ?? null, toInput(form)));
    if (saved) onDone();
  };

  const remove = async () => {
    const ok = await run(async (ctx) => {
      await deleteFlight(ctx, flight!.id);
      return true;
    });
    if (ok) onDone();
  };

  return (
    <form className="hangar" onSubmit={submit}>
      <p className="eyebrow">HANGAR · {flight ? `PUT /flights/${flight.id}` : 'POST /flights'}</p>
      <h2 id="hangar-title">{flight ? `EDIT TAIL ${flight.id}` : 'NEW AIRCRAFT'}</h2>
      <div className="hangar-preview">
        <PlaneSprite livery={liveryFor(form.airline || '?')} tail={flight?.id ?? 'NEW'} scale={3} />
        <span className="muted">{form.airline || 'Airline'} livery{flight ? '' : ' · the API picks the tail number'}</span>
      </div>
      <div className="two">
        <Field id={`${id}-n`} label="Flight number *" value={form.number} onChange={set('number')} max={MAX} required placeholder="FA215" />
        <Field id={`${id}-a`} label="Airline *" value={form.airline} onChange={set('airline')} max={MAX} required placeholder="FlySafair" />
        <Field id={`${id}-f`} label="From *" value={form.from} onChange={set('from')} max={MAX} required placeholder="JNB" />
        <Field id={`${id}-t`} label="To *" value={form.to} onChange={set('to')} max={MAX} required placeholder="PLZ" />
        <Field id={`${id}-d`} label="Date *" type="date" value={form.date} onChange={set('date')} required />
        <Field id={`${id}-e`} label="Departure time" type="time" value={form.time} onChange={set('time')} />
      </div>
      {error && <p className="desk-error" role="alert">{error}</p>}
      {confirmDelete && flight && (
        <div className="confirm" role="alertdialog" aria-label={`Scrap flight ${flight.flightNumber}?`}>
          <b>SCRAP {flight.flightNumber}?</b>
          {reservations > 0 ? (
            <span>
              It still has {reservations} reservation{reservations === 1 ? '' : 's'}, so the API will refuse (409).
              Cancel them first.
            </span>
          ) : (
            <span>Tail {flight.id} leaves the apron for good.</span>
          )}
          <div className="row">
            <button type="button" className="btn danger" disabled={busy} onClick={remove}>SCRAP IT</button>
            <button type="button" className="btn" onClick={() => setConfirmDelete(false)}>Keep</button>
          </div>
        </div>
      )}
      <div className="row">
        <button className="btn primary" type="submit" disabled={busy}>{busy ? 'SAVING…' : 'SAVE FLIGHT'}</button>
        {flight && !confirmDelete && (
          <button type="button" className="btn" onClick={() => setConfirmDelete(true)}>Scrap aircraft</button>
        )}
      </div>
    </form>
  );
}

function toForm(f: Flight | null) {
  return {
    number: f?.flightNumber ?? '',
    airline: f?.operatingAirlines ?? '',
    from: f?.departureCity ?? '',
    to: f?.arrivalCity ?? '',
    date: f?.dateOfDeparture ?? '',
    time: f?.estimatedDepartureTime?.slice(11, 16) ?? '',
  };
}

function toInput(f: ReturnType<typeof toForm>): FlightInput {
  return {
    flightNumber: f.number.trim(),
    operatingAirlines: f.airline.trim(),
    departureCity: f.from.trim().toUpperCase(),
    arrivalCity: f.to.trim().toUpperCase(),
    dateOfDeparture: f.date,
    // LocalDateTime on the API: the departure date plus the time of day.
    estimatedDepartureTime: f.time ? `${f.date}T${f.time}:00` : null,
  };
}
