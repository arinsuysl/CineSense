# CineSense

CineSense is a React Native + Expo film discovery application. It combines a MovieLens/TMDB catalog, anonymous Supabase sessions, personal ratings and lists, and a server-side Gemini recommendation pipeline.

## Features

- Onboarding with search, half-star ratings, and a 5–10 film starter profile
- Personalized home recommendations with a Gemini 3.5 Flash-Lite pool and seven-day calendar
- CineDNA identity and analysis
- CineShuffle from the validated recommendation pool
- Explore search with catalog-first fallback and TMDB integration
- Film details, watched/watchlist management, rating removal, and persistent session state
- Poster caching with `expo-image`, lazy lists, and reduced-motion-friendly animations

## Architecture

The mobile client lives in `src/` and uses Supabase Auth, PostgreSQL/RLS, and server-only Edge Functions. Gemini and TMDB credentials never enter the mobile bundle. Provider responses are validated at the Edge Function boundary; cache, quota, allowlist, and fallback logic remain server-side.

The generic Gemini profile contains non-identifying genre/archetype signals and catalog attributes. `REAL_USER_DATA_TRANSFER_ENABLED=false` remains enforced: user UUIDs, tokens, raw rating history, and personal identifiers are not sent to Gemini.

CineMood is not an active feature. CineDNA, CineShuffle, daily selection, ratings, lists, search, and fallback paths remain active.

## Local setup

Requirements:

- Node.js 22 or newer
- Expo-compatible iOS/Android development environment
- Supabase CLI in Ubuntu WSL
- A developer-owned Supabase project

```powershell
Copy-Item .env.example .env
npm ci
npm run typecheck
npm start
```

Set only public client values in `.env`:

```text
EXPO_PUBLIC_SUPABASE_URL=<your-project-url>
EXPO_PUBLIC_SUPABASE_ANON_KEY=<your-publishable-anon-key>
```

Do not put service-role keys, Gemini keys, TMDB tokens, JWT secrets, or database passwords in `.env` or the mobile bundle.

## Supabase setup

1. Create your own Supabase project and log in through the CLI in Ubuntu WSL.
2. Link the project with `supabase link --project-ref <your-project-ref>`.
3. Review and apply the migrations in `supabase/migrations/` in filename order to a clean database. Do not apply the clean-install bootstrap to an existing non-empty project until its migration history is reconciled.
4. Import your own catalog separately. No MovieLens, TMDB, translation, or user-data export is included here.
5. Configure server-only secrets and feature flags in Supabase. `TMDB_ENABLED` and `CATALOG_ADMIN_ENABLED` are false unless explicitly enabled; TMDB access should remain disabled until licensing is confirmed.
6. Add only explicitly authorized UUIDs to the private provider allowlist. Keep RLS, quota RPCs, private AI cache, and fail-closed provider checks enabled.

Deploy only the recommendation and search functions after local checks:

```powershell
npm run deploy:functions
```

The script uses Ubuntu WSL, `--use-api`, and `SUPABASE_PROJECT_REF` or the ignored `supabase/project-ref.local`. It does not apply migrations or change secrets.

## Gemini and TMDB configuration

Gemini is configured server-side with `GEMINI_API_KEY`, `AI_ENABLED=true`, `GENERIC_PROFILE_AI_ENABLED=true`, and the existing free-tier quota, concurrency, timeout, output-token, cache, and no-retry limits. If Gemini is unavailable, the app uses valid cache or a clearly labelled local fallback.

TMDB is disabled by default when `TMDB_ENABLED` is absent or not `true`. `TMDB_READ_ACCESS_TOKEN` is server-only. Catalog search and local fallback continue to work without TMDB.

## Attribution and licensing

MovieLens 32M usage is subject to the [GroupLens usage terms](https://files.grouplens.org/datasets/movielens/ml-32m-README.html), including acknowledgement and any permission required for commercial or revenue-bearing use. Raw datasets and generated aggregates are intentionally excluded.

TMDB API use requires attribution and compliance with current TMDB terms. The app keeps attribution in an About/Credits area through `src/components/TmdbAttribution.tsx`. Review the [official TMDB API FAQ](https://developer.themoviedb.org/docs/faq) for the approved logo and notice requirements before enabling TMDB or redistributing TMDB-derived data. This repository does not grant TMDB licensing permission. The authorization to send TMDB-derived metadata to Gemini or to store translated descriptions must be assessed by each operator; it is not presumed here.

## Offline checks

```powershell
npm run typecheck
node --experimental-strip-types scripts/mobile-personalization-test.mjs
node --experimental-strip-types scripts/personalization-test.mjs
node --experimental-strip-types scripts/search-behavior-test.mjs
node --experimental-strip-types scripts/rating-stars-behavior-test.mjs
node --experimental-strip-types scripts/provider-access-security-test.mjs
node --experimental-strip-types scripts/explore-navigation-behavior-test.mjs
```

These tests do not require live Gemini or TMDB requests. Do not treat them as proof of licensing, production deployment, or real-user provider approval.

## Repository policy

This public copy has no Git history and contains no `.env`, project reference, API secret, user identifier, catalog export, cache, checkpoint, or generated translation data. Create and link your own backend before running the app. Do not modify the legacy CineSense Python project.
