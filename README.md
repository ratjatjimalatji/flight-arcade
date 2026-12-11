# Flightservices · Ground Control

An 8-bit airport frontend for the [flightservices](https://github.com/ratjatjimalatji/flightservices)
Spring Boot API. Every plane, passenger and bag on screen comes from the API.

- **Apron** – one aircraft per flight from `GET /flights`. The number on the tail is the flight `id`.
  Click (or Tab + Enter) a plane to open its cabin manifest.
- **Terminal** – every passenger from `GET /passengers`, joined with `GET /reservations` for
  their flight, check-in state and bag count. Checked-in passengers' bags wait on the baggage belt;
  passengers who haven't checked in carry their bags.
- **Radio log** (bottom bar) – every HTTP call the page made, with status and timing. Press
  **INSPECT** to see the request and response JSON.
- **Bookings, passengers, flights and roles** – what you can change depends on your role. See
  [Roles (RBAC)](#roles-rbac-what-each-role-can-do).

Stack: Vite + React + TypeScript. No UI library; sprites are plain SVG rectangles.

## How the UI maps to the backend

| On screen | Endpoint | Fields used |
|---|---|---|
| Plane at a gate, tail number | `GET /flights` | `id` (tail), `flightNumber`, `operatingAirlines` (livery colour), `departureCity`, `arrivalCity`, `dateOfDeparture`, `estimatedDepartureTime` |
| PAX count under each plane, cabin manifest | `GET /reservations` | grouped by `flight.id`; `passenger`, `checkedIn`, `numberOfBags` |
| People in the terminal | `GET /passengers` | `id` (outfit is derived from it), names, `email`, `phone` |
| Bags on the belt / in hand | `GET /reservations` | `checkedIn`, `numberOfBags` |

`Passenger` has no flight of its own in the backend – the link is the `Reservation` entity – which
is why the manifest is built from `/reservations`.

### Screenshots: API JSON next to the UI

`GET /flights` → one aircraft per flight on the apron:

![GET /flights next to the apron](docs/screenshots/flights-vs-apron.png)

`GET /reservations` (flight 1) → the cabin manifest for tail 1:

![GET /reservations next to the cabin manifest](docs/screenshots/reservations-vs-manifest.png)

`GET /passengers` → people and bags in the terminal:

![GET /passengers next to the terminal](docs/screenshots/passengers-vs-terminal.png)

Code to read first: `src/api.ts` (all HTTP), `src/types.ts` (mirrors the JPA entities).

## Run it

Needs Node 20+.

**Quickest:** double-click `run-frontend.cmd` (or run `npm run app`). It checks the API is up and
allows this page (CORS), starts the dev server on http://localhost:5176 and opens the browser.
`npm run app:check` only runs the checks; `npm run app:mock` uses the local mock API;
`start-flight.cmd` also restarts the API on EC2 over SSH first. See [Scripts](#scripts).

Or by hand:

```powershell
npm install
npm run dev
```

Open http://localhost:5173 and put your API address in the **API base URL** bar:

```
http://YOUR-EC2-PUBLIC-DNS:8080/flightservices
```

Keep `/flightservices` on the end – it's `server.servlet.context-path` in `application.properties`.
The address is remembered in the browser. To set a default instead, copy `.env.example` to
`.env.local` and edit `VITE_API_BASE`.

### Logging in

The API ([flightservices](https://github.com/ratjatjimalatji/flightservices) `feature/13-jwt-login`
and later) needs a login for everything except reading flights. Press **CHECK-IN DESK** to log
in or create an account. Your password is sent once, to `POST /auth/login`, which answers with
a signed token (a JWT). Every later request carries it as `Authorization: Bearer …`.

- Your badge shows the role and the time the token has left (1 hour). Press **JWT** on it to
  decode the token: `sub` (you), `roles`, `iss` and `exp`.
- The token is kept in `sessionStorage`, so it's gone when the tab closes. When it expires, or the
  API rejects it, you're logged out and the desk opens again.
- A role change only takes effect at that user's next login, because the role is inside the token.

### Accounts on the EC2 server

A shared customer account for trying the app against the live EC2 API:

| Username | Password | Role | Can see |
|---|---|---|---|
| `customer1` | `12345678` | CUSTOMER | Flights, booking, own trips and check-in |

Staff and admin logins (AGENT, ADMIN) are not published here, because they can read and change
every passenger's details. They're kept in `ACCOUNTS.local.md` in the project folder, which is
git-ignored and stays on the owner's machine. An admin can give any account a higher role from
**TOWER**.

## Roles (RBAC): what each role can do

Each role can do everything the roles above it in this list can (CUSTOMER < AGENT < ADMIN), the
same hierarchy as `SecurityConfig.roleHierarchy()` in the API. Areas your role can't open show as
dashed, locked signs.

### Guest (not logged in)

| Endpoint | Where in the UI | Notes |
|---|---|---|
| `GET /flights` | Apron: one plane per flight | Public |
| `GET /flights?from=&to=&departureDate=` | Apron: **DEPARTURES BOARD** | Public. All three or none, otherwise `400`. Cities match exactly, so the UI sends upper-case codes |
| `GET /actuator/health` | **HEALTH** light in the API bar | Public. `UP` when the app and its database answer |
| `POST /auth/register` | Check-in desk → NEW ACCOUNT | Always creates a CUSTOMER. `409` if the username is taken |
| `POST /auth/login` | Check-in desk → LOG IN | `401 Invalid username or password` for every kind of failure |

| | |
|---|---|
| ![Apron with the departures board, health light and locked areas](docs/screenshots/roles/guest-01-apron-search-health.png) | ![Guest walkthrough, step 3: the departures board](docs/screenshots/roles/guest-02-walkthrough.png) |
| Apron, departures board, health light, locked areas | Walkthrough step 3 of 7 |
| ![Partial search: the request before sending and the 400 after](docs/screenshots/roles/guest-03-search-400-before-after.png) | ![Search results: 3 flights from JNB to CPT](docs/screenshots/roles/guest-04-search-results.png) |
| A partial search: the request **before**, the API's `400` **after** | Search results filter the apron |
| ![Request inspector from the radio log](docs/screenshots/roles/guest-05-request-inspector.png) | ![Wrong password: 401](docs/screenshots/roles/guest-06-login-401.png) |
| Request inspector (radio log → INSPECT) | Wrong password: `401`, password masked in the preview |

### CUSTOMER

| Endpoint | Where in the UI | Notes |
|---|---|---|
| `POST /reservations` | **BOOK** on a plane | Creates the passenger and the reservation. The owner comes from the token, never the body |
| `GET /reservations` | **MY TRIPS** | Only your own bookings: the API filters them by the token's `sub` |
| `GET /reservations/{id}` | MY TRIPS → **FIND A BOOKING** | Someone else's booking answers `404`, the same as one that doesn't exist |
| `PUT /reservations/{id}` | **CHECK IN** and the bag buttons on a pass | Partial update: only the changed field is sent. Bags below 0 → `400` |

| | |
|---|---|
| ![Decoded JWT](docs/screenshots/roles/customer-01-jwt-decoded.png) | ![Booking form with the request preview](docs/screenshots/roles/customer-02-booking-before-send.png) |
| The token, decoded | Booking: the JSON **before** it is sent (token masked) |
| ![Booked: 201 and the response](docs/screenshots/roles/customer-03-booking-201-after.png) | ![My trips, check-in and a 404 lookup](docs/screenshots/roles/customer-04-trips-checkin-lookup-404.png) |
| Booked: `201 Created` and the response **after** | MY TRIPS: check-in, and the ownership `404` |

### AGENT (staff)

| Endpoint | Where in the UI | Notes |
|---|---|---|
| `GET /reservations` | **BOOKINGS** | Staff get everyone's reservations |
| `DELETE /reservations/{id}` | **CANCEL** on a pass | A customer gets `403` |
| `GET /passengers` | **TERMINAL** | A customer gets `403` |
| `POST /passengers` | Terminal → **+ ADD PASSENGER** | A passenger with no booking and no owner |
| `PUT /passengers/{id}` | Passenger card → **EDIT DETAILS** | Replaces the whole record: empty optional fields are sent as `null` |

| | |
|---|---|
| ![All bookings with cancel buttons](docs/screenshots/roles/agent-01-all-bookings-cancel.png) | ![Add passenger form](docs/screenshots/roles/agent-02-add-passenger-before-send.png) |
| All bookings, with CANCEL | Add a passenger: `POST /passengers` |
| ![Edit passenger form sending PUT](docs/screenshots/roles/agent-03-edit-passenger-put.png) | |
| Edit a passenger: `PUT` sends every field | |

### ADMIN

| Endpoint | Where in the UI | Notes |
|---|---|---|
| `POST /flights`, `PUT /flights/{id}` | Apron → **+ NEW AIRCRAFT**, **EDIT** | Text fields are 20 characters at most (so "SAA", not "South African Airways") |
| `DELETE /flights/{id}` | Hangar → **Scrap aircraft** | `409` while the flight still has bookings |
| `DELETE /passengers/{id}` | Passenger card → **DELETE PASSENGER** | Also deletes their reservations. An agent gets `403` |
| `GET /admin/users` | **TOWER** | Never includes password hashes |
| `PUT /admin/users/{username}/role` | TOWER → role picker | Not on yourself (`403`), so there is always an admin |

| | |
|---|---|
| ![Scrapping a flight with bookings: 409](docs/screenshots/roles/admin-01-scrap-flight-409.png) | ![New aircraft form with the request preview](docs/screenshots/roles/admin-02-new-aircraft-before-send.png) |
| Scrap a flight with bookings: `409` | New aircraft: the request **before** sending |
| ![Tower: role change, before and after](docs/screenshots/roles/admin-03-tower-role-change.png) | ![Admin walkthrough in the tower](docs/screenshots/roles/admin-04-walkthrough-tower.png) |
| TOWER: role change, request and response | Admin walkthrough |

## Seeing the JSON

- **Before sending:** every form has a **BEFORE** panel with the method, full URL, headers and
  JSON body, built as you type. It also shows the lowest role the endpoint needs. The token and
  passwords are masked.
- **After sending:** forms show an **AFTER** panel with the status and the request and response
  JSON. Every call also lands in the **radio log**. Press **INSPECT**, or any line, to see that
  exchange and what its status means.

![Inspector at phone width](docs/screenshots/roles/phone-01-inspector.png)

## Errors

| Status | When | What the UI does |
|---|---|---|
| `400` | Validation failed | Each `field message` from the API appears under its input. Most are caught first in the browser with the same rules (e.g. the Passenger email regex) |
| `400` (no message) | Partial flight search | Spring's error page sends no message, so the UI explains which fields are missing |
| `401` | Wrong login, or the token expired or was rejected | Login: "Invalid username or password". Otherwise: log out and reopen the desk |
| `403` | Your role can't do this | Names the role the endpoint needs. Spring Security sends no body |
| `404` | Not found, including someone else's booking | For a customer's booking lookup, explains that the API hides other people's bookings |
| `409` | Username taken, flight still has bookings | The API's own message |
| `500` | Booking with a phone over 10 or an email over 50 characters (backend bug) | The forms stop these values before sending |

## Walkthroughs

Press **? GUIDE** in the API bar for a step-by-step tour: one for guests, one about the JWT
login, and one each for CUSTOMER, AGENT and ADMIN. New users are offered the tour for their role
once. Each step points at the part of the screen it explains and names the endpoint.

## No EC2? Sample data and the mock API

**No EC2 running?** Either press *Use sample data* on the error screen (clearly labelled as
sample data), or run a mock of the API with the same rows (South African airlines and
domestic routes – SAA, FlySafair, Airlink, CemAir between JNB, CPT, DUR, PLZ, GRJ, BFN and ELS):

```powershell
npm run mock      # serves http://localhost:8080/flightservices
```

The mock has the same logins and role rules as the real API: signed HS256 JWTs, flight search,
passenger create/edit, the ownership `404` and the health endpoint. Demo accounts, all with the
password `password123`: `naledi` (ADMIN), `thabo` (AGENT), `lerato` (CUSTOMER, owns one
booking). New accounts work too, until the mock restarts. To try token expiry quickly, run
`MOCK_TOKEN_TTL=30 npm run mock` (seconds).

CORS already works: flightservices has one CORS policy for every endpoint.

## Deploy the frontend to S3 (static website)

This gives you the full AWS picture: **S3 hosts the frontend, EC2 runs the Spring Boot API.**

```powershell
# 1. Build with your EC2 address baked in
$env:VITE_API_BASE = "http://YOUR-EC2-PUBLIC-DNS:8080/flightservices"
npm run build

# 2. Create a bucket and turn on static website hosting (one time)
aws s3 mb s3://YOUR-BUCKET-NAME
aws s3 website s3://YOUR-BUCKET-NAME --index-document index.html
aws s3api put-public-access-block --bucket YOUR-BUCKET-NAME `
  --public-access-block-configuration BlockPublicAcls=false,IgnorePublicAcls=false,BlockPublicPolicy=false,RestrictPublicBuckets=false
aws s3api put-bucket-policy --bucket YOUR-BUCKET-NAME --policy '{\"Version\":\"2012-10-17\",\"Statement\":[{\"Effect\":\"Allow\",\"Principal\":\"*\",\"Action\":\"s3:GetObject\",\"Resource\":\"arn:aws:s3:::YOUR-BUCKET-NAME/*\"}]}'

# 3. Upload (run again after every build)
aws s3 sync dist s3://YOUR-BUCKET-NAME --delete
```

Open `http://YOUR-BUCKET-NAME.s3-website.<region>.amazonaws.com`.

Notes:
- The S3 website endpoint is **http**, which matches the EC2 API on http. If you later put the site
  behind CloudFront (https), the API must be https too, or browsers block the calls (mixed content).
- The EC2 security group must allow port 8080 from wherever the browser is – the browser calls EC2
  directly, not through S3.
- The EC2 public DNS changes when the instance stops and starts. Either re-type it in the API bar or
  attach an Elastic IP.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Dev server with hot reload |
| `npm run build` | Type-check and build to `dist/` |
| `npm run preview` | Serve the built `dist/` |
| `npm run mock` | Read-only mock of the API with the South African sample rows |
| `npm run app` / `run-frontend.cmd` | Check the API (health, `GET /flights`, CORS), start the frontend and open the browser |
| `npm run app:check` | Same checks, start the frontend, report PASS/FAIL, then stop |
| `npm run app:mock` | Start the mock API and the frontend together |
| `npm run app:ec2` / `start-flight.cmd` | Over SSH: start MariaDB, restart `flightservices.jar` on EC2, wait for health, then `app` |

Launcher options (after `run-frontend.cmd`, or after `npm run app --`): `-Api <ip or url>` for a
new EC2 address, `-Mock`, `-SmokeTest`, `-Port <n>`, `-NoBrowser`. `start-flight.cmd` also takes
`-Ip <address>`, `-BackendOnly`, `-FrontendOnly` and `-Stop`. The `.cmd` files exist because
Windows blocks `.ps1` scripts by default; they run the script with `-ExecutionPolicy Bypass`.
