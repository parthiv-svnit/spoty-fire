# Deploying Spoty-Fire to Vercel

Spoty-Fire runs as **two processes**, and only one of them can live on Vercel:

| Part | What it is | Where it runs |
|---|---|---|
| **Web app** | Next.js (pages + `/api/*` routes) | **Vercel** |
| **Sync server** | `server.js` — Socket.io for listen-together rooms | A host that keeps a Node process running: **Render**, Railway or Fly.io |

Vercel functions are serverless and cannot hold WebSocket connections open, so `server.js`
has to run somewhere else. Everything except listen-together works with the web app alone.

You will set up, in order:

1. A PostgreSQL database (Neon) — for accounts, playlists, likes, follows
2. Upstash Redis — *optional*, for room PINs
3. The sync server on Render
4. The web app on Vercel
5. Final wiring (CORS + the database tables)

> **Every service is optional.** With no database the app still deploys: search, playback,
> albums, artists and lyrics work, and account pages explain that accounts are unavailable.

---

## 0. Before you start

- The code is pushed to GitHub (`parthiv-svnit/spoty-fire`).
- It builds locally: `npm run build` exits with code 0.
- You have free accounts on [Vercel](https://vercel.com), [Neon](https://neon.tech) and
  [Render](https://render.com) (sign in with GitHub to make linking easier). For PINs that work across server restarts, also sign up for [Upstash](https://upstash.com).

---

## 1. Create the database (Neon)

1. In Neon, click **New Project**. Name it `spoty-fire` and pick the region closest to your
   users. Vercel's default region is `iad1` (US East), so **AWS US East 1** is a good match.
2. Open **Dashboard → Connect**. Copy **two** connection strings:
   - **Pooled** connection (the host contains `-pooler`) → this is `DATABASE_URL`
   - **Direct** connection (turn *Connection pooling* off) → this is `DATABASE_URL_UNPOOLED`
3. Keep both strings somewhere safe. They contain your database password.

The app detects `*.neon.tech` and uses Neon's serverless driver automatically.

### Create the tables

Run this once from your machine, and again whenever `prisma/schema.prisma` changes:

```bash
# in the project folder; put the two URLs in .env.local first, or inline them:
DATABASE_URL="<pooled url>" DATABASE_URL_UNPOOLED="<direct url>" npm run db:push
```

You should see `Your database is now in sync with your Prisma schema.`

> On Windows PowerShell, set the variables first:
> `$env:DATABASE_URL="<pooled>"; $env:DATABASE_URL_UNPOOLED="<direct>"; npm run db:push`

---

## 2. Create Redis (Upstash) — optional

Skip this step if you don't need it. Without Redis, room PINs are stored in the sync
server's memory, which is fine for a single sync server.

1. In Upstash, click **Create Database**. Choose the type **Redis** and the region nearest your sync server.
2. Open the database. Under **REST API**, copy `UPSTASH_REDIS_REST_URL` and
   `UPSTASH_REDIS_REST_TOKEN`.

---

## 3. Deploy the sync server (Render)

1. In Render, click **New → Web Service** and connect the `spoty-fire` GitHub repo.
2. Settings:

   | Field | Value |
   |---|---|
   | Name | `spoty-fire-sync` |
   | Runtime | Node |
   | Branch | `main` |
   | Build command | `npm ci` |
   | Start command | `node server.js` |
   | Health check path | `/health` |

3. **Environment** variables:

   | Key | Value |
   |---|---|
   | `NODE_ENV` | `production` |
   | `SOCKET_CORS_ORIGINS` | `https://spoty-fire.vercel.app` *(your Vercel URL; you can fix it in step 5)* |
   | `UPSTASH_REDIS_REST_URL` | from step 2 (optional) |
   | `UPSTASH_REDIS_REST_TOKEN` | from step 2 (optional) |

   Don't set `PORT`. Render provides it, and `server.js` uses it automatically.
4. Click **Create Web Service**. When it is live, open `https://<name>.onrender.com/health`. It
   should return `{"ok":true,"sessions":0,"redis":…}`.
5. Copy the service URL, e.g. `https://spoty-fire-sync.onrender.com`. You'll need it next.

> **Free tier note:** Render's free web services go to sleep after ~15 minutes without
> traffic, and the first connection after that takes ~30–60 s. A paid instance (or Railway /
> Fly.io) keeps rooms instant and stable.

---

## 4. Deploy the web app (Vercel)

1. In Vercel, click **Add New… → Project** and **Import** the `spoty-fire` repository.
2. Vercel detects **Next.js** automatically. Leave these at their defaults:
   - Build command: `npm run build` (it runs `prisma generate` and then `next build`)
   - Install command: `npm install`
   - Output directory: default
   - Node.js version (Settings → General): **20.x or newer**
3. Open **Environment Variables** and add the following (scope: *Production*, and also
   *Preview* if you want preview deployments to work):

   | Key | Value | Required? |
   |---|---|---|
   | `NEXT_PUBLIC_SOCKET_URL` | `https://spoty-fire-sync.onrender.com` (step 3) | **Yes**, for listen-together |
   | `NEXT_PUBLIC_APP_URL` | `https://spoty-fire.vercel.app` (your final domain) | Recommended |
   | `DATABASE_URL` | Neon **pooled** URL | For accounts |
   | `DATABASE_URL_UNPOOLED` | Neon **direct** URL | For accounts |
   | `UPSTASH_REDIS_REST_URL` | from step 2 | Optional |
   | `UPSTASH_REDIS_REST_TOKEN` | from step 2 | Optional |
   | `YOUTUBE_API_KEY` | Google Cloud → APIs → *YouTube Data API v3* key | Optional |
   | `MUSIC_REGION` | e.g. `IN`, `US` — leave empty to detect per visitor | Optional |

   ⚠️ Next.js bakes `NEXT_PUBLIC_*` values into the build. **If you change one, redeploy.**
   If you skip `NEXT_PUBLIC_SOCKET_URL`, the browser looks for the sync server at
   `<your-domain>:3001`, which doesn't exist on Vercel.
4. Click **Deploy**. The build should finish with no errors.
5. Open the deployment URL. Check that:
   - the Home page loads charts and new releases,
   - search works and songs play,
   - `https://<your-app>/api/health` shows which services are configured. It reports only
     whether each one is configured, never the values.

---

## 5. Final wiring

1. **CORS:** if your Vercel URL is different from what you put in `SOCKET_CORS_ORIGINS` in
   step 3, update it in Render. You can list several URLs separated by commas, e.g.
   `https://spoty-fire.vercel.app,https://music.example.com`. Render restarts the service
   automatically.
2. **Tables:** make sure you ran `npm run db:push` against Neon (step 1).
3. **Test listen-together:** open `/sync` on one device and click **Host**. On a phone, scan the QR code or enter the PIN.
   The host's device list should show the phone with its sync accuracy.

---

## 6. Custom domain (optional)

1. In Vercel, go to **Project → Settings → Domains** and add your domain. Then add the DNS records Vercel shows.
2. Update `NEXT_PUBLIC_APP_URL` in Vercel and **redeploy**.
3. Add the new origin to `SOCKET_CORS_ORIGINS` on Render.
4. Optionally, give the sync server a subdomain too, e.g. `sync.example.com`, via Render's
   **Custom Domains**. Then update `NEXT_PUBLIC_SOCKET_URL` and redeploy Vercel.

---

## Updating

- **Code:** `git push origin main`. Vercel and Render both redeploy automatically.
- **Schema change:** run `npm run db:push` against the production database **before or right
  after** pushing. Until you do, the API returns a clear 503 instead of crashing.
- **Preview deployments:** every branch or PR gets its own Vercel URL. To use listen-together
  there, add that URL (or your preview domain) to `SOCKET_CORS_ORIGINS`.

---

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| "Accounts are unavailable" | `DATABASE_URL` is missing in Vercel → add it and redeploy |
| API returns 503 "Database schema is out of date" | Run `npm run db:push` against Neon |
| Listen-together shows *Connecting…* forever | `NEXT_PUBLIC_SOCKET_URL` is wrong or unset (redeploy after you fix it), or Render is asleep (wait ~1 min) |
| Sync server logs `Origin … not allowed` | Add that exact origin (scheme + host, no trailing slash) to `SOCKET_CORS_ORIGINS` |
| Can't stay signed in | The site must be served over HTTPS (Vercel does this by default). Session cookies are `Secure` |
| Some songs say they can't be played | The upload blocks embedding. The player looks for another version automatically; adding `YOUTUBE_API_KEY` improves how often it finds one |
| Build fails at `prisma generate` | Make sure Vercel uses Node ≥ 20.9 and that `npm install` ran (it triggers `postinstall`) |
| Charts are for the wrong country | Set `MUSIC_REGION` (e.g. `IN`) and redeploy |

## Environment variable checklist

**Vercel (web app):** `NEXT_PUBLIC_SOCKET_URL`, `NEXT_PUBLIC_APP_URL`, `DATABASE_URL`,
`DATABASE_URL_UNPOOLED`, *(optional)* `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`,
`YOUTUBE_API_KEY`, `MUSIC_REGION`

**Render (sync server):** `NODE_ENV=production`, `SOCKET_CORS_ORIGINS`, *(optional)*
`UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`
