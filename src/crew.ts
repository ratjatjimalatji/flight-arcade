import { createContext, useCallback, useContext, useState } from 'react';
import { ApiError, type ApiCtx, type Logger, type Method } from './api';
import { describe } from './errors';
import type { Exchange } from './types';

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
 * keeps the request/response pair so the form can show what was sent and what
 * came back, and reloads the data afterwards so every view shows the new state.
 */
export function useAction() {
  const crew = useCrew();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The raw error, for fieldErrors() to map a 400 onto the inputs. */
  const [failure, setFailure] = useState<unknown>(null);
  /** The last request this action sent and what came back (not the reload after it). */
  const [exchange, setExchange] = useState<Exchange | null>(null);

  const run = useCallback(
    async <T,>(fn: (ctx: ApiCtx) => Promise<T>, opts: { reload?: boolean } = {}): Promise<T | undefined> => {
      if (!crew) {
        setError('Log in at the check-in desk first.');
        return undefined;
      }
      setBusy(true);
      setError(null);
      setFailure(null);
      // Tap the logger: everything fn sends still reaches the radio log, and we keep the last one.
      let last: { method: string; path: string; exchange: Exchange } | null = null;
      const log: Logger = (entry) => {
        last = entry;
        crew.ctx.log(entry);
      };
      try {
        const result = await fn({ ...crew.ctx, log });
        setExchange(last ? (last as { exchange: Exchange }).exchange : null);
        if (opts.reload !== false) await crew.reload();
        return result;
      } catch (err) {
        const sent = last as { method: string; path: string; exchange: Exchange } | null;
        setExchange(sent?.exchange ?? null);
        if (err instanceof ApiError && err.status === 401) crew.onUnauthorized();
        setFailure(err);
        setError(describe(err, { role: crew.ctx.session.role, method: sent?.method as Method, path: sent?.path }));
        return undefined;
      } finally {
        setBusy(false);
      }
    },
    [crew],
  );

  return { run, busy, error, setError, failure, exchange, crew };
}
