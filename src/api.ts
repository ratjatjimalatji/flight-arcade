import type {
  AirportData,
  ApiLogEntry,
  Exchange,
  Flight,
  Health,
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
  // ?api=<base> (used by scripts/start-flight.ps1) wins over the remembered address,
  // so a new EC2 IP takes effect without retyping it. It is then removed from the URL.
  try {
    const url = new URL(window.location.href);
    const fromUrl = url.searchParams.get('api');
    if (fromUrl) {
      const base = normaliseBase(fromUrl);
      saveApiBase(base);
      url.searchParams.delete('api');
      window.history.replaceState(null, '', url.pathname + url.search + url.hash);
      return base;
    }
  } catch {
    /* fall through to the remembered address */
  }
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

export type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';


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
  const headers = requestHeaders(opts.session ?? null, opts.body !== undefined);
  const authed = Boolean(opts.session);
  const sent: Exchange['request'] = {
    method,
    url: base + path,
    headers: maskHeaders(headers),
    body: opts.body === undefined ? null : maskSecrets(opts.body),
  };

  const started = performance.now();
  const ms = () => Math.round(performance.now() - started);
  let res: Response;
  try {
    res = await fetch(base + path, {
      method,
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
  } catch {
    log({ method, path, status: 'ERR', ms: ms(), authed, exchange: { request: sent, response: null } });
    throw new ApiError(
      `No answer from ${base}. Is the app running, and is port 8080 open in the EC2 security group?`,
      null,
    );
  }

  // Read the body once, as text: it may be JSON, empty (204, Spring Security's 401/403) or plain text.
  const text = await res.text();
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }
  log({
    method,
    path,
    status: res.status,
    ms: ms(),
    authed,
    exchange: { request: sent, response: { status: res.status, statusText: res.statusText, body: maskSecrets(body) } },
  });

  if (!res.ok) {
    // GlobalExceptionHandler returns { timestamp, status, error, message }
    const apiMessage =
      body && typeof body === 'object' && typeof (body as { message?: unknown }).message === 'string'
        ? (body as { message: string }).message
        : null;
    let message = `${res.status}: ${apiMessage ?? res.statusText}`;
    if (res.status === 404 && !/\/flightservices$/i.test(base)) {
      message += '. The URL should end with /flightservices (the context path).';
    }
    throw new ApiError(`${method} ${base}${path} failed — ${message}`, res.status, apiMessage);
  }
  return body as T;
}

/** The headers a request will carry. Shared by request() and the "before you send" preview. */
export function requestHeaders(session: Session | null, hasBody: boolean): Record<string, string> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (hasBody) headers['Content-Type'] = 'application/json';
  if (session) headers.Authorization = `Bearer ${session.token}`;
  return headers;
}

/** "Bearer eyJhbGciOiJIUzI1NiJ9.eyJ…" → "Bearer eyJhbGciOi…Xk9q (JWT, 412 chars)": enough to recognise, not to reuse. */
export function maskToken(token: string): string {
  if (token.length <= 20) return '••••••';
  return `${token.slice(0, 10)}…${token.slice(-4)} (${token.split('.').length === 3 ? 'JWT, ' : ''}${token.length} chars)`;
}

export function maskHeaders(headers: Record<string, string>): Record<string, string> {
  const out = { ...headers };
  if (out.Authorization) out.Authorization = `Bearer ${maskToken(out.Authorization.replace(/^Bearer /, ''))}`;
  return out;
}

const SECRET_KEYS = new Set(['password', 'cardNumber', 'securityCode']);

/** Copies `value` with passwords, card details and tokens masked, so the inspector never displays them in full. */
export function maskSecrets(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(maskSecrets);
  if (!value || typeof value !== 'object') return value;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    if (SECRET_KEYS.has(k) && typeof v === 'string') out[k] = v ? '•'.repeat(Math.min(v.length, 12)) : v;
    else if (k === 'accessToken' && typeof v === 'string') out[k] = maskToken(v);
    else out[k] = maskSecrets(v);
  }
  return out;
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

// ---------------------------------------------------------------------------
// Endpoints added in flightservices feature/13-jwt-login (or not used by the UI before).

/** Public. GET /flights?from=JNB&to=CPT&departureDate=2026-12-05. The API wants all three, or none (400). */
export function searchPath(q: { from: string; to: string; departureDate: string }): string {
  const params = new URLSearchParams({ from: q.from, to: q.to, departureDate: q.departureDate });
  return `/flights?${params}`;
}
export const searchFlights = (base: string, log: Logger, q: { from: string; to: string; departureDate: string }) =>
  request<Flight[]>(base, 'GET', searchPath(q), log);

/** Public. Spring Boot Actuator: {"status":"UP"} when the app and its database answer. */
export const health = (base: string, log: Logger) => request<Health>(base, 'GET', '/actuator/health', log);

/** Body of POST /passengers and PUT /passengers/{id} (PUT replaces every field). */
export interface PassengerInput {
  firstName: string;
  middleName: string | null;
  lastName: string;
  email: string | null;
  phone: string | null;
}

/** AGENT. A passenger without a booking (and without an owner: only POST /reservations sets one). */
export const createPassenger = ({ base, session, log }: Ctx, body: PassengerInput) =>
  request<Passenger>(base, 'POST', '/passengers', log, { session, body });

/** AGENT. Replaces every field: send the unchanged ones too, or they become null. */
export const updatePassenger = ({ base, session, log }: Ctx, id: number, body: PassengerInput) =>
  request<Passenger>(base, 'PUT', `/passengers/${id}`, log, { session, body });

/**
 * CUSTOMER and up. Staff can open any reservation; a customer only their own.
 * Someone else's reservation answers 404, exactly like one that doesn't exist.
 */
export const getReservation = ({ base, session, log }: Ctx, id: number) =>
  request<Reservation>(base, 'GET', `/reservations/${id}`, log, { session });

export type { Ctx as ApiCtx };
