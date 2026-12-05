import { useId, useState, type FormEvent } from 'react';
import { getReservation } from '../api';
import { useAction } from '../crew';
import type { Reservation } from '../types';
import { BoardingPass } from './BoardingPass';
import { ExchangeView, RequestPreview } from './HttpView';

/**
 * GET /reservations/{id}. Staff can open any number; a customer only their own.
 * Asking for someone else's gets the same 404 as a number that doesn't exist:
 * a 403 would confirm the booking exists, so the API never says so.
 */
export function ReservationLookup() {
  const { run, busy, error, exchange, crew } = useAction();
  const [text, setText] = useState('');
  const [found, setFound] = useState<Reservation | null>(null);
  const id = useId();
  const n = Number(text);
  const valid = Number.isInteger(n) && n > 0;
  if (!crew) return null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    setFound(null);
    const r = await run((ctx) => getReservation(ctx, n), { reload: false });
    if (r) setFound(r);
  };

  return (
    <form className="lookup" onSubmit={submit} data-tour="lookup">
      <p className="eyebrow">FIND A BOOKING · GET /reservations/&#123;id&#125;</p>
      <div className="search-row">
        <div className="field">
          <label htmlFor={id}>Reservation number</label>
          <input id={id} inputMode="numeric" value={text} onChange={(e) => setText(e.target.value.replace(/\D/g, ''))} placeholder="e.g. 3" />
        </div>
        <button className="btn primary" type="submit" disabled={busy || !valid}>{busy ? 'LOOKING…' : 'FIND'}</button>
      </div>
      <p className="muted lookup-note">
        {crew.ctx.session.role === 'CUSTOMER'
          ? "Try a number that isn't yours: the API answers 404, the same as for a number that doesn't exist."
          : 'Staff can open any reservation.'}
      </p>
      {valid && <RequestPreview base={crew.ctx.base} method="GET" path={`/reservations/${n}`} session={crew.ctx.session} open={false} />}
      {error && <p className="desk-error" role="alert">{error}</p>}
      {found && <BoardingPass reservation={found} />}
      {exchange && <ExchangeView exchange={exchange} role={crew.ctx.session.role} compact />}
    </form>
  );
}
