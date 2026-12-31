# Mini-airbnb

<p align="left">
  <b>English</b> · <a href="README.vi.md">Tiếng Việt</a>
</p>

**Mini-airbnb** is a full-stack short-term rental platform connecting **Guests** and **Hosts** across three synchronized native/web clients — **Web (Next.js 16)**, **iOS (Swift 6 / SwiftUI)**, and **Android (Kotlin / Jetpack Compose)** — backed by a single local API server and PostgreSQL database. A single account can switch seamlessly between Guest and Host modes to publish listings, manage calendar availability, search available dates, submit booking requests with atomic database-level double-booking prevention (`btree_gist` exclusion constraint), message directly, cancel under clear policies, and leave post-stay reviews.

## Demo Screenshots

All screenshots are captured live from the local environment (stored in [`docs/screenshots/`](docs/screenshots/)).

### Web (`Next.js 16` · App Router)

<p align="center">
  <img src="docs/screenshots/web-explore.png" alt="Web — Explore and filter stays" width="100%" />
  <br />
  <sub><b>Explore & Search</b> — filter stays by location, available date range, guest count, nightly price, property type, and amenities</sub>
</p>

| Stay Detail & Instant Quote | Host Booking Requests |
| :---: | :---: |
| ![Web — Listing detail](docs/screenshots/web-listing-detail.png) | ![Web — Host booking requests](docs/screenshots/web-host-bookings.png) |
| **Host Availability Calendar** | **Direct Messaging (Inbox)** |
| ![Web — Host calendar](docs/screenshots/web-host-calendar.png) | ![Web — Inbox conversation](docs/screenshots/web-inbox.png) |

### iOS Native (`Swift 6` · `SwiftUI`)

| Explore | Stay Details | Host Bookings | Inbox |
| :---: | :---: | :---: | :---: |
| <img src="docs/screenshots/ios-explore.png" alt="iOS — Explore" width="210" /> | <img src="docs/screenshots/ios-listing-detail.png" alt="iOS — Stay details" width="210" /> | <img src="docs/screenshots/ios-host-bookings.png" alt="iOS — Host bookings" width="210" /> | <img src="docs/screenshots/ios-inbox.png" alt="iOS — Inbox" width="210" /> |

### Android Native (`Kotlin` · `Jetpack Compose`)

| Explore | Stay Details | Host Listings | Host Bookings |
| :---: | :---: | :---: | :---: |
| <img src="docs/screenshots/android-explore.png" alt="Android — Explore" width="210" /> | <img src="docs/screenshots/android-listing-detail.png" alt="Android — Stay details" width="210" /> | <img src="docs/screenshots/android-host-listings.png" alt="Android — Host listings" width="210" /> | <img src="docs/screenshots/android-host-bookings.png" alt="Android — Host bookings" width="210" /> |

## Prerequisites

Everything runs **100% locally** — **no external accounts or paid API keys required**:

- **Node.js 24 LTS & npm** (`node -v`, `npm -v`)
- **Docker Desktop** (or OrbStack / Colima with `docker compose`)
- **Chromium for Playwright** (installed automatically when running Web E2E checks)
- **Xcode 16+** with Command Line Tools (`swift`, `swift format`, `xcodebuild`) — for `ios`
- **XcodeGen** (`xcodegen --version`) — generates `ios/MiniAirbnb.xcodeproj` from `ios/project.yml`
- **JDK 21** (`java -version`) and **Android SDK (API 35 & Build Tools 35.0.0)** at `~/Library/Android/sdk` — for `android`

## Setup

Run from the repository root `mini-airbnb/`:

1. Start local infrastructure (PostgreSQL 16 on port `55414`, Mailpit UI `18414` / SMTP `11414`):

```sh
docker compose up -d --wait postgres mailpit
```

2. Install dependencies for the `api` server, run database migrations, and seed demo data:

```sh
cd backend && npm ci && npm run db:migrate && npm run db:seed
```

3. Install dependencies for the `web` app:

```sh
cd web && npm ci
```

4. Generate the Xcode project for `ios`:

```sh
cd ios && xcodegen generate
```

5. Build the debug APK for `android`:

```sh
cd android && ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}" ./gradlew assembleDebug --no-daemon
```

*(All `backend` and `web` scripts ship with local defaults, so a fresh clone runs out of the box without creating `.env` files.)*

## Running Locally

### Local Ports

| Service / App | Port | Local URL |
| --- | --- | --- |
| Mini-airbnb Web (`web`) | `3514` | `http://localhost:3514` |
| API Server (`api`) | `23313` | `http://localhost:23313` (Android Emulator: `http://10.0.2.2:23313`) |
| PostgreSQL 16 (`postgres`) | `55414` | `postgresql://postgres:postgres@localhost:55414/mini_airbnb` |
| Mailpit Web UI / API (`mailpit`) | `18414` | `http://localhost:18414` |
| Mailpit SMTP (`mailpit`) | `11414` | `127.0.0.1:11414` |

### Quick Start (Infrastructure + API + Web)

Open two terminals from the repository root:

- **Terminal 1** — start Docker services, migrate, seed, and launch the API server (`23313`):

```sh
docker compose up -d --wait postgres mailpit && cd backend && { [ -d node_modules ] || npm ci; } && npm run db:migrate && npm run db:seed && PORT=23313 npm run dev
```

- **Terminal 2** — launch the Web app (`3514`):

```sh
cd web && { [ -d node_modules ] || npm ci; } && NEXT_PUBLIC_API_BASE_URL=http://localhost:23313 API_BASE_URL=http://localhost:23313 npm run dev -- --port 3514
```

Then open `http://localhost:3514` in your browser and `http://localhost:18414` to inspect local emails in Mailpit.

### Running Each App Individually

- **`api` — Backend Server** (port `23313`):

```sh
docker compose up -d --wait postgres mailpit
```

```sh
cd backend && { [ -d node_modules ] || npm ci; } && npm run db:migrate && npm run db:seed && PORT=23313 npm run dev
```

- **`web` — Web App** (port `3514`, requires `api`):

```sh
cd web && { [ -d node_modules ] || npm ci; } && NEXT_PUBLIC_API_BASE_URL=http://localhost:23313 API_BASE_URL=http://localhost:23313 npm run dev -- --port 3514
```

- **`ios` — iOS Native App** (requires `api`):
  Run `cd ios && xcodegen generate`, open `ios/MiniAirbnb.xcodeproj` in Xcode, and press Run on a portrait iPhone Simulator (connects to `http://127.0.0.1:23313` by default).

- **`android` — Android Native App** (requires `api`):
  Open `android/` in Android Studio and run on a portrait Android Emulator (or install `android/app/build/outputs/apk/debug/app-debug.apk` via `adb install -r`); connects to `http://10.0.2.2:23313` by default (Android Emulator host loopback).

### Demo Accounts

`npm run db:seed` creates 4 demo accounts (shared password: `12345678`), 6 listings (4 published, 1 draft, 1 unlisted), blocked calendar dates, bookings across all statuses, conversations, notifications, wishlists, and reviews:

- **Hosts**: `host1@demo.com` (Elena) · `host2@demo.com` (Liam)
- **Guests**: `guest1@demo.com` (Marcus) · `guest2@demo.com` (Sofia)

### Stopping Local Infrastructure (Preserving Data)

```sh
docker compose down
```

## Verification & Tests

Run each command from the repository root `mini-airbnb/`.

### Start Test Infrastructure

```sh
docker compose up -d --wait postgres mailpit
```

### `api` — Backend Server

```sh
cd backend && npm ci
cd backend && npm run lint
cd backend && npm run typecheck
cd backend && npm run db:migrate:test
cd backend && npm test -- --run
cd backend && npm run build
```

### `web` — Web App

```sh
cd web && npm ci
cd web && npm run lint
cd web && npx tsc --noEmit
cd web && npm test -- --run
cd web && npm run build
cd web && npx playwright install chromium
cd web && npm run test:e2e
```

### `ios` — iOS Native App

```sh
cd ios && swift format lint --strict --configuration .swift-format --recursive Sources Packages/MiniAirbnbCore/Sources Packages/MiniAirbnbCore/Tests
cd ios/Packages/MiniAirbnbCore && swift test
cd ios && xcodegen generate && xcodebuild build -project MiniAirbnb.xcodeproj -scheme MiniAirbnb -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO
```

### `android` — Android Native App

```sh
cd android && ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}" ./gradlew ktlintCheck lintDebug testDebugUnitTest assembleDebug --no-daemon
```

### Tear Down After Testing

```sh
docker compose down
```

## Documentation

*(Documentation under `docs/` is written in Vietnamese.)*

| Document | Contents |
| --- | --- |
| [Overview](docs/README.md) | Index of all documents |
| [Requirements](docs/requirements.md) | P0/P1/P2 scope, data model, 6 core flows and 28 acceptance criteria |
| [Architecture](docs/architecture.md) | Tech stack, code layers, key flows and testing |
| [Database](docs/database.md) | ER diagram, tables, constraints and migrations |
| [API](docs/api.md) | HTTP endpoints, access rules and error codes |
| [Deployment](docs/deploy.md) | Environment variables, physical devices and production checklist |
| [Milestones](docs/milestones.md) | Build progress |

## Repository Structure

```text
mini-airbnb/
├── docker-compose.yml       # PostgreSQL 16 (55414) + Mailpit (18414 / 11414)
├── docker/                  # Init script creating mini_airbnb_test database
├── contracts/
│   └── openapi.yaml         # Single source of truth for HTTP API & JSON DTO contracts
├── backend/                 # `api`: Hono + Drizzle + PostgreSQL + Nodemailer (Mailpit)
│   ├── apps/api/            # HTTP routes, auth/ownership middleware, integration & concurrency tests
│   └── packages/
│       ├── core/            # Pure business logic (pricing, cancellation, maintenance, Zod, mailer, uploads)
│       └── db/              # Drizzle schema, migrations (incl. btree_gist), queries & seed
├── web/                     # `web`: Next.js 16 (App Router) + React 19 + Tailwind v4 + Playwright
├── ios/                     # `ios`: Swift 6 + SwiftUI + XcodeGen + MiniAirbnbCore Swift Package
├── android/                 # `android`: Kotlin + Jetpack Compose (Material 3) + Gradle Kotlin DSL
└── docs/                    # Requirements, architecture, database, API, deployment & screenshots
```
