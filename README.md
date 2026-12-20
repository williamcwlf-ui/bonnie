# Orbit Bot

[![CI](https://github.com/PlanetaryOrbit/orbit-bot/actions/workflows/ci.yml/badge.svg)](https://github.com/PlanetaryOrbit/orbit-bot/actions/workflows/ci.yml)
[![Bun](https://img.shields.io/badge/Bun-1.4-black?logo=bun&logoColor=white)](https://bun.sh)
[![discord.js](https://img.shields.io/badge/discord.js-14-5865F2?logo=discord&logoColor=white)](https://discord.js.org)
[![Docker](https://img.shields.io/badge/ghcr.io-orbit--bot-2496ED?logo=docker&logoColor=white)](https://github.com/tiagoodevs/orbit-bot/pkgs/container/orbit-bot)

A Discord bot for [Orbit](https://github.com/PlanetaryOrbit/orbit) workspaces. It talks to the
same `/api/public/v1` endpoints used by Orbit integrations, and stores per-server links in a local
SQLite database powered by **Drizzle ORM + Bun SQLite**.

## Requirements

- [Bun](https://bun.sh) — the bot runs its TypeScript sources directly, no build step
- A Discord application with the **Guild Members** privileged intent enabled
  (Developer Portal → your app → Bot → Privileged Gateway Intents)
- An Orbit instance and, for write actions, an API key

## Setup

```bash
bun install
cp .env.example .env
# fill in TOKEN, CLIENT_ID, and optionally the ORBIT_* defaults
bun run dev
```

Invite the bot with the `bot` and `applications.commands` scopes. It needs **View Channels**,
**Send Messages**, **Embed Links**, **Manage Server**, and **Manage Roles** — the last two are used
by `/link`, `/announcements`, `/wall post`, and `/rank`. `/info` includes a ready-made invite link.

### Configuration

Environment variables (`.env`):

| Variable | Required | Description |
| --- | --- | --- |
| `TOKEN` | yes | Discord bot token |
| `CLIENT_ID` | yes | Discord application ID, used to register slash commands |
| `GUILD_ID` | no | Limits the environment-based announcement fallback to one server |
| `DEBUG` | no | Set to `true` for verbose logger output |
| `ORBIT_BASE_URL` | no | Default Orbit instance URL (falls back to `http://localhost:3000`) |
| `ORBIT_WORKSPACE_ID` | no | Default workspace / Roblox group ID |
| `ORBIT_API_KEY` | no | Default Orbit API key (`orbit_...`) |
| `DATABASE_PATH` | no | SQLite file location (default `./data/orbit-bot.db`) |
| `EMOJI_ROBOT` | no | Override for the `/info` "Bot Information" emoji (markup or unicode) |
| `EMOJI_ROCKET` | no | Override for the `/info` "Quick start" emoji (markup or unicode) |
| `EMOJI_HEART` | no | Override for the `/info` "Contributors" emoji (markup or unicode) |
| `SESSION_ANNOUNCEMENTS_CHANNEL_ID` | no | Fallback announcement channel |
| `SESSION_ANNOUNCEMENTS_ROLE_ID` | no | Fallback reminder ping role |
| `SESSION_ANNOUNCEMENTS_INTERVAL_MINUTES` | no | Poll interval in minutes (default `3`) |

`ORBIT_URL` is still accepted as a legacy alias for `ORBIT_BASE_URL`.

Create API keys in Orbit under **Workspace Settings → API Keys**. The workspace ID is the Roblox
group ID. Keys and workspace URLs are stored in the local SQLite database, so keep the database
file private.

### Linking a server

Either configure the defaults in `.env`:

```env
ORBIT_BASE_URL=https://your-orbit-instance.example.com
ORBIT_WORKSPACE_ID=12345678
ORBIT_API_KEY=orbit_...
```

…or link each Discord server at runtime with `/link`:

```
/link workspace:<group id> url:<instance url> api_key:<optional orbit_... key>
```

`/link` verifies the workspace and, when a key is supplied, also checks the key against
`/birthdays`. `/link`, `/unlink`, and `/announcements` require **Manage Server**. Servers without a
link fall back to the `ORBIT_*` environment defaults when they are set.

## Commands

| Command         | Orbit endpoint                                            |
| --------------- | --------------------------------------------------------- |
| `/link`         | `GET /api/public/v1/workspace/:id` (verification)         |
| `/unlink`       | —                                                         |
| `/info`         | —                                                         |
| `/announcements` | `GET /api/public/v1/workspace/:id/sessions/upcoming`     |
| `/workspace`    | `GET /api/public/v1/workspace/:id`                        |
| `/members`      | `GET /api/public/v1/workspace/:id/members`                |
| `/member`       | `GET /api/public/v1/workspace/:id/member/:userId`         |
| `/activity`     | `GET /api/public/v1/workspace/:id/activity` and `.../member/:userId/activity` |
| `/birthdays`    | `GET /api/public/v1/workspace/:id/birthdays`              |
| `/sessions`     | `GET /api/public/v1/workspace/:id/sessions/upcoming`      |
| `/docs`         | `GET /api/public/v1/workspace/:id/docs`                   |
| `/allies`       | `GET /api/public/v1/workspace/:id/allies`                 |
| `/notices`      | `GET /api/public/v1/workspace/:id/notices`                |
| `/departments`  | `GET /api/public/v1/workspace/:id/departments`            |
| `/resignations` | `GET /api/public/v1/workspace/:id/resignations`           |
| `/roles`        | `GET /api/public/v1/workspace/:id/roles`                  |
| `/wall`         | `GET` and `POST /api/public/v1/workspace/:id/wall`        |
| `/rank`         | `PATCH /api/public/v1/workspace/:id/rank`                 |

`/wall post:` requires **Manage Server**; `/rank` requires **Manage Roles**.

### Options and filters

- `/activity [user_id] [days]` — workspace activity, or one member when `user_id` is set.
  `days` defaults to 7 and is capped at 90.
- `/birthdays [days]` — upcoming birthdays. `days` defaults to 7 (max 14).
- `/members [search] [page]` — 10 members per page, optionally filtered by username or role name.
- `/sessions [hours] [status] [category] [limit]` — defaults to 24 hours ahead and 10 sessions
  (max 25). `status` is one of `scheduled`, `in-progress`, `ended`, `missed`; `category` is one of
  `shift`, `training`, `event`, `other`.
- `/notices [status]` — defaults to `active`; also accepts `pending`, `approved`, `revoked`, `all`.
- `/resignations [status]` — defaults to `pending`; also accepts `approved`, `rejected`, `all`.
- `/wall [limit] [post]` — shows up to 25 posts (default 10), or posts the `post` text when given.
- `/announcements set channel [role] [reminder]`, `/announcements status`, `/announcements disable`
  — see the section below.

## Automatic session announcements

The bot can post upcoming sessions from the linked Orbit workspace automatically.

1. Link the server with `/link` if you haven't already.
2. Run `/announcements set channel:#announcements` (optionally add `role:@Sessions`
   and `reminder:15`).

After that, the bot checks the workspace every 3 minutes:

- New sessions are posted to the configured channel.
- Existing announcements are edited when the host, participants, time, or status changes.
- The configured role is pinged once when a session enters its reminder window
  (15 minutes before start by default, configurable from 1 to 120 minutes).
- Announcements are removed when Orbit no longer lists the session.

Use `/announcements status` to review the setup and `/announcements disable` to turn it off.
The bot needs **View Channel**, **Send Messages**, and **Embed Links** in the target channel; if
you use a ping role it also needs **Mention @everyone, @here, and All Roles**.
For single-server deployments you can also configure the channel through
`SESSION_ANNOUNCEMENTS_CHANNEL_ID`, `SESSION_ANNOUNCEMENTS_ROLE_ID`, and
`SESSION_ANNOUNCEMENTS_INTERVAL_MINUTES` in `.env`; the Discord command overrides those values.
When `GUILD_ID` is set, the environment fallback only applies to that server.

## Custom emojis

`/info` uses three custom emojis. Their built-in defaults reference emojis from the **official
Orbit Discord server**, so they only render for bots that are also in that server. Self-hosted
copies should override them with emojis their bot can see, or with plain unicode:

```env
EMOJI_ROBOT="<:robot:123456789012345678>"
EMOJI_ROCKET="🚀"
EMOJI_HEART="❤️"
```

| Variable | Default | Used for |
| --- | --- | --- |
| `EMOJI_ROBOT` | `<:robot:1578522166419390578>` | `/info` → Bot Information |
| `EMOJI_ROCKET` | `<:rocket:1578521882741837844>` | `/info` → Quick start |
| `EMOJI_HEART` | `<:heart:1578520878986301604>` | `/info` → Contributors |

The defaults live in [`src/base/emojis.ts`](src/base/emojis.ts). Do not add new custom emoji IDs
that only exist in the official server without adding an override — see
[CONTRIBUTING.md](CONTRIBUTING.md).

## Database

The bot uses Drizzle with Bun's built-in SQLite driver:

- Schema: [`src/db/schema.ts`](src/db/schema.ts)
- Client/migrations: [`src/db/index.ts`](src/db/index.ts)
- Generated SQL: [`drizzle/`](drizzle)
- Default file: `./data/orbit-bot.db` (override with `DATABASE_PATH`)

Migrations run automatically at startup. After editing the schema:

```bash
bun run db:generate
```

Other helpers: `bun run db:push`, `bun run db:studio`, `bun run typecheck`.

## Cloudflare Workers

The Cloudflare deployment receives Discord interactions over HTTPS instead of maintaining a
persistent Discord Gateway connection. It includes the slash commands, per-server Orbit links, and
scheduled session announcements, and stores its data in Cloudflare D1. The bot will not show a
Gateway presence/online status, and it does not need the privileged Guild Members intent.

1. Create a Cloudflare Worker and D1 database. From the repository root, use Wrangler to create
   the database:

   ```bash
   npx wrangler@latest d1 create bonnie-orbit-bot
   ```

   Copy the returned database ID into `wrangler.jsonc` in place of
   `REPLACE_WITH_D1_DATABASE_ID`, then initialize the database:

   ```bash
   npx wrangler@latest d1 execute bonnie-orbit-bot --remote --file=cloudflare/schema.sql
   ```

2. Deploy the Worker:

   ```bash
   npx wrangler@latest deploy
   ```

3. Add Worker secrets in the Cloudflare dashboard (Worker → Settings → Variables and Secrets):
   `TOKEN` (Discord bot token), `DISCORD_PUBLIC_KEY` (from Discord Developer Portal → General
   Information), and `ORBIT_API_KEY`. Add `ORBIT_BASE_URL` and `ORBIT_WORKSPACE_ID` there if you
   want defaults; servers can instead use `/link`.
4. Set the Discord application's **Interactions Endpoint URL** to
   `https://<worker-name>.<account-subdomain>.workers.dev/interactions`, save it, and register slash
   commands once:

   Update the ignored local `.env` with your rotated `TOKEN` and `CLIENT_ID`, then run:

   ```bash
   bun run cf:register
   ```

   Command registration can run from a temporary machine; it does not need to stay online. The
   Worker itself runs in Cloudflare.

The Worker needs no inbound firewall ports. Scheduled announcements run every three minutes; give
the bot **View Channel**, **Send Messages**, and **Embed Links** in the configured channel. Cloudflare
free-tier availability and limits can change, so choose only resources marked free in your account.

## Docker

Build and run with Compose:

```bash
docker compose up -d --build
```

The compose file mounts a named volume at `/data` so the SQLite database survives container
recreations. Put your bot token and optional `ORBIT_*` defaults in `.env`.

Released versions are also published to the GitHub Container Registry:

```bash
docker run -d --name orbit-bot \
  --env-file .env \
  -v orbit-bot-data:/data \
  ghcr.io/tiagoodevs/orbit-bot:<version>
```

## Contributing

Contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for local setup, project
structure, and the custom emoji rules. Before opening a pull request, run:

```bash
bun run typecheck
```

CI runs the same typecheck on every push and pull request.

## Notes

- API errors from Orbit are surfaced in Discord where possible (for example an invalid key or a
  workspace that does not exist).
- Slash commands are registered globally when the bot starts, so `CLIENT_ID` must be set.
- The database contains API keys and should not be committed or shared.
