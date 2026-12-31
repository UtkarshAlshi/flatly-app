# Flatly

Flatly is a mobile app that helps adults find a compatible home and flatmate,
starting in Pune, India. Room seekers discover available rooms, and hosts
publish a vacancy and review candidates. Both sides compare housing needs and
everyday living habits before they choose to connect.

It is in internal testing and has no public release. The demo below runs on your
own device with fictional people and needs no account or server.

![Four demo screens: welcome, a room with its match estimate, shared answers compared, and a chat](docs/screens.jpg)

These are demo screens. With real accounts, the app shows a broad match level
instead of an exact percentage, so the number can't hint at private answers.

## What it does

- Guided setup for room seekers and hosts
- One active room per host, with private room photos
- Housing filters, saved results and compatibility explanations
- Chat only after both people agree to connect
- Answers stay private until someone chooses to share them. The app does not
  tell either person that a private requirement ruled a match out
- Blocking, reporting, suspension, appeals and account deletion

## Try the demo

You need Node.js 22.13 or newer and npm.

```sh
npm ci
cp .env.example .env
EXPO_PUBLIC_FLATLY_MODE=demo npm start
```

Press `w` to open it in a browser. Choose **Find my flatmate**, then
**Enter demo**.

## How it is built

| Layer         | Implementation                                                         |
| ------------- | ---------------------------------------------------------------------- |
| App           | React Native, Expo, Expo Router and TypeScript                         |
| Backend       | Supabase Auth, PostgreSQL functions, private Storage, Edge Functions   |
| Authorization | Row-level security, and checks on the caller inside database functions |
| Testing       | Node test runner, database tests on PGlite and PostgreSQL, ESLint      |

Points worth a look in the code:

- **The database decides.** The app cannot read Flatly's tables. It calls a
  small set of PostgreSQL functions that check who is asking and return only
  what that person may see. See `supabase/migrations`.
- **Privacy in matching.** An interest that a private requirement rules out
  looks like an ordinary pending request, and every attempt counts towards a
  daily limit, so repeated tries reveal little.
- **Room photos.** The app sends and loads photos through two Edge Functions.
  One decodes and re-encodes every upload. The other checks access again on
  every request. See `supabase/functions`.
- **Concurrency.** Consent, blocks, chat and deletion take locks per pair of
  people, and tests run competing uploads on real connections. See
  `scripts/test-database-races.mjs`.

More detail: [Architecture](docs/ARCHITECTURE.md),
[Data model](docs/DATA_MODEL.md), [Design](docs/DESIGN.md) and
[Product scope](docs/PRODUCT.md).

## Checks

```sh
npm run verify            # types, lint, formatting and unit tests
npm run test:db:isolated  # all migrations and access rules, in memory
```

`npm run test:db:races` also needs `psql` and an empty local database named in
`FLATLY_TEST_DATABASE_URL`. GitHub Actions runs all three, and the database
tests on a local Supabase stack.

## Connect your own backend

Live mode needs your own Supabase project with the migrations and both Edge
Functions from this repository. Put only the public settings in `.env`:

```dotenv
EXPO_PUBLIC_FLATLY_MODE=live
EXPO_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
```

Never put a Supabase secret key or database password in an `EXPO_PUBLIC_*`
variable.

## Project structure

```text
app/                  Expo Router screens
src/ui/               Design primitives
src/features/         Shared discovery and profile flows
src/domain/           Types, questions and demo matching
src/data/             Demo and live data, sessions and photos
supabase/migrations/  PostgreSQL schema, access rules and functions
supabase/functions/   Edge Functions for photos
supabase/tests/       Database access tests
scripts/              Local test and operator tools
tests/                Unit tests
web/                  Account deletion page
```

The app was built with [Claude Code](https://claude.com/claude-code).

This is a public copy of a private working repository. Internal notes and
server details are left out.
