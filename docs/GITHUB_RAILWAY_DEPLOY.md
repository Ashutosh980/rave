# Deploy Rave Backend via GitHub + Railway

This guide puts your backend on a **public HTTPS URL** so anyone with the APK can join from any network.

## What you need

- GitHub account
- [Railway](https://railway.app) account (free tier works for testing)
- Git installed on your Mac

---

## Step 1 — Push code to GitHub

From the project root:

```bash
cd /Users/stoxbox/Desktop/Ashutosh/rave

git init
git add .
git commit -m "Initial commit: Rave watch-party Phase 1"

# Create repo on GitHub (replace YOUR_USERNAME)
gh repo create rave --public --source=. --remote=origin --push
```

**Without `gh` CLI:** create an empty repo at [github.com/new](https://github.com/new), then:

```bash
git remote add origin https://github.com/YOUR_USERNAME/rave.git
git branch -M main
git push -u origin main
```

---

## Step 2 — Deploy on Railway

1. Go to [railway.app](https://railway.app) → **Login with GitHub**
2. **New Project** → **Deploy from GitHub repo**
3. Select your `rave` repository
4. Railway may auto-detect the Dockerfile. If not, set:
   - **Root Directory:** leave empty (repo root)
   - **Dockerfile Path:** `backend/Dockerfile`
5. Under **Settings → Networking → Generate Domain**
6. Copy your public URL, e.g.:
   ```
   https://rave-production-a1b2.up.railway.app
   ```

### Test deployment

```bash
curl https://YOUR-RAILWAY-URL.up.railway.app/health
```

Expected: `{"status":"ok",...}`

---

## Step 3 — Build APK with your Railway URL

```bash
cd mobile

flutter build apk --target-platform android-arm64 --split-per-abi \
  --dart-define=API_BASE_URL=https://YOUR-RAILWAY-URL.up.railway.app
```

APK output:
```
mobile/build/app/outputs/flutter-apk/app-arm64-v8a-release.apk
```

Share this APK on WhatsApp / Drive. Friends only need the **Room ID** from the host.

---

## Step 4 — Use the app

1. Host: Create room → upload video → tap **Share** for Room ID
2. Friends: Install APK → Join room with Room ID
3. Everyone watches in sync + chat

---

## Persistent storage (rooms and videos)

Railway’s default disk is **ephemeral**: without a volume, every redeploy deletes all rooms and videos.

To keep them across deploys and restarts:

1. Railway project → your service → **Volumes**
2. Add volume mounted at `/app/storage/videos`
3. Redeploy

Room state (`rooms.json`) is saved in the same folder (set by `ROOMS_FILE` in the Dockerfile), so this one volume keeps both. After a redeploy the logs should show `Loaded N room(s) from /app/storage/videos/rooms.json`.

---

## Redeploy after code changes

```bash
git add .
git commit -m "Your change"
git push
```

Railway auto-redeploys from GitHub.

---

## Troubleshooting

| Problem | Fix |
|---------|-----|
| `Application failed to respond` | Check Railway logs; ensure `PORT` env is set (Railway sets it automatically) |
| Socket not connecting | Use `https://` URL in app, not `http://` |
| Upload fails | Check `MAX_VIDEO_SIZE_MB` (default 2048). Free tier has limited disk |
| Health works but video 404 | Host must upload video after deploy; storage is per-server instance |

---

## Environment variables (Railway → Variables)

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | (Railway sets) | Server port |
| `HOST` | `0.0.0.0` | Bind address |
| `MAX_VIDEO_SIZE_MB` | `2048` | Max upload size |
| `VIDEO_STORAGE_DIR` | `/app/storage/videos` | Video storage path |
| `ROOMS_FILE` | `/app/storage/videos/rooms.json` | Saved room state; keep it on the volume |
| `PERSIST_DEBOUNCE_MS` | `1000` | Room changes within this window are saved in one write |
| `TRUST_PROXY` | `1` (Dockerfile) | Number of reverse proxies in front of the app, so rate limits see the real client IP. Railway: `1`. Leave unset with no proxy, or clients can fake their IP |
| `CORS_ORIGINS` | not set | Web origins allowed to use the API from a browser, comma-separated (e.g. `https://rave.example.com`). Not needed for the mobile app. `*` allows every site; avoid in production |
| `TURN_URLS`, `TURN_USERNAME`, `TURN_CREDENTIAL`, `TURN_SECRET`, `TURN_TTL_SECONDS`, `STUN_URLS` | not set (STUN only) | Relay server for live streaming; see `docs/LIVE_STREAM.md` |
