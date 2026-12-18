# Hosting the game server

How to run the server where players can reach it. It is one Node process that serves the game's files, runs every
world, and keeps everything in one SQLite database. The plan this belongs to is
[PC-009](content/PC-009-multiplayer-and-cosmetics.md), phase 1.

## What it needs

- **One machine, one process.** The worlds live in that process's memory and the database is a single file, so run
  exactly one copy. Don't scale it out to several machines or let a host start a second copy while the first runs.
  One process holds many hundreds of ships (README, "Multiplayer"); a small server with 1 to 2 GB of memory is
  plenty to start.
- **A disk that survives restarts and redeploys**, mounted at `/data` in the container (or set `DATA_DIR`). The
  database (`pirate.db`, with its `-wal` and `-shm` files) and the daily copies (`backups/`) live there.
- **HTTPS.** Players reach it at `https://your-domain`, and the game then talks over `wss://` by itself
  (`src/client/net.js`). Let the host's load balancer or a reverse proxy (such as Caddy) handle the certificate.
  Behind a proxy, set `TRUST_PROXY=1` so the rate limits count each player's own address.
- **Node 22.5 or newer**, for its built-in SQLite. The container brings its own.

## Settings

| Variable | Set it to | What it does |
| --- | --- | --- |
| `PRODUCTION` | `1` | A public server: debug orders (spawning ships, free gear) are refused. |
| `DATA_DIR` | `/data` (the container's default) | Where the database and backups live. |
| `PORT` | `8080` (the default) | The port the server listens on inside the machine. |
| `TRUST_PROXY` | `1` behind a proxy or load balancer | Read the player's address from `X-Forwarded-For`. |
| `RESEND_API_KEY` | your Resend key | Sends the sign-in codes by email. Keep it in the host's secret settings, never in the repository. |
| `MAIL_FROM` | `Pirate Project <captains@your-domain>` | The sender, on a domain verified with Resend. |
| `BACKUP_KEEP` | `14` (the default) | How many daily copies to keep. |
| `NEW_ACCOUNTS` | `3` (the default) | New accounts one address may make in a day, against throwaway captains. |

Without `RESEND_API_KEY`, codes are printed in the server's log instead of emailed: fine for testing, not for
players.

## Running it

With the container (any host that runs Docker images and gives them a volume):

```bash
docker build -t pirate-project .
```

```bash
docker run -d --name pirate -p 8080:8080 -v pirate-data:/data -e PRODUCTION=1 -e TRUST_PROXY=1 --restart unless-stopped pirate-project
```

Without a container, on a machine with Node 22:

```bash
npm ci --omit=dev
```

```bash
PRODUCTION=1 DATA_DIR=/var/lib/pirate node server/server.js
```

The container answers `GET /healthz` with `{"ok":true,...}` and has a health check built in; point the host's
health check there too.

Stopping it with SIGTERM (what `docker stop` and most hosts send) saves everything first and logs "Saved. Fair winds."
Give it a few seconds before the host kills it.

## Moving an older server over

A data folder from before the database (with `profiles.json`, `accounts.json` and so on) is brought in on the first
start: the files are read into `pirate.db` and renamed `<name>.imported`. The log says so.

## Backups

The server writes a consistent copy of the database once a day to `DATA_DIR/backups/pirate-YYYY-MM-DD.db` and keeps
the newest `BACKUP_KEEP`. Those copies sit on the same disk, so also copy them off the machine: the host's volume
snapshots, or a daily job that uploads the newest copy to storage elsewhere. To restore, stop the server, put a copy
in place as `pirate.db` (removing `pirate.db-wal` and `pirate.db-shm`), and start it again.

## Before opening it to players

- [ ] `PRODUCTION=1` is set (the start-up log ends "production: debug orders refused").
- [ ] The site loads over HTTPS, and a voyage connects (the game reaches the server over `wss://`).
- [ ] A sign-in code arrives by email from your own domain.
- [ ] The volume survives a redeploy: sign in, redeploy, and the captain is still there.
- [ ] Backups are being copied off the machine.
- [ ] Only one copy of the server runs.
