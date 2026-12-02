import { useCallback, useEffect, useState } from 'react';
import { changeRole, listUsers, type UserSummary } from '../api';
import { useAction } from '../crew';
import { PersonSprite } from '../sprites';
import { lookFor } from '../look';
import type { Role } from '../types';

const ROLES: Role[] = ['CUSTOMER', 'AGENT', 'ADMIN'];

/** ADMIN control tower: GET /admin/users and PUT /admin/users/{username}/role. */
export function Tower() {
  const { run, busy, error, crew } = useAction();
  const [users, setUsers] = useState<UserSummary[] | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const me = crew?.ctx.session.username;

  const load = useCallback(async () => {
    const list = await run((ctx) => listUsers(ctx), { reload: false });
    if (list) setUsers([...list].sort((a, b) => a.id - b.id));
  }, [run]);

  useEffect(() => {
    load();
  }, [load]);

  const setRole = async (u: UserSummary, role: Role) => {
    setDone(null);
    const updated = await run((ctx) => changeRole(ctx, u.username, role), { reload: false });
    if (updated) {
      setUsers((list) => list?.map((x) => (x.username === updated.username ? updated : x)) ?? null);
      setDone(`${updated.username} is now ${updated.role}. They get it the next time they log in.`);
    }
  };

  return (
    <section className="tower" aria-labelledby="tower-title">
      <div className="view-head">
        <h2 id="tower-title">CONTROL TOWER</h2>
        <p className="muted">
          Crew roster from <code>GET /admin/users</code>. Changing a role sends{' '}
          <code>PUT /admin/users/&#123;username&#125;/role</code>.
        </p>
        <button className="btn ghost" onClick={load} disabled={busy}>Refresh roster</button>
      </div>

      {done && <p className="toast" role="status">✔ {done}</p>}
      {error && <p className="desk-error" role="alert">{error}</p>}

      {users == null ? (
        !error && <p className="blink">CALLING THE ROSTER…</p>
      ) : (
        <div className="scroll">
          <table className="pax-table roster">
            <caption className="sr-only">Users and their roles</caption>
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">Crew member</th>
                <th scope="col">Role</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td>{u.id}</td>
                  <td>
                    <span className="roster-who">
                      <PersonSprite look={lookFor(u.id * 131)} scale={2} />
                      {u.username}
                      {u.username === me && <span className="you">YOU</span>}
                    </span>
                  </td>
                  <td>
                    {u.username === me ? (
                      <span className="roster-locked">
                        <span className={`role role-${u.role}`}>{u.role}</span>
                        <span className="muted">Locked: the API won't let you change your own role.</span>
                      </span>
                    ) : (
                      <select
                        aria-label={`Role for ${u.username}`}
                        value={u.role}
                        disabled={busy}
                        onChange={(e) => setRole(u, e.target.value as Role)}
                      >
                        {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                      </select>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
