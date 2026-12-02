import type {
  AirportData,
  ApiLogEntry,
  Flight,
  Passenger,
  Reservation,
  Role,
  Session,
  TokenResponse,
} from './types';
import { hasRole } from './types';

const STORAGE_KEY = 'flight-arcade.apiBase';
const SESSION_KEY = 'flight-arcade.session';

/**
 * Where the Spring Boot app lives. Includes the context path from
 * application.properties (server.servlet.context-path=/flightservices).
 *   Local:  http://localhost:8080/flightservices
 *   EC2:    http://ec2-1-2-3-4.eu-north-1.compute.amazonaws.com:8080/flightservices
 */
export const DEFAULT_API_BASE: string =
  import.meta.env.VITE_API_BASE ?? 'http://localhost:8080/flightservices';

export function loadApiBase(): string {
  try {
    return normaliseBase(localStorage.getItem(STORAGE_KEY) || DEFAULT_API_BASE);
  } catch {
    return normaliseBase(DEFAULT_API_BASE);
  }
}

export function saveApiBase(base: string): void {
  try {
    localStorage.setItem(STORAGE_KEY, base);
  } catch {
    /* storage unavailable: the value still applies for this visit */
  }
}

/**
 * The token lives in sessionStorage, not localStorage: it is gone when the tab
 * closes, and it is never shared with other tabs. An expired one is dropped.
 */
export function loadSession(): Session | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as Session;
    if (!s?.token || !s.username || !s.role || !(s.expiresAt > Date.now())) return null;
    return s;
  } catch {
    return null;
  }
}

export function saveSession(session: Session | null): void {
  try {
    if (session) sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    else sessionStorage.removeItem(SESSION_KEY);
  } catch {
    /* storage unavailable: the session still applies until reload */
  }
}

/**
 * The base must end at the context path (/flightservices). People often paste a
 * full endpoint URL such as .../flightservices/flights; the app then calls
 * /flights/flights, Spring tries to turn "flights" into the Long {id} of
 * GET /flights/{id}, and GlobalExceptionHandler answers 400 "Malformed request".
 * So strip any endpoint path (and query string) after the context path.
 */
export function normaliseBase(input: string): string {
  let base = input.trim().replace(/[?#].*$/, '').replace(/\/+$/, '');
  if (base && !/^https?:\/\//i.test(base)) base = `http://${base}`;
  const m = base.match(/^(.*?\/flightservices)(?:\/.*)?$/i);
  if (m) return m[1];
  // No context path given: drop a trailing endpoint name if there is one.
  return base.replace(/\/(flights|passengers|reservations|actuator|auth|admin)(\/.*)?$/i, '');
}

export class ApiError extends Error {
  status: number | null;
  /** The API's own explanation (GlobalExceptionHandler's `message`), when it sent one. */
  apiMessage: string | null;
  constructor(message: string, status: number | null, apiMessage: string | null = null) {
    super(message);
    this.status = status;
    this.apiMessage = apiMessage;
  }
}

export type Logger = (entry: Omit<ApiLogEntry, 'id' | 'at'>) => void;

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';

/**
 * One request to the API. Adds the bearer token when there is a session, sends
 * `body` as JSON, logs the call to the radio log, and turns non-2xx answers into
 * an ApiError carrying the status and the API's message.
 */
export async function request<T>(
  base: string,
  method: Method,
  path: string,
  log: Logger,
  opts: { session?: Session | null; body?: unknown } = {},
): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.session) headers.Authorization = `Bearer ${opts.session.token}`;
  const authed = Boolean(opts.session);

  const started = performance.now();
  let res: Response;
  try {
    res = await fetch(base + path, {
      method,
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
  } catch {
    log({ method, path, status: 'ERR', ms: Math.round(performance.now() - started), authed });
    throw new ApiError(
      `No answer from ${base}. Is the app running, and is port 8080 open in the EC2 security group?`,
      null,
    );
  }
  log({ method, path, status: res.status, ms: Math.round(performance.now() - started), authed });

  if (!res.ok) {
    // GlobalExceptionHandler returns { timestamp, status, error, message }
    let apiMessage: string | null = null;
    try {
      const body = await res.json();
      if (typeof body?.message === 'string') apiMessage = body.message;
    } catch {
      /* not JSON (Spring Security's own 401/403 answers have no body) */
    }
    let message = `${res.status}: ${apiMessage ?? res.statusText}`;
    if (res.status === 404 && !/\/flightservices$/i.test(base)) {
      message += '. The URL should end with /flightservices (the context path).';
    }
    throw new ApiError(`${method} ${base}${path} failed — ${message}`, res.status, apiMessage);
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

/**
 * Loads what this user is allowed to read, in parallel:
 *   guest     → /flights only (everything else is 401)
 *   CUSTOMER  → /flights + their own /reservations
 *   AGENT+    → /flights + all /reservations + /passengers
 */
export async function loadAirport(base: string, session: Session | null, log: Logger): Promise<AirportData> {
  const [flights, reservations, passengers] = await Promise.all([
    request<Flight[]>(base, 'GET', '/flights', log),
    session ? request<Reservation[]>(base, 'GET', '/reservations', log, { session }) : Promise.resolve([]),
    hasRole(session, 'AGENT')
      ? request<Passenger[]>(base, 'GET', '/passengers', log, { session })
      : Promise.resolve([]),
  ]);
  return { flights, reservations, passengers };
}

/** POST /auth/login: swaps a username and password for a token. */
export async function login(base: string, username: string, password: string, log: Logger): Promise<Session> {
  const t = await request<TokenResponse>(base, 'POST', '/auth/login', log, { body: { username, password } });
  return {
    token: t.accessToken,
    username: t.username,
    role: t.role,
    expiresAt: Date.now() + t.expiresIn * 1000,
  };
}

/** POST /auth/register: creates a CUSTOMER account. Log in afterwards. */
export async function register(base: string, username: string, password: string, log: Logger): Promise<void> {
  await request(base, 'POST', '/auth/register', log, { body: { username, password } });
}

// ---------------------------------------------------------------------------
// Writes. Each takes the session; the API decides what the role may do.

/** Body of POST /reservations. Creates the passenger and the reservation together. */
export interface BookingInput {
  flightId: number;
  passengerFirstName: string;
  passengerLastName: string;
  passengerEmail?: string;
  passengerPhone?: string;
}

/** Body of POST /flights and PUT /flights/{id} (PUT needs every field). */
export interface FlightInput {
  flightNumber: string;
  operatingAirlines: string;
  departureCity: string;
  arrivalCity: string;
  /** yyyy-MM-dd */
  dateOfDeparture: string;
  /** yyyy-MM-ddTHH:mm:ss, or null */
  estimatedDepartureTime: string | null;
}

/** GET /admin/users  →  UserSummary[] (never includes the password hash) */
export interface UserSummary {
  id: number;
  username: string;
  role: Role;
}

type Ctx = { base: string; session: Session; log: Logger };

export const bookSeat = ({ base, session, log }: Ctx, body: BookingInput) =>
  request<Reservation>(base, 'POST', '/reservations', log, { session, body });

/** Partial update: send only what changes. */
export const updateReservation = (
  { base, session, log }: Ctx,
  id: number,
  body: { checkedIn?: boolean; numberOfBags?: number },
) => request<Reservation>(base, 'PUT', `/reservations/${id}`, log, { session, body });

export const cancelReservation = ({ base, session, log }: Ctx, id: number) =>
  request<void>(base, 'DELETE', `/reservations/${id}`, log, { session });

/** ADMIN. Also deletes the passenger's reservations. */
export const deletePassenger = ({ base, session, log }: Ctx, id: number) =>
  request<void>(base, 'DELETE', `/passengers/${id}`, log, { session });

/** ADMIN. Creates when `id` is null, otherwise replaces every field. */
export const saveFlight = ({ base, session, log }: Ctx, id: number | null, body: FlightInput) =>
  id == null
    ? request<Flight>(base, 'POST', '/flights', log, { session, body })
    : request<Flight>(base, 'PUT', `/flights/${id}`, log, { session, body });

/** ADMIN. 409 while the flight still has reservations. */
export const deleteFlight = ({ base, session, log }: Ctx, id: number) =>
  request<void>(base, 'DELETE', `/flights/${id}`, log, { session });

export const listUsers = ({ base, session, log }: Ctx) =>
  request<UserSummary[]>(base, 'GET', '/admin/users', log, { session });

/** ADMIN, not on yourself. The user gets the new role at their next login. */
export const changeRole = ({ base, session, log }: Ctx, username: string, role: Role) =>
  request<UserSummary>(base, 'PUT', `/admin/users/${encodeURIComponent(username)}/role`, log, {
    session,
    body: { role },
  });

export type { Ctx as ApiCtx };
