# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What is DeployKit

A self-hosted PaaS (open-source Vercel/Heroku alternative) for deploying applications and databases on your own infrastructure. MIT licensed.

## Architecture

**Monorepo** (pnpm workspaces) with three packages:

- **`apps/api`** — Fastify 5 backend with tRPC 11 RPC layer, Drizzle ORM (PostgreSQL), BullMQ workers (Redis), Socket.IO for real-time logs, Dockerode for container management
- **`apps/web`** — React 19 SPA with TanStack Router (file-based), TanStack React Query, Zustand auth store, Tailwind CSS 4, Vite 6
- **`packages/shared`** — Zod validation schemas and TypeScript types shared between API and web

### Backend structure (`apps/api/src/`)

- **`index.ts`** — Server entry: Fastify setup, CORS, security headers, rate limiting, tRPC adapter, Socket.IO, webhook routes, worker startup
- **`trpc.ts`** — tRPC context (db, user, ip, apiToken) and middleware: `publicProcedure`, `protectedProcedure`, `adminProcedure`, `operatorProcedure`, `sessionProcedure`, `adminSessionProcedure`
- **`modules/`** — Business modules in clean architecture, one folder each (see below), which hold every router: `projects` (`project.*`, `projectMember.*`), `applications` (`application.*`), `databases` (`database.*`), `compose` (`compose.*`, `template.*`), `game-servers` (`gameServer.*`, `settings.*`), `tasks` (`task.*` and its worker), `servers` (`server.*`, `sshKey.*`), `github` (`github.*`), `webhooks` (`/api/webhooks/*`, no tRPC) `accounts` (`auth.*`, `user.*`, `apiToken.*`), `notifications` (`notification.*`), `config` (`config.*`), `terminal` (the web shell, over Socket.IO) and `monitoring` (`metrics.*`, `logs.*`, `status.*`, `dashboard.*`, `audit.*`)
- **`shared/`** — What modules share: `DomainError`, the project-role rules, the `ProjectAccess` and `AuditLog` ports, the `Actor`; and in `infrastructure/`, Docker (`docker/`), SSH (`ssh/`), `docker compose` (`compose/`), the template registry (`registry/`), Redis (`redis/`), queues and cron (`queue/`), Socket.IO (`realtime/`), what every request goes through (`http/`), encryption, SSRF and redaction (`security/`), the audit log (`audit/`) and what deployments share (`deployments/`)
- **`routers/`** — `index.ts` assembles `appRouter` out of the modules' routers
- **`db/schema/`** — Drizzle table definitions with relations

### Modules (clean architecture)

Modules follow <https://dev.to/kubabuilds/clean-architecture-in-nestjs-a-practical-guide-101p>,
adapted to Fastify + tRPC. `modules/projects` is the reference:

```
modules/projects/
  domain/          project.entity.ts, project.repository.ts (port), project-services.ts (port), …
  application/
    commands/      create-project.command.ts + create-project.handler.ts, …
    queries/       get-project.query.ts + get-project.handler.ts, project.read-model.ts (port), …
  infrastructure/
    persistence/   drizzle-project.repository.ts, drizzle-project.read-model.ts, …
    runtime/       Docker and queue adapters
    trpc/          projects.router.ts, dto/*.dto.ts
  projects.module.ts
  projects.api.ts  what other modules may use of it
```

Dependencies point inwards only: `infrastructure` → `application` → `domain`.
The two inner layers import nothing but each other and their `shared/`
counterparts — not even a type from `db/` or a package.
`test/architecture.test.ts` fails otherwise.

**Imports are written `@/…`** (`apps/api/src`), or `./x` for a file of the same
folder; never `../`. In tests, `@test/…` is `apps/api/test`. The same test checks
`src/`. The alias is in four places: `tsconfig.json`, `vitest.config.ts`,
`entrypoint.sh` (`tsx --tsconfig`, as it starts from `/app`) and
`apps/web/tsconfig.json`, which reads the type of `appRouter` from the API's
source: a new top-level folder in `src/` has to be added there. The files of
`db/schema/` only use `./`: `drizzle-kit` does not know the alias.

- **Domain** — entities hold the rules and change only through their methods;
  `toState()` gives a plain copy. Ports are interfaces here.
- **Commands** load an entity, call it, save it and audit. Project-level
  authorization is the handler's job. They refuse with `DomainError`, which
  `trpc.ts` translates into the `TRPCError` of the same code; a tRPC `ctx` is
  structurally an `Actor`.
- **Queries** skip entities and read a view through a read-model port, whose
  adapter strips secrets.
- **Repositories** map with private `toDomain` / `toOrm`. `save` writes only
  the changed columns, so simultaneous edits do not undo each other.
- **Routers** pick the procedure builder, validate the DTO and run one handler.
- **`<name>.api.ts`** is the only door of a module: others import it, never its
  insides. Only a `.module.ts`, or a file outside the modules, may also import
  another `.module.ts`. `shared/` imports no module. There is no `services/` or
  `lib/` folder: what a file does belongs to a module or to a subject of
  `shared/infrastructure/`. The same test checks it.
- **`<name>.module.ts`** is the composition root, the only file that knows every
  layer. It replaces Nest's DI container: handlers are plain classes, called
  directly rather than through a command bus, which would lose tRPC's types.

Tests live in `apps/api/test/`, never in `src/`, under the path of what they
test (`src/shared/infrastructure/queue/cron.ts` →
`test/shared/infrastructure/queue/cron.test.ts`). In-memory ports are in
`test/modules/<name>/application/in-memory.ts` and helpers in `test/support/`.
`tsconfig.json` checks the types of both folders; `tsconfig.build.json` builds
only `src/`.

To move a router into a module, first write `<name>.contract.test.ts` against
the *existing* router, through `appRouter` on `createTestDb()`
(`test/support/test-db.ts`: an in-memory PostgreSQL built by the real migrations), and
see it pass. Then move the code without editing that test.

### Authorization & RBAC (READ BEFORE TOUCHING ANY ROUTER)

DeployKit has **two independent authorization layers**. Getting this wrong causes
privilege escalation or cross-project data leaks (IDOR), so follow it exactly.

**1. Global role** (`users.role`: `admin` | `operator` | `viewer`) — enforced by the
procedure builder in `trpc.ts`:
- `adminProcedure` → global admins only (user management, servers, audit log, project delete).
- `operatorProcedure` → operator+ (instance-level actions like creating projects).
- `protectedProcedure` → **only checks that the request is authenticated.** It does NOT
  check any role.
- The role is loaded from the DB in `createContext` using the JWT's `userId` only — the
  token never carries the role, so it can't be forged. **Never accept `role` (or any
  privilege field) from client input** (e.g. `auth.updateProfile` accepts `email` only).

**2. Project role** (`project_members.role`, per-project) — enforced **inside the handler**
(or, in a module, inside the use case) via the lookups of
`modules/projects/projects.api.ts` and the rules of `shared/domain/project-role.ts`:
- `getProjectRole(user, projectId)` / `getProjectRoleByAppId(user, appId)` /
  `getProjectRoleByDbId(user, dbId)` / `getProjectRoleByComposeId(user, stackId)` →
  returns the effective role or `null` (no access).
  Global admins always resolve to `admin`.
- Gate with `canView` (any member), `canOperate` (operator+), `isAdmin`, `canViewSecrets`
  (decrypt env vars / connection strings). For `serviceId`-keyed endpoints
  (metrics/logs) use `canViewService` / `serviceRole` from `projects.api.ts`.

**THE CRITICAL RULE:** almost every `application.*`, `database.*`, `compose.*`, and
`projectMember.*` procedure is a `protectedProcedure`, so the real authorization lives **inside the handler**.
Any such procedure that touches a project-scoped resource MUST resolve the caller's project
role and reject when it's `null` — **including read-only queries** (logs, stats, deployments,
backups all leak data). A missing check = IDOR: any logged-in user reads/acts on another
project's resources by ID. Mirror the pattern in `application.byId`:

```ts
const role = await getProjectRoleByAppId(ctx.user, input.id);
if (!role) throw new TRPCError({ code: "NOT_FOUND", message: "Application not found" });
// for operator-only actions: if (!canOperate(role)) throw FORBIDDEN
```

Return **`NOT_FOUND`** (not `FORBIDDEN`) to non-members so existence isn't revealed; use
`FORBIDDEN` only when the caller IS a member but lacks the required level. When adding or
reviewing a router procedure, the checklist is: (1) correct procedure builder, (2) project-role
resolved and rejected on `null`, (3) right level (`canOperate`/`isAdmin`/`canViewSecrets`),
(4) secrets never returned to non-`canViewSecrets` callers, (5) the same applies to queries,
not just mutations.

### Docker, here and over SSH

`shared/infrastructure/docker/`. `getDockerForServer(serverId)` gives a
`LocalDocker` (dockerode) or a `RemoteDocker` (the command line over SSH). Both
are a `DockerHost` (`docker-host.ts`), made of `ContainerHost`, `ImageHost` and
`OneOffRunner`: ask for the smallest one that is enough. Checking `isRemote`
narrows the type, so nothing has to be cast; `RemoteDocker.shell` runs whatever
is not about containers.

- **Both have to do the same**, and only their tests say so: what is changed in
  one is changed in the other. `remote-docker.contract.test.ts` runs against a
  real SSH server (`test/support/ssh-server.ts`), which records the commands.
- **Nothing is removed until its replacement can start**: `prepareImage` goes
  before any removal, and with `skipPull` it rejects a missing image instead of
  looking for it on Docker Hub, where anybody could have taken its name.
- **A container is told to stop before it is removed**, never just `rm -f`.
- **Whatever goes into a remote command is escaped** (`shellEscape`), and Docker
  is called through `shell.docker`, which adds `sudo` for users other than root.
- **`umask 077` is only for the file it protects**, in a subshell: files cloned
  under it would be unreadable for the user of the image.

### Deploying an application

`RunDeploymentHandler` (`modules/applications/application/jobs/`) carries out a
job of the `deploy` queue; `infrastructure/source/` clones and builds, in a
`LocalWorkspace` or a `RemoteWorkspace`, and `DockerApplicationRuntime` starts
it. Rules that are easy to break:

- **The application is read again once it is built**: building takes minutes,
  and what was edited meanwhile must count.
- **A remote checkout has no folder shared with others** in `/tmp`: it would
  belong to the first SSH user who deploys, and no other could write in it.
- **A checkout is always discarded**, on a remote server too: its `.env` holds
  the decrypted environment. The clone token is taken out of `.git/config`,
  which ends up in the build context.
- **The environment is not passed as build arguments**: they stay in the image.
- **The scan never stops a deployment**; the health check only if it is
  `required`; a volume that is missing from the container always does.
- **What does not work gives way to what ran before**: if it does not start or
  fails a required check, `goBack` runs the previous image, with today's
  settings, and the application stays `running`. Not if it is the same image.
- **A health check without a domain, or by TCP, asks the container itself**
  (`network-health-probe.ts`). Never `localhost` from inside a container: that
  is the API. A remote server's TCP port is tried from there, over SSH.
- **The nightly image cleanup counts images that worked**, not deployments, or
  a few failures in a row would leave nothing to roll back to. It also keeps
  those of deployments under way, which have no container yet.

### Metrics, logs and cleanups

Work the API repeats by itself goes through `repeat` / `repeatDaily`
(`shared/infrastructure/schedule.ts`) and is started from a module's
`<name>.module.ts`: metrics, history, disk, logs and the audit cleanup in
`monitoring`, the autoscaler in `applications`, the nightly image cleanup in
`servers`.

- **In a raw `sql` upsert use `excluded.<column>`, never two parameters
  together**: PostgreSQL cannot type `$1 * $2` and refuses the whole insert.
- **Minutes become hours only once the hour is whole**
  (`DrizzleMetricHistory.compact`): what arrives later for an hour already
  stored is lost.
- **A log stream goes on after the last line stored** (`lastKeptOf` in
  `docker-log-streams.ts`); with a plain `tail` every restart keeps lines twice.
- **What Docker streams arrives cut anywhere**: `LogSplitter` keeps what is
  incomplete for the next chunk. One line PostgreSQL refuses (a NUL) loses the
  whole batch, everybody's.
- **A failure must be logged** (`forEachService`). `Promise.allSettled` with
  nobody reading it hid that no history was ever stored.

### API tokens

A Bearer starting with `dk_` is an **API token** (`api_tokens`,
`modules/accounts/infrastructure/runtime/api-tokens.ts`),
the credential for non-browser clients such as the MCP server. `createContext`
resolves it by its SHA-256 — the only form stored — and sets `ctx.apiToken`.

- **A token acts as its user.** Both authorization layers above apply unchanged;
  a token can only narrow them. Never add a permission that a token has and its
  user does not.
- **`scope: "read"` may only call queries.** The three authenticated procedure
  builders enforce it, so no router has to. Configuration exports are mutations,
  so a read token cannot export either.
- **Account management needs a session.** `sessionProcedure` /
  `adminSessionProcedure` reject every token: `auth.changePassword`,
  `auth.updateProfile`, `apiToken.*` and `user.*`. Use them for any new
  procedure that manages credentials or accounts — with `protectedProcedure`, a
  leaked token could mint more tokens or lock its owner out.
- Socket.IO verifies JWTs on its own, so a token opens no rooms and no
  terminal; `game-files.routes.ts` rejects tokens explicitly.
- The audit log records `metadata.apiToken` (`id`, `name`) for anything done with
  a token.

### Alerts

Rules and events only carry a `serviceId`, so who may see them is worked out from
the service's project: lists and totals are limited to the caller's projects,
changing a rule takes `canOperate` there, and `channelConfig` (it may hold a
secret URL) is only shown to operators. Live events go through `emitToViewers`
in `shared/infrastructure/realtime/socket.ts`, never `io.emit`, which reaches everyone connected.

### Notifications and the web terminal

- **A kind of notification channel is one file** in
  `modules/notifications/infrastructure/channels/` and a line in its `index.ts`.
  An address a user wrote goes through `postJsonToUser`.
- **Never check an address and then `fetch` it**: a public one may redirect to
  one of ours, and a name may mean something else a moment later (DNS
  rebinding). `safeFetch` (`security/safe-fetch.ts`) checks every redirect, and
  the connection itself checks the IP it is about to use (`lookupPublic`).
- **Never trust the data of a Socket.IO event**: nobody catches what a listener
  throws, and it stops the whole API. `terminal.gateway.ts` reads every field
  through a check, and `listen` in `realtime/socket.ts` catches what fails; do
  the same in any new one. PostgreSQL throws if a uuid is compared with
  something else, so check that too.
- A module listens to sockets through a gateway given to `initSocket` in
  `index.ts`, along with who may see what (`access`): `realtime/socket.ts` knows
  no module.

### Sessions

`modules/accounts/infrastructure/runtime/jwt-sessions.ts`. An access token lasts
15 minutes and is checked by its signature alone; a refresh token works once
and has to be in Redis (`refreshTokenStore`).

- **A new password closes the user's sessions** (`Sessions.closeAll`): refresh
  tokens made before that moment are refused. `auth.changePassword` answers with
  a new pair, or the caller would be logged out as well.
- **Attempts to log in are counted in the use case** (`LoginAttempts`), never by
  URL: tRPC takes several calls in one request. For the same reason the
  `onRequest` hook in `index.ts` looks at the route Fastify matched, not at
  `req.url`, which may spell it in other ways.
- **Never answer 401 for anything but a bad credential**: the web logs the user
  out on it. `createContext` therefore throws when the database is away.

### Database backups

`modules/databases/infrastructure/runtime/`: `engine-commands.ts` holds how each
engine is dumped and restored, `local-backup-files.ts` the files, and
`backup.worker.ts` only runs `RunBackupHandler`. Rules that are easy to break:

- **Commands run inside the database's own container**, through
  `docker.execInContainer` (`shared/infrastructure/docker/container-exec.ts`), locally or over SSH.
  The password is read from the container's environment, so it never travels.
- **A failed dump must not look like a backup.** Never pipe a dump to `gzip`
  without `pipefail`; the file is written as `*.partial` and renamed at the end.
- **A restore replaces what is there.** PostgreSQL empties its schemas in the
  same transaction as the dump; Redis is told `SHUTDOWN NOSAVE`, or it would
  write its memory over the restored file.
- **`mariadb:11` has no `mysql*` binaries**, only `mariadb*` ones.

### Compose stacks & templates

Two kinds of service exist side by side: an **application** (one container, built
from Git or pulled as an image) and a **Compose stack** (`compose_services`) — a whole
`docker-compose.yml` deployed as a unit under the Compose project name `dk-<name>`.

**One-click templates are stacks.** A blueprint is a directory in the template
catalogue holding `docker-compose.yml` + `template.json` (+ an optional logo):

- `template.json` never contains a secret. It *declares* how to derive one —
  `"secret": "${base64:64}"` — and `shared/infrastructure/registry/template-variables.ts` generates a fresh
  value per deployment. Helpers: `domain`, `password:N`, `base64:N`, `hash:N`, `uuid`,
  `randomPort`, `email`, `username`, `timestamp`, `jwt:<secretVar>[:<role>]`.
- **Two different `${}` syntaxes, deliberately.** DeployKit's generator syntax exists
  only in `template.json`. Inside `docker-compose.yml`, `${VAR}` is *Compose's own*
  interpolation, fed by the `.env` DeployKit writes next to it from the resolved `env`.
  Never resolve template variables inside the Compose file.
- **Blueprints do not live in this repository.** They live in
  `deploykithq/deploykit-templates`, and DeployKit fetches them at runtime from
  `TEMPLATES_REGISTRY_URL` (default: that repo's raw URL). Nothing is bundled
  into the image, so `template-catalog.ts` (`modules/compose/infrastructure/catalogue/`) is the only path by which a
  template reaches the UI. Publishing a template is a commit there — no
  DeployKit release.
- **The cache is therefore load-bearing, not an optimisation.** It is
  stale-while-error: a Redis entry lives 30 days but the registry is re-read
  after an hour, and a failed read keeps serving the last copy that validated.
  `listTemplates()` never throws; it reports `source` as `remote`, `stale` (an
  outage, serving the cached copy) or `unavailable` (an outage with nothing
  cached), and the Templates page renders each differently. Only an install that
  has never reached the registry shows an empty catalogue.
- The blueprint contract has one definition, `templateSpecSchema` in
  `packages/shared`. The catalogue repo validates contributions against a JSON
  Schema derived from it; re-emit it there after changing the Zod schema:
  ```
  pnpm --filter @deploykit/shared schema:emit -- --out ../../../deploykit-templates/schema/template.schema.json
  ```

`compose-file.ts` (`modules/compose/infrastructure/runtime/`) injects, at deploy time only, the `deploykit.*` ownership labels
(which is how logs, metrics and the terminal find a stack's containers), the Traefik
labels for routed services, and the shared network. The user's Compose file is never
rewritten on disk.

**On a remote server the files of a stack are written as root**, through one
`sudo sh -c` (`remote-compose-runner.ts`): its directory belongs to root, and
another user could not write in it.

**The same-path rule (`COMPOSE_ROOT`).** The API runs in a container with the *host's*
Docker socket, so the daemon executing everything is the host's. Compose resolves a
stack's relative binds into absolute paths and sends them to that daemon. The stack
directory (default `/var/lib/deploykit/compose`) is therefore bind-mounted at the
**same absolute path** on both sides in `docker-compose.prod.yml`. Break that and
mounted config files silently arrive as empty directories.

Deployments are shared: `deployments.application_id` is nullable and
`deployments.compose_service_id` is its counterpart, with a CHECK that exactly one is
set. Any code reading `application_id` must handle a stack deployment.

### Game servers

All of it is in `modules/game-servers`: the queued jobs in `application/jobs/`, what
moves containers and files in `infrastructure/containers/`, and the registry and mod
sites in `infrastructure/catalogues/`. Paths below are inside `infrastructure/`.

A **game server** (`game_servers`) is a third kind of service: one container built
from a game definition, `games/<id>/game.json` in the same template registry
(`catalogues/game-catalog.ts`, sharing the stale-while-error cache in
`shared/infrastructure/registry/registry-cache.ts`). The contract is `gameSpecSchema` in
`packages/shared/src/games`; re-emit its JSON Schema with
`schema:emit -- --schema game --out ../../../deploykit-templates/schema/game.schema.json`.
Unlike a blueprint, its `variables` are form fields the user fills in;
`validateGameValues` is shared by the form and the API. The definition is
snapshotted into the row (`spec`) at creation, so registry edits never change a
running server. v1 runs on the **local daemon only**.

- **Names.** Everything is `dk-gs-<name>`; helpers are `dk-gs-<name>_<purpose>`
  (`_` cannot occur in a game server name). Application names are free-form, so
  `dk-gs-x` can still belong to an app called `gs-x`: never remove, exec into or
  recreate a container by name without checking its `deploykit.service` /
  `deploykit.owner` label (`assertNameIsOurs`, `ensureHelper`).
- **Isolation.** Game containers run on their own network,
  `deploykit-games` (`containers/game-isolation.ts`), never on `deploykit-network`:
  mods and plugins are third-party code, and the shared network holds Redis
  (job queues the API runs with the Docker socket) and Postgres. The API joins
  `deploykit-games` itself at boot (`joinOwnContainer`) to reach RCON. Game
  containers and their volume helpers also get `GAME_HARDENING`
  (no-new-privileges, dropped NET_RAW/MKNOD/…, a pids limit) — check a new
  game's image still boots under it.
- **Contract images.** The catalogue's games run DeployKit's own images
  (`deploykithq/deploykit-game-images`; the contract is its `CONTRACT.md`). A
  definition with `"contract": 1` passes values only: `buildContainerSpec`
  injects `DK_VAR_<KEY>` per variable, `DK_PORT_<NAME>` (the port to listen
  on *inside* the container), `DK_SERVER_NAME`, `DK_MEMORY_MB`, `DK_HEAP_MB`
  and `DK_STOP_TIMEOUT` = `stop.timeoutSec` − 10, so Docker outlasts the
  supervisor's own SIGTERM/SIGKILL. `checkContract` refuses what the image
  owns: a console other than stdin, `stop.command`/`signal`, `command`,
  volumes other than `/data` + `/server`, mod vars other than `DK_MODS_*`.
  Every contract game backs up with the same `/dk save-off`, `/dk save`,
  `/dk save-on`. Mirror rule changes in the catalogue's `scripts/validate.mjs`.
  Servers created on the old third-party images keep them (the spec is a
  snapshot).
- **Ports.** Clients connect straight to host ports, often UDP, so
  `game_server_ports` records every allocation under a unique
  `(server_key, host_port, protocol)` index; `containers/game-ports.ts` also
  checks the daemon's published ports. `createAndStart` takes `protocol`.
- **Console.** Output is the ordinary log stream. Input is `consoleSend`: stdin
  via a hijacked `docker attach` (the container has `OpenStdin` and **no TTY**,
  which would break every log demuxer), or RCON (`containers/rcon.ts`) to the
  container's address on `deploykit-games`, never a published port.
- **Files and backups** run in throwaway alpine helpers that mount the volumes
  under `/mnt/<volume>` — never touch a volume from the API container. They keep
  the one-off invariants (no `deploykit.service` label, no ports, no network,
  restart `no`). Uploads/downloads are streamed Fastify routes in
  `http/game-files.routes.ts`, not tRPC. Backups are `/var/backups/deploykit/@games/<id>`,
  run on the `game-backup` queue (concurrency 1, so a safety backup always
  precedes its restore) and are scheduled as `gamebackup:<id>`. Retention is
  not applied while a restore is pending, or the safety backup would push out
  the very archive to restore; the restore applies it at the end. A job whose
  safety backup failed touches nothing (`refusalAfter`), restores included.
- **Authorization.** Console commands and file writes/uploads are
  `operatorProcedure` **and** project `canOperate` (a plugin jar is code);
  reading files and downloads need `canViewSecrets`; `secret_config` is never
  returned. A third console method, `exec`, runs the image's own injector
  (tModLoader's `inject`) with the command as one argv element — never a shell.
- **Mods.** A game's optional `mods` block names its sources (Modrinth,
  CurseForge, Steam Workshop) and the env vars its image reads them from.
  DeployKit keeps the list (`game_server_mods`, versions pinned) and the
  modpack (`game_servers.modpack`); `catalogues/game-mods-env.ts` renders them,
  and provisioning merges that env **after** the game's own, so a modpack's
  `TYPE` wins. The image does the downloading — never fetch a mod into a
  volume from the API. Every source var is always emitted, even empty: that
  is how the image removes the last mod. `applied_mod_env` (API keys
  stripped) is what was last provisioned; a difference is "changes pending".
  Applying runs on the `game-backup` queue as `apply-mods`, after a safety
  backup that is forced when it removes mods or swaps the modpack
  (`isDestructiveChange`). Mutating mods is `operatorProcedure` **and**
  project `canOperate`. `apply` is a reserved tRPC name, hence
  `mods.applyChanges`.
- **Nothing touches a server whose world is being replaced.** While it is
  `restoring` or `regenerating`, start, stop, restart, update and delete refuse
  (`assertWorldInPlace`); a restore sets the status when it is asked for, not
  when its job starts. `ReleaseAbandonedHandler` frees a server whose
  job died, or it would refuse everything forever.
- **Regenerate world.** A game's optional `world` block names the paths that
  are its world (never `.`: a volume also holds mods and configs) and the
  creation variables (seed, size) that may be set again then, though they are
  not `editable`. `world.regenerate` is `operatorProcedure` **and** project
  `canOperate`; it runs on the `game-backup` queue as `regenerate-world`
  after a safety backup that cannot be skipped (`mayRegenerate`), empties the
  paths in a helper (`containers/game-world.ts`) and always ends with the
  server recreated and running. An exception to the snapshot rule:
  `worldFor` reads the catalogue's `world` for a server created before its
  game had one, and only when both use the same contract.
- **Update image** (`containers/game-image.ts`) is the other exception: only
  `spec.image` is taken from the catalogue, for the same contract, and only
  if it resolves with the snapshot's variables. It also catches a new build
  of the *same* tag by comparing the registry's digest
  (`image.distribution()`) with the running container's `RepoDigests` —
  `createAndStart` pulls only a missing image, so a floating tag is never
  refreshed otherwise. `image.update` is `operatorProcedure` **and**
  `canOperate`; the `update-image` job pulls *before* stopping (a registry
  outage changes nothing) and keeps a stopped server stopped.
- **Catalogue calls** go through `catalogues/mod-sources/` to fixed hosts only;
  a pasted link is parsed for an id, never fetched. The CurseForge and Steam
  keys live encrypted in `instance_settings` (Settings → Game mods, admin
  only), are validated against the provider before saving, and are never
  returned — only "configured" and the last four characters.

### Scheduled tasks & one-off commands

A **task** is a named command on exactly one service, with an **optional** cron:
`scheduled_tasks.cron IS NULL` means a saved command that only ever runs when
somebody presses Run. `scheduled_tasks` and `task_runs` both carry the
polymorphic owner columns `application_id` / `compose_service_id` /
`database_id` under a CHECK that exactly one is set — the same shape
`deployments` uses — plus `service_name`, which a stack task must have and no
other kind may.

`task_runs` keeps its own owner columns *as well as* `task_id`, so an ad-hoc
run (which has no task) is still attributable to a service, and history
survives the deletion of the task that produced it (`task_id` is SET NULL,
`task_name` and `command` are snapshots). So is `timeout_seconds`: editing a
task must not retime a run already in flight. `RunExecutor` keeps
the 50 newest runs per task, or per service for ad-hoc runs.

The use cases, the worker and the runner are in `modules/tasks`;
`infrastructure/runtime/one-off-spec.ts` builds the container.

**A run cut short by a restart is ended, never repeated**: the command may have
done half its work. `RecoverInterruptedRunsHandler` marks it `failed` at boot,
before the worker takes any job, and removes its container (a stack's cannot be
found); `maxStalledCount: 0` keeps BullMQ from running the job again. This
assumes a single API process. A run waits only for *earlier* runs of its task
(`mustWait`), or two started together would skip each other.

**Every run is a new container from the service's image** — never a `docker
exec` into the live one — so a command works with the app stopped, keeps a long
job off the container serving traffic, and needs no choice between replicas.
Applications and databases go through `runOneOff` (dockerode locally, `docker
run --rm --env-file` over SSH); stack services go through `docker compose run
--rm --no-deps -T`. A database command runs in the *client* image for its type
with `DK_DB_*` exported and the tool's own password variable (`PGPASSWORD`,
`MYSQL_PWD`, `REDISCLI_AUTH`) set, and the data volume is deliberately not
mounted.

**A one-off container is removed with its anonymous volumes** (`v: true`,
`removeOneOff`), or each run of a database command would leave one. Never do that
to any other container: they may hold somebody's data.

**Killing the client does not stop the command.** `docker compose run`, here or
over SSH, leaves its container working, so a stack's one-off has a name
(`oneOffName`) and is removed by it when its time is up.

**Three invariants to check on any change here.** A one-off container (a)
never carries the `deploykit.service` label — that label is how
`listServiceContainers`, the autoscaler, the metrics scheduler and the log
collector find a service's replicas, so a one-off wearing it would be scaled or
scraped; (b) never publishes ports, which would collide with the app's own host
port; (c) always sets `RestartPolicy: no`, since `createAndStart` defaults to
`unless-stopped` and a finished command must not be restarted. Secrets never
travel as `-e KEY=VALUE`: locally env goes through the dockerode API, remotely
through 0600 temp files, deleted afterwards (`remote-env.ts`): `--env-file`, and
for values of several lines, which it would cut, a script that exports them.

**All cron in DeployKit is BullMQ job schedulers** (`CronSchedules` in
`shared/infrastructure/queue/`), database backups included — there is no polling scheduler left.
Each queue is made in its module, with `createQueue`, next to its schedules:
`task-queue.ts`, `backup-queue.ts`, `game-backup-queue.ts`. At boot each
`restore…Schedules()` makes Redis match the DB, but every mutation that changes a
schedule must call `scheduleTask` / `scheduleBackups` / `scheduleGameBackups`
itself, or the change only lands after a restart. Scheduler ids are namespaced
(`task:<id>`, `backup:<id>`, `gamebackup:<id>`) and restored on their own, so a
failure in one leaves the others alone. Backups intentionally pass no `tz`, preserving the
process-local semantics the old matcher had. Validation uses `queue/cron.ts`,
which wraps **cron-parser 4.x — the exact version BullMQ resolves** — so a
pattern the API accepts is one the scheduler will really run; it is imported by
default and destructured, because its named exports are not statically
detectable under Node ESM.

**Authorization: both layers, always.** Defining or running a command is
`operatorProcedure` **and** project `canOperate` — running an arbitrary command
in a container is the web terminal in power, and `modules/terminal` gates
that on the *global* role, so gating only on the project role would hand
arbitrary execution to a global viewer who is operator of one project. Run
metadata is `canView`; run **output** is `canViewSecrets`, because a migration
can print a connection string — which is also why the Socket.IO room
`task-run:<id>` is gated on `canViewTaskRun`, not plain membership.

Only local runs stream line by line; a remote (SSH) run delivers its output
when the command finishes, exactly as remote image builds already behave.

### GitHub App

An application reaches a private repository one of **two ways**, and both stay
supported: a **pasted PAT** (`applications.source_token`, encrypted) or the
instance's **GitHub Apps** (`applications.github_installation_id`). The PAT is
what GitLab, Gitea and self-hosted git use; the App is preferred for github.com.
`source-credentials.ts` (`modules/applications/infrastructure/source/`) picks between them at deploy time — it is the
only place that decides, and `git-source-code.ts` just asks it.

- **The App is registered per install, through the manifest flow**
  (`modules/github/infrastructure/runtime/github-manifest.ts`). A self-hosted PaaS cannot share a central
  App: the webhook has to reach *this* instance. The manifest freezes the
  webhook and redirect URLs into the App, both derived from **`WEB_URL` and
  never from the `Host` header** — a forged header would redirect GitHub's
  one-time code elsewhere. `WEB_URL` is therefore load-bearing here, and
  `startManifest` refuses a URL GitHub could not deliver to.
- **One private App per account, several per instance.** A private App can
  only be installed on the account that owns it, so deploying from a personal
  account *and* an organization means registering an App on each — never
  making one public, which any stranger could install. Nothing is "the" App:
  `listGitHubApps` / `getGitHubAppById`, and every installation resolves its
  own App through `appForInstallation` (its key mints that installation's
  tokens). `verifyGitHubDelivery` reports which App's secret signed a
  delivery, and an `installation` event is filed under *that* App — one signed
  only with `WEBHOOK_SECRET` is ignored. The install callback carries no App
  id, so `syncInstallation` asks each App until one owns it.
- **Installation tokens expire in an hour**, so they are cached in Redis
  (encrypted, like every other secret) and the in-process promise map in
  `modules/github/infrastructure/runtime/github-app.ts` gives single-flight: N concurrent deploys of one
  installation mint once. That map is registered *before* the function's first
  `await` — checking it after one lets every caller race past.
- **Repositories are identified by GitHub's numeric id**, not by URL.
  `isDeployedFrom` in `modules/webhooks/domain/deployable.ts` matches a connected app on
  installation + repo id and an unconnected one on the normalized URL, and the
  two rules are deliberately disjoint: a connected app is never matched by URL,
  so a repository webhook left over from the old setup cannot deploy it twice.
- **Signature verification accepts either secret** — the App's own, or the
  instance-wide `WEBHOOK_SECRET` — computed over the **raw request bytes**
  (`registerJsonParser` in `modules/webhooks` retains them for `/api/webhooks/*` only). Hashing a re-serialized
  body silently dropped deliveries whose JSON escaping differed.
- **`deployments.commit_hash` holds the full 40-character SHA**, because
  GitHub's statuses API rejects an abbreviated one. Everything a human or
  Docker sees shortens it with `shortHash()` from `shared/domain/built-image.ts` — including
  the image tag, which would otherwise be 40 characters long.
- **Nothing in `github-status.ts` (`modules/applications/infrastructure/runtime/`) may fail a deploy.** Every entry
  point swallows its errors, and callers use `void`: GitHub being unreachable
  must never turn a deployment that worked into a failed one. Previews report
  under the *parent's* context name, so branch protection sees one stable check
  per application rather than one per pull request.
- A preview inherits the parent's installation instead of copying its encrypted
  token, so with the App a preview stores no secret at all.
- The App itself is **never exported** by the configuration manifest (it is
  instance credentials bound to a webhook URL). Applications export
  `github.repoId` / `repoFullName`, and an import re-links them to whichever
  local installation can see that repository — or warns when none or several can.

### Frontend structure (`apps/web/src/`)

- **`router.tsx`** — Route definitions with lazy loading and auth guards via `beforeLoad`
- **`features/`** — 12 feature modules (auth, dashboard, project, application, database, server, users, settings, audit, metrics, layout, shared)
- **`lib/trpc.ts`** — tRPC client with React Query integration
- **`lib/auth.ts`** — Zustand store for JWT auth state

### Key data flow

1. Web calls API via tRPC (proxied through Vite in dev: `/trpc` → `:3001`)
2. Deploy/backup operations are queued via BullMQ (Redis) and processed by workers
3. Real-time container logs stream via Socket.IO
4. GitHub/GitLab webhooks hit `POST /api/webhooks/{github,gitlab,generic}` and trigger deploy jobs

### Environment

Requires: `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, `JWT_REFRESH_SECRET`, `ENCRYPTION_KEY`.
Compose stacks add `COMPOSE_ROOT` (see the same-path rule above) and, optionally,
`TEMPLATES_BASE_DOMAIN` / `PUBLIC_IP` (where a template's generated hostname comes from)
and `TEMPLATES_REGISTRY_URL`. Game servers optionally read `GAME_PORT_RANGE` and
`GAME_UPLOAD_MAX_BYTES`. See `.env` for dev defaults, `.env.production` for the
production template.

### Database migrations

Schema lives in `apps/api/src/db/schema/`. Migrations are **hand-written SQL** in
`apps/api/src/db/migrations/`, applied by `src/db/migrate.ts` (`pnpm db:migrate`).
Drizzle config is at `apps/api/drizzle.config.ts`.

**Never run `pnpm db:generate`.** The drizzle-kit snapshots under `meta/` were only
ever tracked up to `0001_snapshot.json`, so `generate` diffs the schema against a
stale baseline and emits a migration that recreates tables which already exist —
and it prompts interactively for every ambiguous rename.

To add a change, write `NNNN_description.sql` by hand plus a matching entry in
`meta/_journal.json` (`tag` = filename without `.sql`). Two rules, both load-bearing:

1. **Every statement must be idempotent** — `CREATE TABLE IF NOT EXISTS`,
   `ADD COLUMN IF NOT EXISTS`, `DROP ... IF EXISTS`, and foreign keys wrapped in
   `DO $$ ... EXCEPTION WHEN duplicate_object THEN NULL; END $$`. The whole folder
   is replayed from `0000` against databases that already have the schema (an
   install that lost its bookkeeping, or any install after a journal renumbering),
   and a single bare `CREATE TABLE` aborts the entire run with 42P07.
2. **`when` must be strictly greater than every entry before it.** Drizzle applies
   an entry only when its `when` exceeds the newest `created_at` in
   `drizzle.__drizzle_migrations` (see `migrate` in `drizzle-orm/pg-core/dialect.js`);
   `idx` and `tag` are never consulted. A lower or equal `when` is skipped
   **silently** while `migrate()` still prints "Migrations complete". A `when` far
   in the future is just as bad: it gates out everything written afterwards.

Every pending migration runs in one transaction, so a failure rolls back the
bookkeeping as well and the next boot starts over from `0000`. `entrypoint.sh`
therefore fails loudly instead of falling back to `drizzle-kit push`: push records
nothing in the migrations table, hangs on rename prompts when there is no TTY, and
drops columns the schema no longer declares (including `servers.ssh_key_content`,
which holds encrypted keys until the backfill moves them). A database whose
bookkeeping was lost is repaired with `scripts/repair-migration-state.sh`.

Data migrations that need application-level crypto cannot be SQL — they live in
`db/backfill/` and run from `migrate.ts` after `migrate()` returns.

### Production

Multi-stage Dockerfile builds both apps into a single container (Node 20 Alpine + Docker
CLI + the Compose plugin + Nixpacks). Traefik v3 handles reverse proxy and automatic Let's Encrypt SSL. See `docker-compose.prod.yml`.
