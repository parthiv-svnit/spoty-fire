# 🔥 Spoty-Fire

A premium music streaming app with **YouTube Music–grade search**, real accounts and profiles,
playlists, lyrics, and a **listen-together** mode that keeps every phone, laptop and speaker
in sync to within a few milliseconds. Audio streams through a headless YouTube player.

![Next.js](https://img.shields.io/badge/Next.js-16-black?logo=nextdotjs)
![React](https://img.shields.io/badge/React-19-149eca?logo=react)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript)
![Prisma](https://img.shields.io/badge/Prisma-7-2d3748?logo=prisma)
![Socket.io](https://img.shields.io/badge/Socket.io-realtime-010101?logo=socketdotio)

## Contents

- [Tech stack](#tech-stack) · [Quick start](#quick-start) · [Features](#features)
- [Environment variables](#environment-variables) · [Project structure](#project-structure)
- [Phones on your Wi-Fi](#phones-on-your-wi-fi) · [Scripts](#scripts)
- [How listen-together works](#how-listen-together-works) · [Deploying](#deploying)

## Tech stack

| Layer | Technology |
|---|---|
| Framework | Next.js 16 (App Router, Turbopack, Cache Components), React 19 |
| Language | TypeScript 5 (strict) |
| Styling | Hand-written design system (`globals.css`) + Tailwind v4, Geist font, lucide icons |
| Catalogue | YouTube Music web API (InnerTube, no key) + optional YouTube Data API v3 |
| Playback | Headless YouTube IFrame player with embed-blocked recovery |
| State / data | Zustand v5 (persisted stores), TanStack Query |
| Realtime | Standalone Socket.io server (`server.js`) |
| Database | Prisma 7 + PostgreSQL (Neon serverless driver or node-postgres) |
| Cache | Upstash Redis REST (optional, in-memory fallback) |

## Quick start

```bash
npm install                  # also runs `prisma generate`
cp .env.example .env.local   # every variable is optional
npm run db:push              # once, if you set DATABASE_URL (creates/updates the tables)
npm run dev:all              # Next.js on :3000 + sync server on :3001
```

Open http://localhost:3000. `dev:all` also prints an **“Open on your phone”** link such as
`http://192-168-1-20.nip.io:3000` for devices on the same Wi-Fi (see *Phones on your Wi-Fi*).

| Feature | Needs | Without it |
|---|---|---|
| Search, albums, artists, charts, lyrics, radio | nothing (YouTube Music web API) | — |
| Fallback search + finding playable versions of blocked songs | `YOUTUBE_API_KEY` (optional) | Built-in catalogue / lyric-video heuristic |
| Accounts, profiles, playlists, likes & history sync, follows | `DATABASE_URL` + `npm run db:push` | Likes & history stay on the device; account pages explain what's missing |
| Room PINs shared across server instances | `UPSTASH_REDIS_REST_URL` / `_TOKEN` | PINs live in the sync server's memory |

## Features

- **Search like YouTube Music.** As you type you get query suggestions *and* the actual songs,
  artists and albums. Results show the best match as a **Top result** next to the matching
  songs, then artists, albums, videos and playlists. Filter chips: Songs · Videos · Albums ·
  Artists · Playlists · Profiles, with infinite loading and "did you mean".
- **Browse:** Home (Quick picks, trending, new releases, top artists, charts, moods), Explore
  (moods & genres), album / artist / playlist pages with artwork-tinted headers, and shareable
  song pages.
- **Player:** queue with drag-to-reorder, **Autoplay** of similar songs when the queue ends,
  start radio from any song, real lyrics, a Related tab, shuffle/repeat, keyboard shortcuts,
  and lock-screen / media-key controls (Media Session).
- **Accounts (Instagram-style):** email + password sign-up in 5 steps (account → birthday →
  photo & bio → music taste → privacy), live username availability with suggestions, a password
  strength meter, profile photo upload (cropped and compressed in the browser), pronouns,
  website, location. Sessions use httpOnly cookies.
- **Profiles:** followers / following, playlists, **Liked songs** and **Recently played**. Each
  section can be set to *Everyone*, *Followers only* or *Only me*. Every playlist is **Public or
  Private**, chosen when it's created and changeable anytime.
- **Listen together:** the host gets a PIN and a QR code. The host's device list shows each
  guest's live sync accuracy, network and play state, and the host can **pause/resume, change
  the volume of, mute or remove any guest's device**. Guests can also pause or resume their own
  device without affecting the room, and rejoin in sync when they resume.

## Environment variables

Copy `.env.example` to `.env.local` (read by both Next.js and `server.js`). **Every variable is
optional** — the app builds and runs with none of them set.

| Variable | Purpose |
|---|---|
| `DATABASE_URL` / `DATABASE_URL_UNPOOLED` | PostgreSQL (pooled for the app, direct for the Prisma CLI) |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | Shared room PINs across instances |
| `YOUTUBE_API_KEY` | Fallback search and finding playable versions of blocked songs |
| `MUSIC_REGION` | Force the catalogue region (default: detected per request, else US) |
| `NEXT_PUBLIC_SOCKET_URL` / `SOCKET_PORT` / `SOCKET_CORS_ORIGINS` | Sync server address, port and allowed origins |
| `NEXT_PUBLIC_APP_URL` / `ALLOWED_DEV_ORIGINS` | Public app URL; extra dev hostnames |

A local PostgreSQL + Redis is available with `docker compose up -d` (see `docker-compose.yml`).

## Project structure

```
spoty-fire/
├── server.js              # Socket.io sync server: rooms, anchors, peer stats, host commands
├── scripts/dev-all.js     # runs Next.js + sync server, prints phone (nip.io) links
├── prisma/schema.prisma   # users, sessions, follows, playlists, likes, history
└── src/
    ├── app/               # routes: home, search, explore, album, artist, playlist, song, mix,
    │   │                  # library, liked, sync, login, signup, settings, profile
    │   └── api/           # music/*, auth/*, me/*, users/*, playlists/*, sessions/pin, health
    ├── components/        # layout, player, music, views, auth, profile, party, ui
    ├── hooks/             # useHydrated, useSocket, useTint, useMyPlaylists, useDebounced, useClient
    ├── lib/               # music catalogue (innertube/parse/catalogue), auth, playback,
    │                      # syncClient/syncController/playerEngine, prisma, redis, youtube
    └── store/             # playerStore, userStore, libraryStore (Zustand)
```

## Phones on your Wi-Fi

- **Open the app through a hostname, not a raw IP.** YouTube blocks some label-licensed songs
  when the page's address is a raw IP (`http://192.168.1.20:3000`). The same machine reached
  through a hostname plays them fine. `http://192-168-1-20.nip.io:3000` is public wildcard DNS
  that resolves to that IP. The app shows a one-tap **Switch** banner if you open it by IP, and
  the room's QR code / invite link already use the hostname.
- **Dev assets:** `next dev` only serves its scripts to allowed origins.
  `next.config.ts → allowedDevOrigins` includes this machine's LAN IPs, the private ranges and
  `*.nip.io`. Add more with `ALLOWED_DEV_ORIGINS`.
- **Sync server address:** if `NEXT_PUBLIC_SOCKET_URL` points at `localhost`, the browser
  rewrites it to the page's own host, so phones reach your sync server instead of themselves.
- **Firewall:** if Windows Firewall asks, allow Node.js on private networks (ports 3000 + 3001).

## Scripts

| Script | What it does |
|---|---|
| `npm run dev:all` | Next.js + sync server together (cross-platform), prints phone links |
| `npm run dev` / `npm run dev:socket` | Either one alone |
| `npm run build` | `prisma generate` + production build |
| `npm start` / `npm run start:socket` | Run the production builds |
| `npm run lint` / `npm run typecheck` | ESLint / `tsc --noEmit` |
| `npm run db:push` | Sync `prisma/schema.prisma` to the database |

## How listen-together works

Devices stay **~2–10 ms apart** in steady playback (measured: −4 ms between two Chrome instances).

1. **Shared timeline.** The host publishes *anchors*, e.g. "track T is at 42.000 s at server
   time S, playing". Every device, host included, derives its target position from the anchor
   and its NTP-calibrated clock.
2. **Precise position.** Positions come from the iframe's `currentTimeLastUpdated_` stamp, which
   is accurate to a few milliseconds (`src/lib/playerEngine.ts`).
3. **Scheduled starts.** Play, seek and track changes are anchored slightly in the future.
   Devices pre-buffer muted and start together, compensating their learned start-up latency.
4. **Inaudible drift correction.** Offsets above 10 ms are removed with a short 1.25× / 0.75×
   tempo pulse. Offsets above 700 ms trigger a full re-sync.
5. **Per-device control.** Guests report sync, volume, mute and local pause (`sync_report`).
   The host's `peer_command` (pause / resume / volume / mute / unmute / kick) is relayed to that
   device. A paused guest keeps tracking the timeline, so it resumes exactly in sync.

`src/lib/syncController.ts` holds the sync logic. For diagnostics, run
`localStorage.setItem('sf-debug','1')` and reload; `window.__sfSync.state()` and
`window.__sfSync.log()` then show the controller's state and log.

## Songs that can't be embedded

Some uploads refuse embedded playback (labels, region, raw-IP origins). When that happens the
player looks for another version of the same song, trying lyric/audio uploads first and then
the official Data API filter for *embeddable + syndicated* videos. It remembers the working
version on the device. If several songs in a row can't play, playback stops with a clear
message instead of skipping through the whole queue.

## Deploying

The Next.js app and the sync server are **two processes**:

- **Next.js** (Vercel or any Node host): set `DATABASE_URL`, optionally `YOUTUBE_API_KEY` and
  `UPSTASH_*`, and set `NEXT_PUBLIC_SOCKET_URL=https://<your-sync-server>`. Serve over HTTPS
  (session cookies are marked `Secure` on HTTPS).
- **Sync server** (a host that keeps a long-running Node process, e.g. Render, Fly.io, Railway;
  *not* serverless): `node server.js`, listening on `SOCKET_PORT` or `PORT`. Set
  `NODE_ENV=production` and `SOCKET_CORS_ORIGINS=https://<your-app-domain>`. `GET /health`.

Run `npm run db:push` against the production database whenever `schema.prisma` changes.

## Notes

- Catalogue data comes from YouTube Music's public web endpoints (no key), cached in memory
  per region (`MUSIC_REGION` overrides auto-detection). Playback always goes through
  YouTube's official IFrame player.
- The Now Playing visualizer is procedurally animated, because browsers don't allow reading
  audio samples from a cross-origin iframe.
- Accounts created before passwords existed still work on their original device and can add
  an email + password in **Settings → Account**.
- `GET /api/health` reports which integrations are configured (never their values).

## License

Personal project — all rights reserved. Music and artwork are streamed from YouTube and belong
to their respective owners.
