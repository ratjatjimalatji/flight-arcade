import { useId, useRef, useState, type FormEvent } from 'react';
import { createPassenger, updatePassenger, type PassengerInput } from '../api';
import { useAction } from '../crew';
import { fieldErrors, focusFirstError, PASSENGER_EMAIL } from '../errors';
import { PersonSprite } from '../sprites';
import { lookFor } from '../look';
import type { Passenger } from '../types';
import { Field } from './BookingForm';
import { ExchangeView, RequestPreview } from './HttpView';

const LIMITS = { name: 256, email: 50, phone: 10 };

/**
 * AGENT: POST /passengers (passenger = null) or PUT /passengers/{id}.
 * PUT replaces the whole record, so the form always sends every field.
 */
export function PassengerForm({ passenger, onDone }: {
  passenger: Passenger | null;
  onDone: (saved: Passenger) => void;
}) {
  const { run, busy, error, failure, exchange, crew } = useAction();
  const [form, setForm] = useState({
    firstName: passenger?.firstName ?? '',
    middleName: passenger?.middleName ?? '',
    lastName: passenger?.lastName ?? '',
    email: passenger?.email ?? '',
    phone: passenger?.phone ?? '',
  });
  const [checked, setChecked] = useState<Record<string, string>>({});
  const formRef = useRef<HTMLFormElement>(null);
  const id = useId();
  const opt = (v: string) => v.trim() || null;
  const body: PassengerInput = {
    firstName: form.firstName.trim(),
    middleName: opt(form.middleName),
    lastName: form.lastName.trim(),
    email: opt(form.email),
    phone: opt(form.phone.replace(/\s+/g, '')),
  };
  const errs: Record<string, string> = { ...fieldErrors(failure), ...checked };
  const method = passenger ? 'PUT' : 'POST';
  const path = passenger ? `/passengers/${passenger.id}` : '/passengers';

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

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    // The Passenger entity's rules: names @NotBlank, email matches its regex, phone at most 10.
    const c: Record<string, string> = {};
    if (!body.firstName) c.firstName = 'Enter a first name.';
    if (!body.lastName) c.lastName = 'Enter a last name.';
    if (body.email && !PASSENGER_EMAIL.test(body.email)) c.email = 'Invalid email address, e.g. name@example.co.za.';
    if (body.phone && !/^\+?\d{1,10}$/.test(body.phone)) c.phone = 'Use up to 10 digits.';
    setChecked(c);
    if (Object.keys(c).length) return requestAnimationFrame(() => focusFirstError(formRef.current));
    const saved = await run((ctx) => (passenger ? updatePassenger(ctx, passenger.id, body) : createPassenger(ctx, body)));
    if (saved) onDone(saved);
    else requestAnimationFrame(() => focusFirstError(formRef.current));
  };

  return (
    <form ref={formRef} className="hangar" onSubmit={submit} noValidate>
      <p className="eyebrow">TERMINAL DESK · {method} {path}</p>
      <h2 id="passenger-form-title">{passenger ? `EDIT PASSENGER #${passenger.id}` : 'NEW PASSENGER'}</h2>
      <div className="hangar-preview">
        <PersonSprite look={lookFor(passenger?.id ?? 4242)} scale={3} />
        <span className="muted">
          {passenger
            ? 'PUT replaces the whole record: empty optional fields are saved as null.'
            : 'Added without a booking or an owner. Only a booking (POST /reservations) links a passenger to an account.'}
        </span>
      </div>
      <div className="two">
        <Field id={`${id}-firstName`} label="First name *" value={form.firstName} onChange={set('firstName')} max={LIMITS.name} error={errs.firstName} />
        <Field id={`${id}-middleName`} label="Middle name" value={form.middleName} onChange={set('middleName')} max={LIMITS.name} error={errs.middleName} />
        <Field id={`${id}-lastName`} label="Last name *" value={form.lastName} onChange={set('lastName')} max={LIMITS.name} error={errs.lastName} />
        <Field id={`${id}-email`} label="Email" type="email" value={form.email} onChange={set('email')} max={LIMITS.email} error={errs.email} />
        <Field id={`${id}-phone`} label="Phone" type="tel" inputMode="tel" value={form.phone} onChange={set('phone')} max={14} hint="10 digits max" error={errs.phone} />
      </div>
      {crew && <RequestPreview base={crew.ctx.base} method={method} path={path} session={crew.ctx.session} body={body} />}
      {error && <p className="desk-error" role="alert">{error}</p>}
      {exchange && error && <ExchangeView exchange={exchange} role={crew?.ctx.session.role} compact />}
      <div className="row">
        <button className="btn primary" type="submit" disabled={busy}>
          {busy ? 'SAVING…' : passenger ? 'SAVE CHANGES' : 'ADD PASSENGER'}
        </button>
      </div>
    </form>
  );
}
