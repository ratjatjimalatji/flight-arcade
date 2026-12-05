import { useState } from 'react';
import { cancelReservation, updateReservation } from '../api';
import { useAction } from '../crew';
import { BagSprite } from '../sprites';
import { bagColor, formatTime, fullName, liveryFor } from '../look';
import { hasRole, type Reservation } from '../types';
import { ExchangeView } from './HttpView';

const MAX_BAGS = 9;

/**
 * One reservation as a paper boarding pass. The stub holds check-in, the bag
 * stepper sends PUT /reservations/{id} with only the changed field, and staff
 * get a cancel button with an in-place confirmation.
 */
export function BoardingPass({ reservation: r, readOnly = false }: { reservation: Reservation; readOnly?: boolean }) {
  const { run, busy, error, exchange, crew } = useAction();
  const [confirming, setConfirming] = useState(false);
  const f = r.flight;
  const p = r.passenger;
  const bags = r.numberOfBags ?? 0;
  const canEdit = !readOnly && crew != null;
  const canCancel = canEdit && hasRole(crew.ctx.session, 'AGENT');
  const livery = f ? liveryFor(f.operatingAirlines) : '#555';

  const setBags = (n: number) => run((ctx) => updateReservation(ctx, r.id, { numberOfBags: n }));

  return (
    <article className="pass" aria-label={`Boarding pass, reservation ${r.id}`}>
      <div className="pass-main">
        <div className="pass-top" style={{ background: livery }}>
          <span>{f ? `${f.operatingAirlines} · ${f.flightNumber}` : 'NO FLIGHT'}</span>
          <span>RES #{r.id}</span>
        </div>
        <p className="pass-route">
          {f?.departureCity ?? '???'} <span aria-hidden="true">✈</span>
          <span className="sr-only">to</span> {f?.arrivalCity ?? '???'}
        </p>
        <dl className="pass-kv">
          <div><dt>Passenger</dt><dd title={p ? fullName(p) : ''}>{p ? fullName(p) : '—'}</dd></div>
          <div><dt>Date</dt><dd>{f?.dateOfDeparture ?? '—'}</dd></div>
          <div><dt>ETD</dt><dd>{f ? formatTime(f.estimatedDepartureTime) : '—'}</dd></div>
        </dl>
        <div className="pass-bags">
          <span id={`bags-${r.id}`}>Bags</span>
          {canEdit ? (
            <div className="step" role="group" aria-labelledby={`bags-${r.id}`}>
              <button aria-label="One bag less" disabled={busy || bags <= 0} onClick={() => setBags(bags - 1)}>−</button>
              <span aria-live="polite">{bags}</span>
              <button aria-label="One bag more" disabled={busy || bags >= MAX_BAGS} onClick={() => setBags(bags + 1)}>+</button>
            </div>
          ) : (
            <span className="step-ro">{bags}</span>
          )}
          <span className="bag-row" aria-hidden="true">
            {Array.from({ length: bags }, (_, i) => (
              <BagSprite key={i} color={bagColor(p?.id ?? r.id, i)} scale={3} />
            ))}
          </span>
        </div>
        {error && <p className="pass-error" role="alert">{error}</p>}
        {error && exchange && <ExchangeView exchange={exchange} role={crew?.ctx.session.role} compact />}
        {confirming && (
          <div className="confirm" role="alertdialog" aria-label={`Cancel reservation ${r.id}?`}>
            <b>CANCEL RESERVATION #{r.id}?</b>
            <span>
              {p ? fullName(p) : 'This passenger'} comes off {f?.flightNumber ?? 'the flight'}. This can't be undone.
            </span>
            <div className="row">
              <button className="btn danger" disabled={busy} onClick={() => run((ctx) => cancelReservation(ctx, r.id))}>
                CANCEL IT
              </button>
              <button className="btn" onClick={() => setConfirming(false)}>Keep</button>
            </div>
          </div>
        )}
      </div>
      <div className="stub">
        {r.checkedIn ? (
          <span className="stamp">CHECKED IN</span>
        ) : canEdit ? (
          <button className="mini go" data-tour="check-in" disabled={busy} onClick={() => run((ctx) => updateReservation(ctx, r.id, { checkedIn: true }))}>
            CHECK IN
          </button>
        ) : (
          <span className="stub-note">NOT CHECKED IN</span>
        )}
        <span className="barcode" aria-hidden="true" />
        {canCancel && !confirming && (
          <button className="mini danger" onClick={() => setConfirming(true)}>CANCEL</button>
        )}
      </div>
    </article>
  );
}
