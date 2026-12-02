import { createContext, useCallback, useContext, useState } from 'react';
import { ApiError, type ApiCtx } from './api';

/** What every write needs: who is logged in, how to reload, and what to do on a 401. */
export interface Crew {
  ctx: ApiCtx;
  /** Reload the airport data in the background (no loading screen). */
  reload: () => Promise<void>;
  /** Token rejected: log out and reopen the check-in desk. */
  onUnauthorized: () => void;
}

/** Null when nobody is logged in (or on sample data, which can't be changed). */
export const CrewContext = createContext<Crew | null>(null);

export function useCrew(): Crew | null {
  return useContext(CrewContext);
}

/**
 * Runs one write: tracks busy, turns API errors into a sentence for the screen,
 * and reloads the data afterwards so every view shows the new state.
 */
export function useAction() {
  const crew = useCrew();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(
    async <T,>(fn: (ctx: ApiCtx) => Promise<T>, opts: { reload?: boolean } = {}): Promise<T | undefined> => {
      if (!crew) {
        setError('Log in at the check-in desk first.');
        return undefined;
      }
      setBusy(true);
      setError(null);
      try {
        const result = await fn(crew.ctx);
        if (opts.reload !== false) await crew.reload();
        return result;
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) crew.onUnauthorized();
        setError(describe(err, crew.ctx.session.role));
        return undefined;
      } finally {
        setBusy(false);
      }
    },
    [crew],
  );

  return { run, busy, error, setError, crew };
}

export function describe(err: unknown, role?: string): string {
  if (!(err instanceof ApiError)) return err instanceof Error ? err.message : String(err);
  switch (err.status) {
    case null:
      return err.message;
    case 401:
      return 'Your boarding pass expired. Log in again.';
    case 403:
      return `Crew only: a ${role ?? 'guest'} pass can't do this. If an admin just changed your role, log out and back in.`;
    case 404:
      return err.apiMessage ?? 'Not found. Someone may have removed it; the data has been refreshed.';
    case 500:
      return 'The API failed (500). Check the server log on EC2.';
    default:
      return err.apiMessage ?? err.message;
  }
}
