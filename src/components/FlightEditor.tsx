import { useId, useRef, useState, type FormEvent } from 'react';
import { deleteFlight, saveFlight, type FlightInput } from '../api';
import { useAction } from '../crew';
import { PlaneSprite } from '../sprites';
import { liveryFor } from '../look';
import type { Flight } from '../types';
import { Field } from './BookingForm';
import { fieldErrors, focusFirstError } from '../errors';
import { ExchangeView, RequestPreview } from './HttpView';

/** API field name → this form's field. */
const ALIASES = {
  flightNumber: 'number', operatingAirlines: 'airline', departureCity: 'from',
  arrivalCity: 'to', dateOfDeparture: 'date', estimatedDepartureTime: 'time',
};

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
  const { run, busy, error, failure, exchange, crew } = useAction();
  const [form, setForm] = useState(() => toForm(flight));
  const [checked, setChecked] = useState<Record<string, string>>({});
  const [confirmDelete, setConfirmDelete] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const id = useId();
  const set = (k: keyof typeof form) => (v: string) => {
    setForm((f) => ({ ...f, [k]: v }));
    if (checked[k]) {
      setChecked((c) => {
        const next = { ...c };
        delete next[k];
        return next;
      });
    }
  };
  const errs: Record<string, string> = { ...fieldErrors(failure, ALIASES), ...checked };
  const body = toInput(form);
  const method = flight ? 'PUT' : 'POST';
  const path = flight ? `/flights/${flight.id}` : '/flights';

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    // Same rules as the Flight entity: @NotBlank @Size(max = 20) on the text, @NotNull on the date.
    const c: Record<string, string> = {};
    const need: [keyof typeof form, string][] = [['number', 'flight number'], ['airline', 'airline'], ['from', 'departure city'], ['to', 'arrival city']];
    for (const [k, what] of need) if (!form[k].trim()) c[k] = `Enter the ${what}.`;
    if (!form.date) c.date = 'Pick the date.';
    if (!c.from && !c.to && body.departureCity === body.arrivalCity) c.to = 'Arrival must differ from departure.';
    setChecked(c);
    if (Object.keys(c).length) return requestAnimationFrame(() => focusFirstError(formRef.current));
    const saved = await run((ctx) => saveFlight(ctx, flight?.id ?? null, body));
    if (saved) onDone();
    else requestAnimationFrame(() => focusFirstError(formRef.current));
  };

  const remove = async () => {
    const ok = await run(async (ctx) => {
      await deleteFlight(ctx, flight!.id);
      return true;
    });
    if (ok) onDone();
  };

  return (
    <form ref={formRef} className="hangar" onSubmit={submit} noValidate>
      <p className="eyebrow">HANGAR · {flight ? `PUT /flights/${flight.id}` : 'POST /flights'}</p>
      <h2 id="hangar-title">{flight ? `EDIT TAIL ${flight.id}` : 'NEW AIRCRAFT'}</h2>
      <div className="hangar-preview">
        <PlaneSprite livery={liveryFor(form.airline || '?')} tail={flight?.id ?? 'NEW'} scale={3} />
        <span className="muted">{form.airline || 'Airline'} livery{flight ? '' : ' · the API picks the tail number'}</span>
      </div>
      <div className="two">
        <Field id={`${id}-number`} label="Flight number *" value={form.number} onChange={set('number')} error={errs.number} max={MAX} placeholder="FA215" />
        <Field id={`${id}-airline`} label="Airline *" value={form.airline} onChange={set('airline')} error={errs.airline} max={MAX} placeholder="FlySafair" />
        <Field id={`${id}-from`} label="From *" value={form.from} onChange={set('from')} error={errs.from} max={MAX} placeholder="JNB" />
        <Field id={`${id}-to`} label="To *" value={form.to} onChange={set('to')} error={errs.to} max={MAX} placeholder="PLZ" />
        <Field id={`${id}-date`} label="Date *" type="date" value={form.date} onChange={set('date')} error={errs.date} />
        <Field id={`${id}-time`} label="Departure time" type="time" value={form.time} onChange={set('time')} error={errs.time} />
      </div>
      {crew && <RequestPreview base={crew.ctx.base} method={method} path={path} session={crew.ctx.session} body={body} open={false} />}
      {error && <p className="desk-error" role="alert">{error}</p>}
      {exchange && error && <ExchangeView exchange={exchange} role={crew?.ctx.session.role} compact />}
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
