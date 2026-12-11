import type { AirportData, Session } from '../types';
import { hasRole } from '../types';
import { BoardingPass } from '../components/BoardingPass';
import { ReservationLookup } from '../components/ReservationLookup';

/**
 * GET /reservations as boarding passes. Customers get only their own from the
 * API; staff get everyone's, so the same screen becomes the bookings desk.
 */
export function Trips({ data, session, onBrowse }: { data: AirportData; session: Session; onBrowse: () => void }) {
  const staff = hasRole(session, 'AGENT');
  const passes = [...data.reservations].sort(
    (a, b) =>
      (a.flight?.estimatedDepartureTime ?? a.flight?.dateOfDeparture ?? '').localeCompare(
        b.flight?.estimatedDepartureTime ?? b.flight?.dateOfDeparture ?? '',
      ) || a.id - b.id,
  );
  const waiting = passes.filter((r) => !r.checkedIn).length;

  return (
    <section className="trips" aria-labelledby="trips-title">
      <div className="view-head">
        <h2 id="trips-title">{staff ? 'ALL BOOKINGS' : 'MY TRIPS'}</h2>
        <p className="muted">
          {passes.length} reservation{passes.length === 1 ? '' : 's'} from <code>GET /reservations</code>
          {staff ? ' (staff see everyone’s)' : ' (only the ones you booked)'}.{' '}
          {waiting > 0 && <span className="warn">{waiting} not checked in yet.</span>}
        </p>
      </div>

      <ReservationLookup />

      {passes.length === 0 ? (
        <div className="empty-apron">
          <p className="screen-title">NO TRIPS YET</p>
          <p>Pick a plane on the apron and press BOOK. Your boarding pass shows up here.</p>
          <button className="btn primary" onClick={onBrowse}>TO THE APRON</button>
        </div>
      ) : (
        <ul className="pass-list">
          {passes.map((r) => (
            <li key={r.id}><BoardingPass reservation={r} /></li>
          ))}
        </ul>
      )}
    </section>
  );
}
