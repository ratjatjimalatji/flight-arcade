import { useEffect, useState } from 'react';
import type { Session } from '../types';
import { PersonSprite } from '../sprites';
import { lookFor } from '../look';
import { Modal } from './Modal';
import { TokenCard } from './TokenCard';

const WARN_MS = 5 * 60 * 1000;

/** The logged-in user's lanyard: name, role and how long the token has left. */
export function CrewBadge({ session, onLogout, onExpired }: {
  session: Session;
  onLogout: () => void;
  onExpired: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  const [showToken, setShowToken] = useState(false);
  const left = session.expiresAt - now;

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (left <= 0) onExpired();
  }, [left, onExpired]);

  const mins = Math.max(0, Math.floor(left / 60000));
  const secs = Math.max(0, Math.floor((left % 60000) / 1000));

  return (
    <div className="badge" data-tour="badge">
      <PersonSprite look={lookFor(seed(session.username))} scale={2} />
      <div className="badge-who">
        <span className="badge-name">{session.username}</span>
        <span className={`role role-${session.role}`}>{session.role}</span>
      </div>
      <span className={`badge-timer${left < WARN_MS ? ' low' : ''}`} title="Time until you need to log in again">
        <span className="sr-only">Boarding pass valid for </span>
        {mins}:{String(secs).padStart(2, '0')}
      </span>
      <button className="badge-jwt" onClick={() => setShowToken(true)} data-tour="jwt">
        JWT <span className="sr-only">: show what your token contains</span>
      </button>
      <button className="badge-out" onClick={onLogout}>LOG OUT</button>
      <Modal open={showToken} onClose={() => setShowToken(false)} labelledBy="token-title">
        <TokenCard session={session} />
      </Modal>
    </div>
  );
}

/** Stable number from a username so each user keeps the same pixel look. */
function seed(name: string): number {
  let h = 7;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return Math.abs(h) + 1000;
}
