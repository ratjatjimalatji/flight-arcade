import { ApiError, type Method } from './api';
import type { Role } from './types';

/**
 * The lowest role each endpoint needs, copied from SecurityConfig (flightservices
 * feature/13-jwt-login) plus the @PreAuthorize rules on the controllers.
 * null = public. Used to explain a 403 and to label the request preview.
 */
export function requiredRole(method: string, path: string): Role | null {
  const p = path.replace(/\?.*$/, '');
  if (p === '/actuator/health') return null;
  if (method === 'GET' && /^\/flights(\/\d+)?$/.test(p)) return null;
  if (method === 'POST' && (p === '/auth/register' || p === '/auth/login')) return null;
  if (p.startsWith('/flights') || p.startsWith('/admin')) return 'ADMIN';
  if (method === 'DELETE' && p.startsWith('/passengers')) return 'ADMIN'; // @PreAuthorize on deletePassenger
  if (p.startsWith('/passengers')) return 'AGENT';
  if (method === 'DELETE' && p.startsWith('/reservations')) return 'AGENT';
  return 'CUSTOMER';
}

export interface Explained {
  /** One line for the screen. */
  text: string;
  /** What to do about it, when there is something to do. */
  fix?: string;
}

/**
 * Turns any error from request() into words. `role` is who is logged in (undefined = guest),
 * `method`/`path` say which call failed, so a 403 can name the role it needed.
 */
export function explain(err: unknown, ctx: { role?: Role; method?: Method; path?: string } = {}): Explained {
  if (!(err instanceof ApiError)) return { text: err instanceof Error ? err.message : String(err) };
  const api = err.apiMessage;
  switch (err.status) {
    case null:
      return {
        text: 'No answer from the API.',
        fix: 'Check the API base URL, that the app is running, and that port 8080 is open in the EC2 security group.',
      };
    case 400:
      // Partial search: FlightRestController throws ResponseStatusException, and Spring's
      // /error page answers without a message, so say what it would have said.
      if (!api && ctx.path?.startsWith('/flights?')) {
        return { text: 'The API rejected the search (400).', fix: 'It needs all of: from, to and departureDate (yyyy-MM-dd).' };
      }
      if (api?.startsWith('Malformed request')) {
        return { text: 'The API could not read the request (400).', fix: 'A date or number is in the wrong format.' };
      }
      return { text: `The API rejected the data (400): ${api ?? 'validation failed'}.`, fix: 'Fix the marked fields and send again.' };
    case 401:
      if (ctx.path === '/auth/login') return { text: 'Invalid username or password (401).' };
      return {
        text: 'Your token was rejected (401): it expired or is no longer valid.',
        fix: 'Log in again at the check-in desk.',
      };
    case 403: {
      if (ctx.path?.startsWith('/admin/users/')) {
        return { text: "You can't change your own role (403).", fix: 'Another admin has to do it, so there is always at least one admin.' };
      }
      const needed = ctx.method && ctx.path ? requiredRole(ctx.method, ctx.path) : null;
      return {
        text: `Your ${ctx.role ?? 'guest'} pass isn't allowed to do this (403)${needed ? `: it needs ${needed}` : ''}.`,
        fix: 'If an admin just changed your role, log out and back in: the role is written into the token at login.',
      };
    }
    case 404:
      if (ctx.path?.startsWith('/reservations/')) {
        return {
          text: `${api ?? 'Reservation not found'} (404).`,
          fix:
            ctx.role === 'CUSTOMER'
              ? "Customers only see their own bookings. Someone else's booking also answers 404, so ids can't be guessed."
              : 'It may have been cancelled.',
        };
      }
      return { text: `${api ?? 'Not found'} (404).`, fix: 'Someone may have removed it. The data has been refreshed.' };
    case 409:
      return { text: `${api ?? 'Conflict with existing data'} (409).` };
    case 500:
      return {
        text: 'The API failed (500).',
        fix: 'Check the server log on EC2. A phone over 10 characters or an email over 50 in a booking causes this.',
      };
    default:
      return { text: api ?? err.message };
  }
}

/** explain() as one sentence, for places with room for only one line. */
export function describe(err: unknown, ctx: Parameters<typeof explain>[1] = {}): string {
  const e = explain(err, ctx);
  return e.fix ? `${e.text} ${e.fix}` : e.text;
}

/**
 * A 400 from validation lists the failures as "field message; field message", e.g.
 * "passengerEmail must be a well-formed email address; phone size must be between 0 and 10".
 * Split it back into per-field messages so each shows under its own input.
 * `aliases` maps API field names to form field names when they differ.
 */
export function fieldErrors(err: unknown, aliases: Record<string, string> = {}): Record<string, string> {
  const out: Record<string, string> = {};
  if (!(err instanceof ApiError) || err.status !== 400 || !err.apiMessage) return out;
  for (const part of err.apiMessage.split(';')) {
    const m = part.trim().match(/^(\w+) (.+)$/);
    if (m) out[aliases[m[1]] ?? m[1]] = `API: ${m[2]}`;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Client checks that match the backend, so most mistakes never leave the browser.

/** The same pattern as @Email(regexp = …) on Passenger.email (message "Invalid email address"). */
export const PASSENGER_EMAIL =
  /^[A-Za-z0-9_%+-]+(?:\.[A-Za-z0-9_%+-]+)*@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}$/;

/** RegisterRequest: 3–50 characters, letters, digits, '.', '_' and '-'. */
export function usernameProblem(u: string): string | null {
  if (u.length < 3 || u.length > 50) return 'Use 3 to 50 characters.';
  if (!/^[A-Za-z0-9._-]+$/.test(u)) return "Only letters, digits, '.', '_' and '-'.";
  return null;
}

/** RegisterRequest: 8–72 characters, and AuthController also rejects more than 72 bytes (BCrypt's limit). */
export function passwordProblem(p: string): string | null {
  if (p.length < 8) return 'Use at least 8 characters.';
  if (new TextEncoder().encode(p).length > 72) return 'Too long: BCrypt only uses the first 72 bytes (accented letters and emoji count as 2–4).';
  return null;
}

/** Puts the cursor on the first input that has an error, so keyboard users land on it. */
export function focusFirstError(form: HTMLFormElement | null) {
  form?.querySelector<HTMLInputElement>('[aria-invalid="true"]')?.focus();
}
