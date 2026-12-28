<p align="center">
  <a href="https://deploykit.es"><img src=".github/images/logo.svg" alt="DeployKit" width="260" /></a>
</p>

<h1 align="center">Your own cloud, one <code>git push</code> away.</h1>

<p align="center">
  Open-source, self-hosted PaaS: an alternative to Vercel, Heroku and Netlify on your own servers.<br>
  Deploy apps, databases, Docker Compose stacks and game servers, with SSL, previews, logs and backups.
</p>

<p align="center">
  <a href="https://github.com/deploykithq/deploykit/releases"><img src="https://img.shields.io/github/v/release/deploykithq/deploykit?style=flat-square&color=6366f1" alt="Latest release" /></a>
  <a href="https://github.com/deploykithq/deploykit/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/deploykithq/deploykit/ci.yml?branch=master&style=flat-square&label=CI" alt="CI" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/deploykithq/deploykit?style=flat-square" alt="MIT license" /></a>
  <a href="https://github.com/deploykithq/deploykit/stargazers"><img src="https://img.shields.io/github/stars/deploykithq/deploykit?style=flat-square&color=f5c518" alt="GitHub stars" /></a>
</p>

<p align="center">
  <a href="https://deploykit.es">Website</a> &middot;
  <a href="https://deploykit.es/docs">Docs</a> &middot;
  <a href="#installation">Installation</a> &middot;
  <a href="#features">Features</a> &middot;
  <a href="https://github.com/deploykithq/deploykit/discussions">Discussions</a> &middot;
  <a href="#contributing">Contributing</a>
</p>

<p align="center">
  <img src=".github/images/dashboard.webp" alt="DeployKit dashboard with running applications, databases, recent deployments and activity" width="900" />
</p>

## Quick start

On a Linux VPS with Node.js >= 20 and a domain pointing to it:

```bash
sudo npx @deploykit/cli install --domain deploy.example.com --email you@example.com
```

Open your domain, sign in, connect a repository and push. The [quickstart](https://deploykit.es/docs/quickstart) takes you to your first deployed app.

## Why DeployKit

- **Plain Docker underneath.** No Swarm, no Kubernetes: just Docker, Compose and Traefik. Uninstall DeployKit and your containers keep running.
- **Runs on a small VPS.** 1 vCPU and 1 GB of RAM are enough to start. Add more servers over SSH later.
- **Failed deploys roll themselves back.** If the new version does not start, or fails a required health check, DeployKit goes back to the previous image.
- **Operations included.** Metrics history, alerts, searchable logs, scheduled tasks, vulnerability scanning and a public status page.
- **Built for teams.** Admin, Operator and Viewer roles with per-project overrides, secrets hidden from anyone who should not see them, and an audit log.
- **Your instance as a YAML file.** Export projects, apps, databases and stacks, keep the file in Git, and import it on a fresh server.
- **Game servers next to your apps.** Minecraft, Valheim, CS2, Terraria and more, with mods, a live console and world backups.

DeployKit is pre-1.0 and younger than Coolify, Dokploy or CapRover. An app runs on one server, with no clustering. The [full comparison](https://deploykit.es/blog/deploykit-vs-coolify-vs-dokploy-vs-caprover) says where each one fits better, and where DeployKit is behind.

## Screenshots

| Monitoring | One-click templates |
|---|---|
| <img src=".github/images/monitoring.webp" alt="CPU, memory, disk and network history of an application" /> | <img src=".github/images/templates.webp" alt="Template catalogue with Gitea, Grafana, Metabase and others" /> |

<p align="center">
  <img src=".github/images/game-servers.webp" alt="Game server catalogue with Counter-Strike 2, Eco, Minecraft and Project Zomboid" width="460" />
</p>

<p align="center"><sub>Screenshots show sample data.</sub></p>

## Features

**Deploy**
- From GitHub, GitLab, any Git repository or a Docker image, with [Nixpacks, a Dockerfile or Cloud Native Buildpacks](https://deploykit.es/docs/applications)
- Automatic deploys on push, and [preview environments](https://deploykit.es/docs/preview-deployments) for pull and merge requests
- [GitHub App](https://deploykit.es/docs/github-app): private repositories without personal tokens, and commit statuses
- [Custom domains](https://deploykit.es/docs/domains) with automatic Let's Encrypt certificates
- One-click rollbacks, replicas, autoscaling by CPU or memory, and maintenance mode
- [Remote servers](https://deploykit.es/docs/servers) over SSH

**Data and stacks**
- One-click [PostgreSQL, MySQL, MariaDB, MongoDB and Redis](https://deploykit.es/docs/databases), with scheduled backups and restore
- Whole [Docker Compose stacks](https://deploykit.es/docs/templates), with routing, logs and metrics per service
- Templates from a [community catalogue](https://github.com/deploykithq/deploykit-templates): n8n, Grafana, Gitea, Umami, Vaultwarden, Uptime Kuma and more
- Environment variables encrypted at rest with AES-256-GCM

**Operate**
- Live and historical [CPU, memory, disk and network metrics](https://deploykit.es/docs/monitoring), with alert rules
- Real-time build, deploy and container logs, and a web terminal
- [Scheduled tasks](https://deploykit.es/docs/scheduled-tasks) and one-off commands in isolated containers
- Optional Trivy scan of every image built on the local server
- Public [status pages](https://deploykit.es/docs/status-pages)
- [Notifications](https://deploykit.es/docs/notifications) to Discord, Slack, Telegram, email or a webhook

**Govern**
- [Global and per-project roles](https://deploykit.es/docs/users-rbac), and an [audit log](https://deploykit.es/docs/audit-logs)
- [Export and import](https://deploykit.es/docs/export-import) of the whole instance as YAML
- API tokens for scripts and AI agents, read-only or read and write

**Game servers** ([docs](https://deploykit.es/docs/game-servers))
- Minecraft: Java Edition, Terraria, tModLoader, Valheim, Counter-Strike 2, Project Zomboid and Eco
- Mods from Modrinth, CurseForge and the Steam Workshop, depending on the game
- Settings form, file manager and world backups, and a live console where the game has one
- They run on the local server only, in a network isolated from your apps

---

## Installation

DeployKit is installed and managed with the [`@deploykit/cli`](https://github.com/deploykithq/deploykit-cli) command-line tool. Install it on your VPS (Ubuntu/Debian/RHEL/Alpine) with Node.js >= 20:

```bash
npm install -g @deploykit/cli
sudo deploykit install --domain deploy.example.com --email you@example.com
```

Or run it one-shot via `npx`, no global install:

```bash
sudo npx @deploykit/cli install --domain deploy.example.com --email you@example.com
```

With all options:

```bash
sudo deploykit install \
  --domain deploy.example.com \
  --email you@example.com \
  --admin-email admin@example.com \
  --admin-password yourpassword
```

Run `deploykit install` with no `--domain`/`--email` in a terminal to drop into interactive prompts.

The CLI will:
1. Install Docker and Docker Compose (if not present)
2. Clone DeployKit to `/opt/deploykit`
3. Generate all secrets (JWT, encryption keys)
4. Start all services behind Traefik with auto-SSL
5. Create your admin account

**Requirements:** Linux VPS with 1 vCPU, 1 GB RAM, 10 GB disk, Node.js >= 20, and ports 80/443 open.

<details>
<summary><b>Update, logs, restart and uninstall</b></summary>

### Update

```bash
sudo deploykit update
```

Database migrations run at startup. If the API container fails to start with
`relation "users" already exists`, the database was created by an old fallback
that left no migration bookkeeping; repair it once with

```bash
sudo scripts/repair-migration-state.sh
```

### Other commands

```bash
deploykit status      # list running containers
deploykit logs        # stream live logs
sudo deploykit restart # restart all services
```

### Uninstall

```bash
sudo deploykit uninstall --yes                # keep data volumes
sudo deploykit uninstall --yes --delete-data  # also wipe Postgres/Redis volumes and backups
```

User-deployed containers are not affected by uninstall.

</details>

---

## How It Works

```
Push to GitHub/GitLab
        │
        ▼
  Webhook received ──▶ Verify signature ──▶ Match app by repo + branch
        │
        ▼
  Queue deploy job (BullMQ/Redis)
        │
        ▼
  Deploy Worker
   ├── git clone --depth 1
   ├── Detect build strategy (Nixpacks / Dockerfile / Buildpacks)
   ├── docker build ──▶ tag as deploykit/{name}:{commit}
   ├── Stop previous container
   ├── Start new container with env vars + Traefik labels
   ├── Run health check (HTTP/TCP)
   └── Update status ──▶ Socket.IO ──▶ Dashboard refreshes
        │
        ▼
  App live at https://your-domain.com (auto-SSL)
```

---

## Development

### Prerequisites

- [Node.js](https://nodejs.org/) >= 20
- [pnpm](https://pnpm.io/) >= 9
- [Docker](https://www.docker.com/)

### Setup

```bash
git clone https://github.com/deploykithq/deploykit.git
cd deploykit
pnpm install
```

```bash
cp .env.example .env
# Edit .env — generate secrets with: openssl rand -hex 32
```

```bash
docker compose up -d          # Start PostgreSQL, Redis, Traefik
pnpm db:migrate               # Run migrations
pnpm dev                      # Start API + Web dev servers
```

| Service   | URL                     |
|-----------|-------------------------|
| Dashboard | http://localhost:5173   |
| API       | http://localhost:3001   |
| Traefik   | http://localhost:8080   |

### Manual Production Deploy

```bash
cp .env.production .env
# Edit .env with your domain and secrets
docker compose -f docker-compose.prod.yml up -d --build
```

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | React 19, Vite, Tailwind CSS v4, TanStack Router, Zustand |
| API | Fastify, tRPC, Socket.IO |
| Database | PostgreSQL 16, Drizzle ORM |
| Queue | BullMQ, Redis 7 |
| Containers | Docker (Dockerode), Traefik v3 |
| Build | Nixpacks, Dockerfile, Cloud Native Buildpacks |
| Auth | JWT with refresh token rotation, bcrypt |
| Encryption | AES-256-GCM for secrets at rest |

---

## Configuration

### Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `DATABASE_URL` | PostgreSQL connection string | — |
| `REDIS_URL` | Redis connection string | — |
| `REDIS_PASSWORD` | Production only (`docker-compose.prod.yml`): Redis password, required. Hex only (`openssl rand -hex 32`) | — |
| `JWT_SECRET` | Secret for signing access tokens | — |
| `JWT_REFRESH_SECRET` | Secret for signing refresh tokens | — |
| `ENCRYPTION_KEY` | 64-char hex key for AES-256-GCM (`openssl rand -hex 32`) | — |
| `API_PORT` | API server port | `3001` |
| `WEB_PORT` | Dashboard port | `5173` |
| `WEBHOOK_SECRET` | HMAC secret for GitHub/GitLab webhooks. Optional once a GitHub App is registered | — |
| `WEB_URL` | Public URL of the dashboard. Required to register a GitHub App | `http://localhost:5173` |
| `AUDIT_RETENTION_DAYS` | Days to keep audit logs before cleanup | `90` |

---

## Contributing

Bug reports, ideas and pull requests are welcome.

- **Add a template.** It is the easiest first contribution: a `docker-compose.yml` and a `template.json` in [deploykit-templates](https://github.com/deploykithq/deploykit-templates/blob/master/CONTRIBUTING.md). Once merged, it reaches every install without a new release.
- **Work on DeployKit.** Read [CONTRIBUTING.md](CONTRIBUTING.md) and the [open issues](https://github.com/deploykithq/deploykit/issues).
- **Ask or suggest something** in [Discussions](https://github.com/deploykithq/deploykit/discussions).
- **Found a vulnerability?** Follow [SECURITY.md](SECURITY.md), not a public issue.

If DeployKit is useful to you, a star helps other people find it.

---

## License

[MIT](LICENSE)