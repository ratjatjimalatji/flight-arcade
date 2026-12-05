// Tiny stand-in for the Spring Boot app, for working on the UI without EC2.
// Serves the same South African sample rows as src/sampleData.ts:  npm run mock
//
// Behaves like flightservices feature/13-jwt-login: /auth/register + /auth/login
// return a signed HS256 JWT (sub, roles, iss, iat, exp), and the same role rules
// apply (CUSTOMER < AGENT < ADMIN). Also: flight search, passenger create/edit,
// GET /reservations/{id} ownership (404) and GET /actuator/health.
// Demo accounts, all with the password "password123":
//   naledi (ADMIN)   thabo (AGENT)   lerato (CUSTOMER, owns reservation 2)
// Tokens last MOCK_TOKEN_TTL seconds (default 3600), so expiry is easy to try.
import http from 'node:http';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const flights = [
  [1, 'SA301', 'SAA', 'JNB', 'CPT', '2026-12-05', '06:00:00'],
  [2, 'SA303', 'SAA', 'JNB', 'CPT', '2026-12-05', '08:00:00'],
  [3, 'SA541', 'SAA', 'JNB', 'DUR', '2026-12-05', '09:30:00'],
  [4, 'FA211', 'FlySafair', 'JNB', 'CPT', '2026-12-05', '07:15:00'],
  [5, '4Z851', 'Airlink', 'CPT', 'PLZ', '2026-12-05', '10:45:00'],
  [6, '4Z853', 'Airlink', 'CPT', 'GRJ', '2026-12-05', '12:20:00'],
  [7, 'FA451', 'FlySafair', 'CPT', 'DUR', '2026-12-06', '06:40:00'],
  [8, 'FA562', 'FlySafair', 'DUR', 'JNB', '2026-12-06', '08:10:00'],
  [9, '5Z702', 'CemAir', 'JNB', 'BFN', '2026-12-06', '09:50:00'],
  [10, '4Z162', 'Airlink', 'JNB', 'ELS', '2026-12-06', '11:05:00'],
].map(([id, flightNumber, operatingAirlines, departureCity, arrivalCity, d, t]) => ({
  id, flightNumber, operatingAirlines, departureCity, arrivalCity,
  dateOfDeparture: d, estimatedDepartureTime: `${d}T${t}`,
}));

const passengers = [
  [1, 'Sipho', 'Dlamini', 'Bongani', 'sipho.dlamini@example.com', '0825550101'],
  [2, 'Lerato', 'Mokoena', null, 'lerato.mokoena@example.com', '0835550102'],
  [3, 'Pieter', 'van der Merwe', 'Johannes', 'pieter.vdm@example.com', '0715550103'],
  [4, 'Naledi', 'Khumalo', null, 'naledi.khumalo@example.com', '0725550104'],
  [5, 'Thabo', 'Nkosi', 'Sipho', 'thabo.nkosi@example.com', '0845550105'],
  [6, 'Ayesha', 'Patel', 'Zahra', 'ayesha.patel@example.com', '0615550106'],
].map(([id, firstName, lastName, middleName, email, phone]) => ({ id, firstName, lastName, middleName, email, phone }));

const reservations = [
  [1, true, 2, 1, 1], [2, false, 0, 2, 1], [3, true, 1, 3, 4],
  [4, false, 0, 4, 5], [5, true, 3, 5, 8], [6, false, 1, 6, 10],
].map(([id, checkedIn, numberOfBags, pid, fid]) => ({
  id, checkedIn, numberOfBags,
  passenger: passengers.find((p) => p.id === pid),
  flight: flights.find((f) => f.id === fid),
}));

const routes = { '/flights': flights, '/passengers': passengers, '/reservations': reservations };
const PORT = Number(process.env.PORT ?? 8080);
const TOKEN_TTL = Number(process.env.MOCK_TOKEN_TTL ?? 3600);

// In memory only: restarting the mock forgets registrations and logins.
const users = new Map([
  ['naledi', { id: 1, username: 'naledi', password: 'password123', role: 'ADMIN' }],
  ['thabo', { id: 2, username: 'thabo', password: 'password123', role: 'AGENT' }],
  ['lerato', { id: 3, username: 'lerato', password: 'password123', role: 'CUSTOMER' }],
]);
// Which account booked each passenger. In flightdb.sql the samples belong to no one;
// here lerato owns her own booking so the CUSTOMER view has something to show.
const passengerOwner = new Map([[2, 'lerato']]);
// HS256 like JwtConfig. A fresh random secret per run: restarting the mock invalidates every token.
const SECRET = randomBytes(32);
const ISSUER = 'flightservices';
const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
const sign = (data) => createHmac('sha256', SECRET).update(data).digest('base64url');

function issueToken(user) {
  const now = Math.floor(Date.now() / 1000);
  const head = b64({ alg: 'HS256' });
  const body = b64({ iss: ISSUER, sub: user.username, iat: now, exp: now + TOKEN_TTL, roles: [user.role] });
  return `${head}.${body}.${sign(`${head}.${body}`)}`;
}

/** Signature, expiry and issuer, like NimbusJwtDecoder with the default validators. null = reject (401). */
function readToken(token) {
  const [head, body, sig] = String(token).split('.');
  if (!head || !body || !sig) return null;
  const want = Buffer.from(sign(`${head}.${body}`));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const c = JSON.parse(Buffer.from(body, 'base64url').toString());
    if (c.iss !== ISSUER || !(c.exp * 1000 > Date.now())) return null;
    return { username: c.sub, role: c.roles?.[0] };
  } catch {
    return null;
  }
}

/** Passenger entity rules: names @NotBlank @Size(max=256), email regex, phone @Size(max=10). */
const PASSENGER_EMAIL = /^[A-Za-z0-9_%+-]+(?:\.[A-Za-z0-9_%+-]+)*@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}$/;
function passengerErrors(b) {
  const errs = [];
  for (const k of ['firstName', 'lastName']) {
    const v = String(b[k] ?? '').trim();
    if (!v) errs.push(`${k} must not be blank`);
    else if (v.length > 256) errs.push(`${k} size must be between 0 and 256`);
  }
  if (b.middleName && String(b.middleName).length > 256) errs.push('middleName size must be between 0 and 256');
  if (b.email && !PASSENGER_EMAIL.test(b.email)) errs.push('email Invalid email address');
  if (b.email && String(b.email).length > 50) errs.push('email size must be between 0 and 50');
  if (b.phone && String(b.phone).length > 10) errs.push('phone size must be between 0 and 10');
  return errs.length ? errs.join('; ') : null;
}
const pickPassenger = (b) => ({
  firstName: String(b.firstName).trim(), lastName: String(b.lastName).trim(),
  middleName: b.middleName || null, email: b.email || null, phone: b.phone || null,
});
const RANK = { CUSTOMER: 1, AGENT: 2, ADMIN: 3 };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** @NotBlank @Size(max = 20) on each text field, @NotNull on the date (Flight entity). */
function flightErrors(b) {
  const errs = [];
  for (const k of ['flightNumber', 'operatingAirlines', 'departureCity', 'arrivalCity']) {
    const v = String(b[k] ?? '').trim();
    if (!v) errs.push(`${k} must not be blank`);
    else if (v.length > 20) errs.push(`${k} size must be between 0 and 20`);
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(b.dateOfDeparture ?? ''))) errs.push('dateOfDeparture must not be null');
  return errs.length ? errs.join('; ') : null;
}

function pickFlight(b) {
  return {
    flightNumber: b.flightNumber.trim(), operatingAirlines: b.operatingAirlines.trim(),
    departureCity: b.departureCity.trim(), arrivalCity: b.arrivalCity.trim(),
    dateOfDeparture: b.dateOfDeparture, estimatedDepartureTime: b.estimatedDepartureTime ?? null,
  };
}

function readJson(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); } catch { resolve(null); }
    });
  });
}

/** Lowest role allowed, per SecurityConfig on develop. null = public. */
function needs(method, path) {
  if (method === 'GET' && path === '/actuator/health') return null;
  if (method === 'GET' && /^\/flights(\/\d+)?$/.test(path)) return null;
  if (path.startsWith('/flights') || path.startsWith('/admin')) return 'ADMIN';
  if (path.startsWith('/passengers')) return 'AGENT';
  if (method === 'DELETE' && path.startsWith('/reservations')) return 'AGENT';
  return 'CUSTOMER';
}

http.createServer(async (req, res) => {
  // like the single CORS policy in SecurityConfig, preflight included
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }

  const url = new URL(req.url, 'http://x');
  const path = url.pathname.replace(/^\/flightservices/, '');
  const send = (status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  const fail = (status, error, message) =>
    send(status, { timestamp: new Date().toISOString(), status, error, message });

  // ---- public auth endpoints ----
  if (req.method === 'POST' && path === '/auth/register') {
    const b = await readJson(req);
    if (!b) return fail(400, 'Bad Request', 'Malformed request: check the JSON body and parameter formats');
    const username = String(b.username ?? '').trim().toLowerCase();
    const password = String(b.password ?? '');
    const errs = [];
    if (username.length < 3 || username.length > 50) errs.push('username size must be between 3 and 50');
    if (!/^[a-z0-9._-]*$/.test(username)) errs.push("username may only contain letters, digits, '.', '_' and '-'");
    if (password.length < 8 || password.length > 72) errs.push('password size must be between 8 and 72');
    if (errs.length) return fail(400, 'Bad Request', errs.join('; '));
    if (users.has(username)) return fail(409, 'Conflict', 'Username is already taken');
    const user = { id: users.size + 1, username, password, role: 'CUSTOMER' };
    users.set(username, user);
    return send(201, { id: user.id, username, role: user.role });
  }
  if (req.method === 'POST' && path === '/auth/login') {
    const b = await readJson(req);
    const user = users.get(String(b?.username ?? '').trim().toLowerCase());
    if (!user || user.password !== b?.password) return fail(401, 'Unauthorized', 'Invalid username or password');
    const token = issueToken(user);
    return send(200, { accessToken: token, tokenType: 'Bearer', expiresIn: TOKEN_TTL, username: user.username, role: user.role });
  }

  // ---- everything else: token + role check ----
  const bearer = (req.headers.authorization ?? '').match(/^Bearer (.+)$/)?.[1];
  const user = bearer ? readToken(bearer) : null;
  const min = needs(req.method, path);
  // Like the resource server: a bad token is a 401 even on a public URL; Spring Security sends no body.
  if ((bearer && !user) || (min && !user)) {
    res.writeHead(401, { 'WWW-Authenticate': bearer ? 'Bearer error="invalid_token"' : 'Bearer' });
    return res.end();
  }
  if (min && RANK[user.role] < RANK[min]) {
    res.writeHead(403, { 'WWW-Authenticate': 'Bearer error="insufficient_scope"' });
    return res.end();
  }

  if (path === '/actuator/health' && req.method === 'GET') return send(200, { status: 'UP' });

  // ---- admin: users and roles ----
  if (path === '/admin/users' && req.method === 'GET') {
    return send(200, [...users.values()].map(({ id, username, role }) => ({ id, username, role })));
  }
  const roleMatch = path.match(/^\/admin\/users\/([^/]+)\/role$/);
  if (roleMatch && req.method === 'PUT') {
    const name = decodeURIComponent(roleMatch[1]).trim().toLowerCase();
    if (name === user.username) { res.writeHead(403); return res.end(); } // can't change your own role
    const target = users.get(name);
    if (!target) return fail(404, 'Not Found', `User not found: ${name}`);
    const b = await readJson(req);
    // An unknown enum value can't be read from the JSON at all, so the real API calls it malformed.
    if (!b || (b.role != null && !RANK[b.role])) return fail(400, 'Bad Request', 'Malformed request: check the JSON body and parameter formats');
    if (!RANK[b.role]) return fail(400, 'Bad Request', 'role must not be null');
    target.role = b.role; // like the JWT: tokens already issued keep the old role
    return send(200, { id: target.id, username: target.username, role: target.role });
  }

  const m = path.match(/^\/(flights|passengers|reservations)(?:\/(\d+))?$/);
  if (!m) return fail(404, 'Not Found', `No mock for ${req.method} ${path}`);
  const [, kind, idText] = m;
  const id = idText ? Number(idText) : null;
  const staff = RANK[user?.role] >= RANK.AGENT;
  // Customers only see reservations they booked; someone else's is a plain 404.
  const visible = (r) => staff || passengerOwner.get(r.passenger?.id) === user.username;
  const nextId = (list) => Math.max(0, ...list.map((x) => x.id)) + 1;
  const notFound = () => fail(404, 'Not Found', `${kind[0].toUpperCase()}${kind.slice(1, -1)} not found with id ${id}`);

  if (req.method === 'GET' && kind === 'flights' && id == null && [...url.searchParams.keys()].length) {
    // FlightRestController.findFlights: all three, or a 400; exact matches.
    const from = url.searchParams.get('from');
    const to = url.searchParams.get('to');
    const date = url.searchParams.get('departureDate');
    // The real API throws ResponseStatusException here; Spring's /error page answers without a message.
    if (!from || !to || !date) return send(400, { timestamp: new Date().toISOString(), status: 400, error: 'Bad Request', path: url.pathname });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return fail(400, 'Bad Request', 'Malformed request: check the JSON body and parameter formats');
    return send(200, flights.filter((f) => f.departureCity === from && f.arrivalCity === to && f.dateOfDeparture === date));
  }

  if (req.method === 'GET') {
    const list = kind === 'reservations' ? reservations.filter(visible) : routes[`/${kind}`];
    if (id == null) return send(200, list);
    const item = list.find((x) => x.id === id);
    return item ? send(200, item) : notFound();
  }

  const body = req.method === 'POST' || req.method === 'PUT' ? await readJson(req) : {};
  if (!body) return fail(400, 'Bad Request', 'Malformed request: check the JSON body and parameter formats');

  // ---- flights (ADMIN) ----
  if (kind === 'flights') {
    const errs = flightErrors(body);
    if (req.method === 'POST' && id == null) {
      if (errs) return fail(400, 'Bad Request', errs);
      const f = { id: nextId(flights), ...pickFlight(body) };
      flights.push(f);
      return send(201, f);
    }
    const f = flights.find((x) => x.id === id);
    if (req.method === 'PUT' && id != null) {
      if (!f) return notFound();
      if (errs) return fail(400, 'Bad Request', errs);
      Object.assign(f, pickFlight(body)); // reservations hold the same object, so they update too
      return send(200, f);
    }
    if (req.method === 'DELETE' && id != null) {
      if (!f) return notFound();
      if (reservations.some((r) => r.flight?.id === id)) {
        return fail(409, 'Conflict', `Flight ${id} has reservations; delete them first`);
      }
      flights.splice(flights.indexOf(f), 1);
      res.writeHead(204); return res.end();
    }
  }

  // ---- reservations ----
  if (kind === 'reservations') {
    if (req.method === 'POST' && id == null) {
      const errs = [];
      if (body.flightId == null) errs.push('flightId must not be null');
      if (!String(body.passengerFirstName ?? '').trim()) errs.push('passengerFirstName must not be blank');
      if (!String(body.passengerLastName ?? '').trim()) errs.push('passengerLastName must not be blank');
      if (body.passengerEmail && !EMAIL.test(body.passengerEmail)) errs.push('passengerEmail must be a well-formed email address');
      if (errs.length) return fail(400, 'Bad Request', errs.join('; '));
      const flight = flights.find((f) => f.id === Number(body.flightId));
      if (!flight) return fail(404, 'Not Found', `Flight not found with id ${body.flightId}`);
      // The real API only checks the Passenger limits when saving, which surfaces as a 500.
      if (String(body.passengerPhone ?? '').length > 10 || String(body.passengerEmail ?? '').length > 50) {
        // Like the real API: the Passenger limits fail at save time, through Spring's /error page.
        return send(500, { timestamp: new Date().toISOString(), status: 500, error: 'Internal Server Error', path: url.pathname });
      }
      const passenger = {
        id: nextId(passengers), firstName: body.passengerFirstName.trim(), lastName: body.passengerLastName.trim(),
        middleName: null, email: body.passengerEmail || null, phone: body.passengerPhone || null,
      };
      passengers.push(passenger);
      passengerOwner.set(passenger.id, user.username); // owner = the logged-in user, never the body
      const r = { id: nextId(reservations), checkedIn: false, numberOfBags: 0, passenger, flight };
      reservations.push(r);
      return send(201, r);
    }
    const r = reservations.find((x) => x.id === id && visible(x));
    if (req.method === 'PUT' && id != null) {
      if (!r) return notFound();
      if (body.numberOfBags != null && !(Number.isInteger(body.numberOfBags) && body.numberOfBags >= 0)) {
        return fail(400, 'Bad Request', 'numberOfBags must be greater than or equal to 0');
      }
      if (body.numberOfBags != null) r.numberOfBags = body.numberOfBags;
      if (body.checkedIn != null) r.checkedIn = Boolean(body.checkedIn);
      return send(200, r);
    }
    if (req.method === 'DELETE' && id != null) { // AGENT, checked above
      if (!r) return notFound();
      reservations.splice(reservations.indexOf(r), 1);
      res.writeHead(204); return res.end();
    }
  }

  // ---- passengers (AGENT; delete is ADMIN) ----
  if (kind === 'passengers' && req.method === 'POST' && id == null) {
    const errs = passengerErrors(body);
    if (errs) return fail(400, 'Bad Request', errs);
    const p = { id: nextId(passengers), ...pickPassenger(body) };
    passengers.push(p); // no owner: only POST /reservations sets one
    return send(201, p);
  }
  if (kind === 'passengers' && req.method === 'PUT' && id != null) {
    const p = passengers.find((x) => x.id === id);
    if (!p) return notFound();
    const errs = passengerErrors(body);
    if (errs) return fail(400, 'Bad Request', errs);
    Object.assign(p, pickPassenger(body)); // replaces every field, like updatePassenger
    return send(200, p);
  }
  if (kind === 'passengers' && req.method === 'DELETE' && id != null) {
    if (RANK[user.role] < RANK.ADMIN) { res.writeHead(403); return res.end(); }
    const p = passengers.find((x) => x.id === id);
    if (!p) return notFound();
    for (let i = reservations.length - 1; i >= 0; i--) if (reservations[i].passenger?.id === id) reservations.splice(i, 1);
    passengers.splice(passengers.indexOf(p), 1);
    passengerOwner.delete(id);
    res.writeHead(204); return res.end();
  }

  return fail(404, 'Not Found', `No mock for ${req.method} ${path}`);
}).listen(PORT, () =>
  console.log(`Mock flightservices on http://localhost:${PORT}/flightservices (logins: naledi / thabo / lerato, password123; data resets on restart)`),
);
