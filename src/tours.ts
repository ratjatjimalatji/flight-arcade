import type { Role } from './types';

export type View = 'apron' | 'trips' | 'terminal' | 'tower';

export interface TourStep {
  /** data-tour value of the element to point at. Missing or not on screen = a centred card. */
  target?: string;
  title: string;
  body: string;
  /** Switch to this area before showing the step. */
  view?: View;
  /** The endpoint this step is about, shown as a label. */
  api?: string;
}

export interface Tour {
  id: TourId;
  title: string;
  /** Who it's for: null = everyone, including guests. */
  role: Role | null;
  steps: TourStep[];
}

export type TourId = 'guest' | 'jwt' | 'customer' | 'agent' | 'admin';

/**
 * Walkthroughs, one per role, written against flightservices feature/13-jwt-login.
 * Each role can do everything the roles before it can (CUSTOMER < AGENT < ADMIN).
 */
export const TOURS: Tour[] = [
  {
    id: 'guest',
    title: 'First flight: how this app talks to the API',
    role: null,
    steps: [
      {
        title: 'Ground control for flightservices',
        body: 'Every plane, passenger and bag on screen comes from the Spring Boot API. Nothing is made up: if the API is off, the screen says so.',
      },
      {
        target: 'api-bar',
        title: 'Where the API lives',
        body: 'Paste your EC2 address here with :8080/flightservices on the end. The health light calls the public GET /actuator/health.',
        api: 'GET /actuator/health',
      },
      {
        target: 'search',
        view: 'apron',
        title: 'Departures board',
        body: 'Flight search is public. The API needs from, to AND date, or it answers 400. Press "Send anyway" with one field empty to see that error.',
        api: 'GET /flights?from&to&departureDate',
      },
      {
        target: 'apron',
        view: 'apron',
        title: 'The apron',
        body: 'One plane per flight from GET /flights. The tail number is the flight id. Guests see flights only: bookings need a token.',
        api: 'GET /flights',
      },
      {
        target: 'signs',
        title: 'Areas by role',
        body: 'CUSTOMER books and checks in. AGENT also manages passengers and all bookings. ADMIN also manages flights and roles. Locked signs show what your role is missing.',
      },
      {
        target: 'desk',
        title: 'Log in to do more',
        body: 'The check-in desk sends your password once to POST /auth/login and gets a signed token back. New accounts are always CUSTOMER.',
        api: 'POST /auth/login · /auth/register',
      },
      {
        target: 'radio-log',
        title: 'See every request',
        body: 'Each call lands in the radio log. Press INSPECT or a line to see the JSON that went out and what came back, with what the status means.',
      },
    ],
  },
  {
    id: 'jwt',
    title: 'How the JWT login works',
    role: 'CUSTOMER',
    steps: [
      {
        title: '1 · Password once',
        body: 'POST /auth/login with {"username","password"}. The API checks the BCrypt hash and answers 200 with {accessToken, tokenType: "Bearer", expiresIn, username, role}. A wrong password, unknown user or disabled account all give the same 401.',
        api: 'POST /auth/login',
      },
      {
        target: 'jwt',
        title: '2 · The token',
        body: 'Press JWT to decode it. The payload holds sub (you), roles, iss and exp. It is readable by anyone but signed with the server’s secret, so it can’t be changed.',
      },
      {
        target: 'radio-log',
        title: '3 · Sent on every request',
        body: 'Calls with a 🔑 carried "Authorization: Bearer <token>". The API reads your role from the token: no session, no cookies, so no CSRF.',
      },
      {
        target: 'badge',
        title: '4 · It expires',
        body: 'The countdown is exp. After it, the API answers 401 and the desk reopens. A role change also waits for the next login, because the role is inside the token.',
      },
    ],
  },
  {
    id: 'customer',
    title: 'Customer: book, check in, bags',
    role: 'CUSTOMER',
    steps: [
      {
        target: 'book',
        view: 'apron',
        title: 'Book a seat',
        body: 'BOOK creates the passenger and the reservation in one call. The owner is taken from your token, never from the request body.',
        api: 'POST /reservations',
      },
      {
        target: 'trips-sign',
        title: 'My trips',
        body: 'GET /reservations returns only bookings you made. The server filters them by the username in your token.',
        api: 'GET /reservations',
      },
      {
        target: 'check-in',
        view: 'trips',
        title: 'Check in and bags',
        body: 'CHECK IN and the bag buttons send a partial update: only the field that changes, e.g. {"checkedIn": true}. Bags can’t go below 0 (400).',
        api: 'PUT /reservations/{id}',
      },
      {
        target: 'lookup',
        view: 'trips',
        title: 'Find a booking',
        body: 'Look a booking up by number. Someone else’s booking answers 404, the same as one that doesn’t exist, so nobody can map out other people’s bookings.',
        api: 'GET /reservations/{id}',
      },
    ],
  },
  {
    id: 'agent',
    title: 'Agent: passengers and all bookings',
    role: 'AGENT',
    steps: [
      {
        target: 'trips-sign',
        title: 'All bookings',
        body: 'Staff get every reservation from the same GET /reservations. Agents can also CANCEL a booking (customers get 403).',
        api: 'DELETE /reservations/{id}',
      },
      {
        target: 'terminal-sign',
        title: 'The terminal',
        body: 'GET /passengers is AGENT and up. A customer token gets 403 here.',
        api: 'GET /passengers',
      },
      {
        target: 'add-passenger',
        view: 'terminal',
        title: 'Add a passenger',
        body: 'Creates a passenger with no booking and no owner. Validation errors (e.g. "email Invalid email address") show under the field they belong to.',
        api: 'POST /passengers',
      },
      {
        target: 'hall',
        view: 'terminal',
        title: 'Edit a passenger',
        body: 'Open anyone and press EDIT DETAILS. PUT replaces the whole record, so the form always sends every field. Deleting a passenger is ADMIN only.',
        api: 'PUT /passengers/{id}',
      },
    ],
  },
  {
    id: 'admin',
    title: 'Admin: flights and roles',
    role: 'ADMIN',
    steps: [
      {
        target: 'new-aircraft',
        view: 'apron',
        title: 'The hangar',
        body: 'Add a flight here, or press EDIT on a plane. Writing to /flights is ADMIN only. Reading stays public.',
        api: 'POST /flights · PUT /flights/{id}',
      },
      {
        target: 'apron',
        view: 'apron',
        title: 'Scrapping a flight',
        body: 'DELETE /flights/{id} answers 409 while the flight still has bookings: "Flight 3 has reservations; delete them first".',
        api: 'DELETE /flights/{id}',
      },
      {
        target: 'roster',
        view: 'tower',
        title: 'Control tower',
        body: 'The user list never includes password hashes. Pick a role to send {"role": "AGENT"}. The user gets it at their next login.',
        api: 'GET /admin/users · PUT /admin/users/{username}/role',
      },
      {
        target: 'roster',
        view: 'tower',
        title: 'Your own row is locked',
        body: 'The API refuses to let an admin change their own role (403), so the last admin can’t lock everyone out.',
      },
    ],
  },
];

const SEEN_KEY = 'flight-arcade.toursSeen';

export function seenTours(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]'));
  } catch {
    return new Set();
  }
}

export function markSeen(id: TourId): void {
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify([...seenTours(), id]));
  } catch {
    /* storage unavailable: the offer just shows again next time */
  }
}
