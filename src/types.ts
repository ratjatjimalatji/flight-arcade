// Mirrors the JPA entities in flightservices (com.bharath.flightreservation.entities).
// Spring Boot serialises LocalDate as "yyyy-MM-dd" and LocalDateTime as "yyyy-MM-ddTHH:mm:ss".

/** GET /flights  →  Flight[] */
export interface Flight {
  id: number;
  flightNumber: string;
  operatingAirlines: string;
  departureCity: string;
  arrivalCity: string;
  dateOfDeparture: string;
  estimatedDepartureTime: string | null;
}

/** GET /passengers  →  Passenger[] */
export interface Passenger {
  id: number;
  firstName: string;
  lastName: string;
  middleName: string | null;
  email: string | null;
  phone: string | null;
}

/** GET /reservations  →  Reservation[] (flight and passenger are nested, eager-loaded) */
export interface Reservation {
  id: number;
  checkedIn: boolean | null;
  numberOfBags: number | null;
  passenger: Passenger | null;
  flight: Flight | null;
}

export interface AirportData {
  flights: Flight[];
  passengers: Passenger[];
  reservations: Reservation[];
}

export interface ApiLogEntry {
  id: number;
  method: string;
  path: string;
  status: number | 'ERR';
  ms: number;
  at: Date;
  /** Sent with an Authorization: Bearer token. */
  authed: boolean;
  /** What went out and what came back, for the request inspector. Secrets are masked. */
  exchange: Exchange;
}

/** One HTTP round trip as the inspector shows it. Passwords and tokens are masked before they get here. */
export interface Exchange {
  request: {
    method: string;
    url: string;
    headers: Record<string, string>;
    body: unknown;
  };
  /** null when the request never got an answer (server down, CORS, wrong address). */
  response: {
    status: number;
    statusText: string;
    /** Parsed JSON, the raw text if it wasn't JSON, or null for an empty body (e.g. 204, or Spring Security's 401/403). */
    body: unknown;
  } | null;
}

/** GET /actuator/health */
export interface Health {
  status: string;
}

/** Each role can do everything the roles before it can (CUSTOMER < AGENT < ADMIN). */
export type Role = 'CUSTOMER' | 'AGENT' | 'ADMIN';

const RANK: Record<Role, number> = { CUSTOMER: 1, AGENT: 2, ADMIN: 3 };

/** True when `session` (null = guest) has at least role `min`. Mirrors the API's role hierarchy. */
export function hasRole(session: Session | null, min: Role): boolean {
  return session != null && RANK[session.role] >= RANK[min];
}

/** POST /auth/login  →  TokenResponse */
export interface TokenResponse {
  accessToken: string;
  tokenType: string;
  /** Seconds until the token stops working. */
  expiresIn: number;
  username: string;
  role: Role;
}

/** The logged-in user as the frontend keeps it: the "boarding pass". */
export interface Session {
  token: string;
  username: string;
  role: Role;
  /** Epoch milliseconds. */
  expiresAt: number;
}
