import { DISCORD_COMMANDS } from "./commands.js";

interface D1Statement {
  bind(...values: unknown[]): D1Statement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<unknown>;
}

interface D1Database {
  prepare(query: string): D1Statement;
}

interface Env {
  DB: D1Database;
  DISCORD_PUBLIC_KEY: string;
  TOKEN: string;
  CLIENT_ID: string;
  ORBIT_BASE_URL?: string;
  ORBIT_URL?: string;
  ORBIT_WORKSPACE_ID?: string;
  ORBIT_API_KEY?: string;
  GUILD_ID?: string;
  SESSION_ANNOUNCEMENTS_CHANNEL_ID?: string;
  SESSION_ANNOUNCEMENTS_ROLE_ID?: string;
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
}

interface InteractionOption {
  name: string;
  type: number;
  value?: string | number | boolean;
  options?: InteractionOption[];
}

interface Interaction {
  id: string;
  application_id: string;
  token: string;
  type: number;
  guild_id?: string;
  member?: {
    permissions?: string;
    user?: { id: string; username?: string };
  };
  user?: { id: string; username?: string };
  data?: { name?: string; options?: InteractionOption[] };
}

interface OrbitConfig {
  baseUrl: string;
  workspaceId: number;
  apiKey?: string;
}

interface OrbitMemberData {
  userid?: number | string;
  username?: string | null;
  picture?: string | null;
  discordId?: string | null;
  timezone?: string | null;
  birthdayDay?: number | null;
  birthdayMonth?: number | null;
  isAdmin?: boolean | null;
  user?: { userid?: number | string; username?: string | null; picture?: string | null } | null;
  rank?: { roleName?: string; roleId?: string | number } | null;
  lineManager?: { userid?: number | string; username?: string | null } | null;
  notice?: { reason?: string; endTime?: string } | null;
}

interface OrbitSessionData {
  id?: string;
  name?: string | null;
  date?: string | null;
  startedAt?: string | null;
  ended?: boolean | string | null;
  endedAt?: string | null;
  cancelled?: boolean;
  cancellationReason?: string | null;
  status?: string | null;
  type?: { name?: string | null; category?: string | null; description?: string | null } | null;
  host?: { userId?: string | number; username?: string | null } | null;
  participants?: Array<{ userId?: string | number; username?: string | null }> | null;
}

interface Embed {
  title?: string;
  description?: string;
  color?: number;
  fields?: Array<{ name: string; value: string; inline?: boolean }>;
  footer?: { text: string };
  timestamp?: string;
}

const DISCORD_API = "https://discord.com/api/v10";
const NOT_LINKED = "This server isn't linked to an Orbit workspace yet. Run `/link` first.";
const DEFAULT_COLOR = 0xff0099;
const MAX_CONTENT = 1900;
const PRIVATE_COMMANDS = new Set(["link", "unlink", "announcements"]);
const MANAGE_GUILD = 1n << 5n;
const MANAGE_ROLES = 1n << 28n;

class OrbitApiError extends Error {}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function hexToBytes(value: string): Uint8Array<ArrayBuffer> | null {
  if (!/^(?:[0-9a-f]{2})+$/i.test(value)) return null;
  const bytes = new Uint8Array(new ArrayBuffer(value.length / 2));
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

async function verifySignature(request: Request, body: string, publicKey: string): Promise<boolean> {
  const signature = hexToBytes(request.headers.get("x-signature-ed25519") ?? "");
  const timestamp = request.headers.get("x-signature-timestamp") ?? "";
  const keyBytes = hexToBytes(publicKey);
  if (!signature || !keyBytes || !/^\d+$/.test(timestamp)) return false;
  if (Math.abs(Date.now() - Number(timestamp) * 1000) > 5 * 60_000) return false;

  try {
    const key = await crypto.subtle.importKey(
      "raw",
      keyBytes,
      { name: "Ed25519" },
      false,
      ["verify"],
    );
    return await crypto.subtle.verify(
      { name: "Ed25519" },
      key,
      signature,
      new TextEncoder().encode(timestamp + body),
    );
  } catch (error) {
    console.error("Could not verify Discord interaction signature", error);
    return false;
  }
}

function flattenOptions(options: InteractionOption[] = []): InteractionOption[] {
  return options.flatMap((option) => [
    ...(option.options ? flattenOptions(option.options) : []),
    ...(option.type === 1 || option.type === 2 ? [] : [option]),
  ]);
}

function option(interaction: Interaction, name: string): string | number | boolean | undefined {
  return flattenOptions(interaction.data?.options).find((item) => item.name === name)?.value;
}

function subcommand(interaction: Interaction): string | undefined {
  return interaction.data?.options?.find((item) => item.type === 1)?.name;
}

function hasPermission(interaction: Interaction, permission: bigint): boolean {
  try {
    return (BigInt(interaction.member?.permissions ?? "0") & permission) === permission;
  } catch {
    return false;
  }
}

function trunc(value: unknown, limit = 1800): string {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  return text.length <= limit ? text : `${text.slice(0, limit - 1)}…`;
}

function text(value: unknown, fallback = "—"): string {
  return value === null || value === undefined || value === "" ? fallback : String(value);
}

function number(value: unknown, fallback = 0): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function timestamp(value: unknown, style = "f"): string {
  if (!value) return "—";
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) return "—";
  return `<t:${Math.floor(date.getTime() / 1000)}:${style}>`;
}

function duration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "0m";
  const minutes = Math.round(seconds / 60);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const rest = minutes % 60;
  return [days && `${days}d`, hours && `${hours}h`, (rest || (!days && !hours)) && `${rest}m`]
    .filter(Boolean)
    .join(" ");
}

function embed(title: string, description?: string, fields: Embed["fields"] = []): Embed {
  return {
    title: trunc(title, 256),
    ...(description ? { description: trunc(description, 4096) } : {}),
    color: DEFAULT_COLOR,
    ...(fields.length ? { fields: fields.slice(0, 25).map((field) => ({
      ...field,
      name: trunc(field.name, 256),
      value: trunc(field.value || "—", 1024),
    })) } : {}),
    timestamp: new Date().toISOString(),
  };
}

function response(content: string, embeds?: Embed[]): { content?: string; embeds?: Embed[] } {
  if (embeds?.length) return { embeds };
  return { content: trunc(content, MAX_CONTENT) };
}

function normalizeBaseUrl(input: string): string {
  let url = input.trim().replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
  return url.replace(/\/api$/i, "");
}

async function getOrbitConfig(env: Env, guildId?: string): Promise<OrbitConfig | null> {
  if (guildId) {
    const link = await env.DB.prepare(
      "SELECT workspace_id, api_url, api_key FROM workspace_links WHERE guild_id = ?",
    ).bind(guildId).first<{ workspace_id: number; api_url: string; api_key: string | null }>();
    if (link) {
      return {
        baseUrl: link.api_url,
        workspaceId: link.workspace_id,
        apiKey: link.api_key ?? env.ORBIT_API_KEY,
      };
    }
  }

  const workspaceId = Number(env.ORBIT_WORKSPACE_ID);
  const baseUrl = env.ORBIT_BASE_URL ?? env.ORBIT_URL;
  if (!baseUrl || !Number.isInteger(workspaceId) || workspaceId <= 0) return null;
  return { baseUrl: normalizeBaseUrl(baseUrl), workspaceId, apiKey: env.ORBIT_API_KEY };
}

async function orbitRequest<T>(
  config: OrbitConfig,
  path: string,
  options: { method?: string; query?: Record<string, string | number | undefined>; body?: unknown } = {},
): Promise<T> {
  const suffix = path ? (path.startsWith("/") ? path : `/${path}`) : "";
  const url = new URL(`${normalizeBaseUrl(config.baseUrl)}/api/public/v1/workspace/${config.workspaceId}${suffix}`);
  for (const [key, value] of Object.entries(options.query ?? {})) {
    if (value !== undefined) url.searchParams.set(key, String(value));
  }
  const headers: Record<string, string> = { accept: "application/json" };
  if (config.apiKey) headers.authorization = `Bearer ${config.apiKey}`;
  if (options.body !== undefined) headers["content-type"] = "application/json";

  let result: Response;
  try {
    result = await fetch(url, {
      method: options.method ?? "GET",
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    throw new OrbitApiError(`Could not reach Orbit at ${url.host}: ${String(error)}`);
  }

  const bodyText = await result.text();
  let payload: unknown;
  try {
    payload = bodyText ? JSON.parse(bodyText) : null;
  } catch {
    payload = bodyText;
  }
  if (!result.ok) {
    const message = payload && typeof payload === "object" && "error" in payload
      ? String(payload.error)
      : `Orbit returned HTTP ${result.status}`;
    throw new OrbitApiError(message);
  }
  return payload as T;
}

async function discordRequest(env: Env, path: string, method = "GET", body?: unknown): Promise<Response> {
  const result = await fetch(`${DISCORD_API}${path}`, {
    method,
    headers: {
      authorization: `Bot ${env.TOKEN}`,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!result.ok && result.status !== 404) {
    throw new Error(`Discord API ${method} ${path} failed with HTTP ${result.status}: ${await result.text()}`);
  }
  return result;
}

async function editOriginal(interaction: Interaction, env: Env, payload: unknown): Promise<void> {
  const result = await fetch(
    `${DISCORD_API}/webhooks/${interaction.application_id}/${interaction.token}/messages/@original`,
    {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    },
  );
  if (!result.ok) {
    throw new Error(`Could not send interaction response (HTTP ${result.status}): ${await result.text()}`);
  }
}

async function executeCommand(interaction: Interaction, env: Env): Promise<{ content?: string; embeds?: Embed[] }> {
  const name = interaction.data?.name ?? "";
  const guildId = interaction.guild_id;
  const user = interaction.member?.user ?? interaction.user ?? { id: "unknown", username: "User" };

  if (name === "link" || name === "unlink" || name === "announcements") {
    if (!guildId) return response("Use this command in a server.");
    if (!hasPermission(interaction, MANAGE_GUILD)) return response("You need the **Manage Server** permission.");
  }
  if (name === "rank" && !hasPermission(interaction, MANAGE_ROLES)) {
    return response("You need the **Manage Roles** permission.");
  }

  if (name === "link") {
    const workspaceId = Number(option(interaction, "workspace"));
    const rawUrl = String(option(interaction, "url") ?? env.ORBIT_BASE_URL ?? env.ORBIT_URL ?? "http://localhost:3000");
    const apiKey = String(option(interaction, "api_key") ?? env.ORBIT_API_KEY ?? "") || undefined;
    if (!Number.isInteger(workspaceId) || workspaceId <= 0) return response("Enter a valid workspace ID.");
    const config = { baseUrl: normalizeBaseUrl(rawUrl), workspaceId, apiKey };
    const details = await orbitRequest<{ workspace?: { name?: string; customName?: string; memberCount?: number } }>(config, "");
    if (apiKey) await orbitRequest(config, "/birthdays", { query: { days: 1 } });
    const now = Date.now();
    await env.DB.prepare(`INSERT INTO workspace_links
      (guild_id, workspace_id, api_url, api_key, linked_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(guild_id) DO UPDATE SET workspace_id = excluded.workspace_id,
      api_url = excluded.api_url, api_key = excluded.api_key, linked_by = excluded.linked_by,
      updated_at = excluded.updated_at`)
      .bind(guildId, workspaceId, config.baseUrl, apiKey ?? null, user.id, now, now).run();
    const workspace = details.workspace;
    return response(`Linked to **${text(workspace?.customName ?? workspace?.name, String(workspaceId))}**.\nInstance: ${config.baseUrl}\nWorkspace ID: ${workspaceId}\nAPI key: ${apiKey ? "Configured" : "Not set (public endpoints only)"}`);
  }

  if (name === "unlink") {
    const result = await env.DB.prepare("DELETE FROM workspace_links WHERE guild_id = ?")
      .bind(guildId).run() as { meta?: { changes?: number } };
    return response(result.meta?.changes ? "This server is no longer linked to an Orbit workspace." : "This server wasn't linked to an Orbit workspace.");
  }

  if (name === "announcements") {
    const action = subcommand(interaction) ?? "status";
    if (action === "set") {
      const channelId = String(option(interaction, "channel") ?? "");
      const roleId = option(interaction, "role");
      const reminder = Number(option(interaction, "reminder") ?? 15);
      if (!channelId) return response("Select a text channel.");
      const now = Date.now();
      await env.DB.prepare(`INSERT INTO session_announcement_settings
        (guild_id, channel_id, role_id, enabled, reminder_minutes, created_at, updated_at)
        VALUES (?, ?, ?, 1, ?, ?, ?)
        ON CONFLICT(guild_id) DO UPDATE SET channel_id = excluded.channel_id,
        role_id = excluded.role_id, enabled = 1, reminder_minutes = excluded.reminder_minutes,
        updated_at = excluded.updated_at`)
        .bind(guildId, channelId, roleId ?? null, reminder, now, now).run();
      return response(`Session announcements enabled in <#${channelId}>. Reminder: ${reminder} minutes before start. Ping role: ${roleId ? `<@&${roleId}>` : "None"}.`);
    }
    if (action === "disable") {
      const result = await env.DB.prepare("UPDATE session_announcement_settings SET enabled = 0, updated_at = ? WHERE guild_id = ?")
        .bind(Date.now(), guildId).run() as { meta?: { changes?: number } };
      return response(result.meta?.changes ? "Automatic session announcements have been disabled." : "Announcements were not configured on this server.");
    }
    const settings = await env.DB.prepare("SELECT channel_id, role_id, enabled, reminder_minutes FROM session_announcement_settings WHERE guild_id = ?")
      .bind(guildId).first<{ channel_id: string; role_id: string | null; enabled: number; reminder_minutes: number }>();
    if (!settings && env.SESSION_ANNOUNCEMENTS_CHANNEL_ID?.trim() &&
        (!env.GUILD_ID?.trim() || env.GUILD_ID.trim() === guildId)) {
      return response(`Announcements use the environment fallback in <#${env.SESSION_ANNOUNCEMENTS_CHANNEL_ID.trim()}>. Reminder: 15 minutes. Ping role: ${env.SESSION_ANNOUNCEMENTS_ROLE_ID?.trim() ? `<@&${env.SESSION_ANNOUNCEMENTS_ROLE_ID.trim()}>` : "None"}.`);
    }
    return response(settings
      ? `Announcements are **${settings.enabled ? "enabled" : "disabled"}** in <#${settings.channel_id}>. Reminder: ${settings.reminder_minutes} minutes. Ping role: ${settings.role_id ? `<@&${settings.role_id}>` : "None"}.`
      : "Not configured. Use `/announcements set` to enable announcements.");
  }

  if (name === "info") {
    const commandList = DISCORD_COMMANDS.map((command) => `/${command.name}`).sort().join(", ");
    return response(`**Orbit Bot**\nA Discord companion for Orbit workspaces.\n**Commands (${DISCORD_COMMANDS.length}):** ${commandList}\nUse \`/link\` to connect this server to an Orbit workspace.`);
  }

  const config = await getOrbitConfig(env, guildId);
  if (!config) return response(NOT_LINKED);

  if (name === "workspace") {
    const result = await orbitRequest<{ workspace?: Record<string, unknown> }>(config, "");
    const workspace = result.workspace;
    if (!workspace) return response("Orbit did not return workspace information.");
    const roles = Array.isArray(workspace.roles) ? workspace.roles as Array<{ name?: string }> : [];
    return response("", [embed(
      text(workspace.customName ?? workspace.name, `Workspace ${config.workspaceId}`),
      text(workspace.description, "No description set."),
      [
        { name: "Group ID", value: text(workspace.groupId ?? config.workspaceId), inline: true },
        { name: "Members", value: text(workspace.memberCount), inline: true },
        { name: "Roles", value: String(roles.length), inline: true },
        ...(roles.length ? [{ name: "Workspace roles", value: roles.slice(0, 10).map((role) => `• ${text(role.name, "Unnamed")}`).join("\n") }] : []),
      ],
    )]);
  }

  if (name === "members") {
    const data = await orbitRequest<{ members?: Array<{ userId?: number; username?: string; role?: { name?: string } }>; total?: number }>(config, "/members");
    const search = String(option(interaction, "search") ?? "").trim().toLowerCase();
    const page = Math.max(1, Number(option(interaction, "page") ?? 1));
    const filtered = (data.members ?? []).sort((a, b) => text(a.username, "").localeCompare(text(b.username, "")))
      .filter((member) => !search || `${member.username ?? ""} ${member.role?.name ?? ""}`.toLowerCase().includes(search));
    const pages = Math.max(1, Math.ceil(filtered.length / 10));
    const safePage = Math.min(page, pages);
    const shown = filtered.slice((safePage - 1) * 10, safePage * 10);
    return response("", [embed("Workspace members", `Showing ${shown.length} of ${filtered.length} member(s). Page ${safePage}/${pages}.`,
      shown.map((member) => ({ name: text(member.username, `User ${member.userId}`), value: `ID: ${text(member.userId)}\nRole: ${text(member.role?.name, "None")}`, inline: true }))
    )]);
  }

  if (name === "member") {
    const userId = String(option(interaction, "user_id") ?? "").trim();
    if (!/^\d+$/.test(userId)) return response("The Roblox user ID must be numeric.");
    const result = await orbitRequest<{ data?: OrbitMemberData }>(config, `/member/${encodeURIComponent(userId)}`);
    const member = result.data;
    if (!member) return response("Orbit did not return data for that member.");
    const subject = member.user ?? member;
    const fields: NonNullable<Embed["fields"]> = [
      { name: "Roblox ID", value: text(subject.userid ?? member.userid ?? userId), inline: true },
      { name: "Rank", value: text(member.rank?.roleName, "Unknown"), inline: true },
      { name: "Admin", value: member.isAdmin ? "Yes" : "No", inline: true },
      { name: "Discord ID", value: text(member.discordId, "Not linked"), inline: true },
      { name: "Timezone", value: text(member.timezone, "Not set"), inline: true },
      { name: "Birthday", value: member.birthdayDay && member.birthdayMonth ? `${member.birthdayMonth}/${member.birthdayDay}` : "Not set", inline: true },
    ];
    if (member.lineManager) fields.push({ name: "Line manager", value: text(member.lineManager.username ?? member.lineManager.userid), inline: true });
    if (member.notice) fields.push({ name: "Active notice", value: `${text(member.notice.reason, "No reason")}\nEnds ${timestamp(member.notice.endTime, "R")}` });
    return response("", [embed(text(subject.username, `User ${userId}`), undefined, fields)]);
  }

  if (name === "activity") {
    const days = Number(option(interaction, "days") ?? 7);
    const userId = String(option(interaction, "user_id") ?? "").trim();
    if (userId && !/^\d+$/.test(userId)) return response("The Roblox user ID must be numeric.");
    const startDate = new Date(Date.now() - days * 86_400_000).toISOString();
    if (userId) {
      const data = await orbitRequest<{ user?: { username?: string }; activity?: { sessions?: Array<{ active?: boolean; startTime?: string; endTime?: string | null; duration?: number }>; totalSessions?: number; totalActivityTime?: number; averageSessionLength?: number } }>(config, `/member/${encodeURIComponent(userId)}/activity`, { query: { startDate, limit: 50 } });
      const activity = data.activity ?? {};
      const sessions = activity.sessions ?? [];
      const fields = [
        { name: "Total time", value: duration(number(activity.totalActivityTime) * 60), inline: true },
        { name: "Sessions", value: String(number(activity.totalSessions, sessions.length)), inline: true },
        { name: "Average session", value: duration(number(activity.averageSessionLength) * 60), inline: true },
        { name: "Recent sessions", value: sessions.slice(0, 10).map((session) => `• ${session.active ? "🟢 active" : session.endTime ? "✅ ended" : "⚪ open"} • ${timestamp(session.startTime, "d")} • ${session.duration ? duration(session.duration * 60) : "ongoing"}`).join("\n") || "No sessions in this period." },
      ];
      return response("", [embed(`Activity • ${text(data.user?.username, `User ${userId}`)}`, `Last ${days} day(s).`, fields)]);
    }
    const data = await orbitRequest<{ sessions?: Array<{ active?: boolean; endTime?: string | null; duration?: number; startTime?: string; username?: string; userId?: string }> }>(config, "/activity", { query: { startDate } });
    const sessions = data.sessions ?? [];
    const active = sessions.filter((session) => session.active).length;
    const ended = sessions.filter((session) => !session.active && session.endTime);
    const fields = [
      { name: "Currently active", value: String(active), inline: true },
      { name: "Completed", value: String(ended.length), inline: true },
      { name: "Tracked time", value: duration(ended.reduce((sum, session) => sum + number(session.duration), 0)), inline: true },
      { name: "Latest sessions", value: sessions.slice(0, 12).map((session) => `${session.active ? "🟢" : "✅"} **${text(session.username, `User ${session.userId ?? "?"}`)}** • ${timestamp(session.startTime, "R")} • ${duration(number(session.duration))}`).join("\n") || "No sessions in this period." },
    ];
    return response("", [embed("Workspace activity", `Last ${days} day(s) • ${sessions.length} session(s).`, fields)]);
  }

  if (name === "birthdays") {
    const days = Number(option(interaction, "days") ?? 7);
    const data = await orbitRequest<{ birthdays?: Array<{ userId?: string; username?: string; daysAway?: number; nextBirthday?: string }>; filterDays?: number }>(config, "/birthdays", { query: { days } });
    const list = data.birthdays ?? [];
    return response("", [embed("Upcoming birthdays", `Next ${data.filterDays ?? days} day(s).`,
      [{ name: list.length ? `${list.length} birthday(s)` : "No birthdays", value: list.map((item) => `🎂 **${text(item.username, `User ${item.userId}`)}** — ${text(item.nextBirthday)} (${item.daysAway === 0 ? "today" : `in ${item.daysAway} day(s)`})`).join("\n") || "Nobody has a birthday in this window." }]
    )]);
  }

  if (name === "sessions") {
    const hours = Number(option(interaction, "hours") ?? 24);
    const status = option(interaction, "status") as string | undefined;
    const category = option(interaction, "category") as string | undefined;
    const limit = Number(option(interaction, "limit") ?? 10);
    const data = await orbitRequest<{ sessions?: OrbitSessionData[]; pagination?: { total?: number } }>(config, "/sessions/upcoming", { query: { hoursAhead: hours, status, category, limit } });
    const sessions = (data.sessions ?? []).slice(0, limit);
    const lines = sessions.map((session) => `**${text(session.name ?? session.type?.name, "Session")}** — ${timestamp(session.date)} (${timestamp(session.date, "R")})\n${text(session.type?.name, "General")} • ${session.cancelled ? "cancelled" : text(session.status, "scheduled")} • ${session.participants?.length ?? 0} participant(s)${session.host?.username ? ` • host **${session.host.username}**` : ""}`);
    return response("", [embed("Upcoming sessions", `Next ${hours} hour(s)${category ? ` • ${category}` : ""}${status ? ` • ${status}` : ""}.`,
      [{ name: sessions.length ? `${sessions.length} session(s)` : "No sessions", value: lines.join("\n\n") || "Nothing is scheduled in this window." },
        ...(data.pagination?.total === undefined ? [] : [{ name: "Total", value: `${data.pagination.total} session(s) in this window` }])]
    )]);
  }

  if (name === "allies") {
    const data = await orbitRequest<{ allies?: Array<{ name?: string; groupId?: number; representatives?: Array<{ username?: string }>; recentVisits?: Array<{ time?: string }> }>; total?: number }>(config, "/allies");
    const list = data.allies ?? [];
    const lines = list.slice(0, 10).map((item) => `🤝 **${text(item.name, "Unnamed ally")}** (group ${text(item.groupId)})${item.representatives?.length ? `\nReps: ${item.representatives.map((rep) => text(rep.username, "?")).join(", ")}` : ""}${item.recentVisits?.[0]?.time ? `\nLast visit: ${timestamp(item.recentVisits[0].time, "R")}` : ""}`);
    return response("", [embed("Workspace allies", `${data.total ?? list.length} alliance(s).`, [{ name: "Alliances", value: lines.join("\n\n") || "This workspace has no alliances yet." }])]);
  }

  if (name === "departments") {
    const data = await orbitRequest<{ data?: Array<{ name?: string; color?: string }> }>(config, "/departments");
    const list = data.data ?? [];
    return response("", [embed("Workspace departments", `${list.length} department(s).`, [{ name: "Departments", value: list.map((item) => `• **${text(item.name, "Unnamed")}**${item.color ? ` • ${item.color}` : ""}`).join("\n") || "This workspace has no departments yet." }])]);
  }

  if (name === "docs") {
    const data = await orbitRequest<{ documents?: Array<{ name?: string; updatedAt?: string; author?: { username?: string }; roles?: Array<{ name?: string }> }>; total?: number }>(config, "/docs");
    const list = data.documents ?? [];
    const lines = list.slice(0, 15).map((doc) => `📄 **${text(doc.name, "Untitled")}** — updated ${timestamp(doc.updatedAt, "R")} by ${text(doc.author?.username, "unknown")}${doc.roles?.length ? ` • ${doc.roles.map((role) => text(role.name, "?")).join(", ")}` : ""}`);
    return response("", [embed("Workspace documents", `${data.total ?? list.length} document(s).`, [{ name: "Latest documents", value: lines.join("\n") || "This workspace has no documents yet." }])]);
  }

  if (name === "roles") {
    const data = await orbitRequest<{ data?: Array<{ name?: string; isOwnerRole?: boolean; permissions?: string[]; groupRoles?: number[] }> }>(config, "/roles");
    const list = data.data ?? [];
    const lines = list.map((role) => `• **${text(role.name, "Unnamed")}**${role.isOwnerRole ? " • Owner" : ""} • ${role.permissions?.length ?? 0} permission(s) • ${role.groupRoles?.length ?? 0} group role(s)`);
    return response("", [embed("Workspace roles", `${list.length} role(s).`, [{ name: "Roles", value: lines.join("\n") || "This workspace has no roles yet." }])]);
  }

  if (name === "notices") {
    const status = String(option(interaction, "status") ?? "active");
    const data = await orbitRequest<{ data?: Array<{ username?: string; userId?: string; reason?: string; startTime?: string; endTime?: string; approved?: boolean; reviewed?: boolean; revoked?: boolean }> }>(config, "/notices");
    const now = Date.now();
    const list = (data.data ?? []).filter((item) => {
      const start = new Date(text(item.startTime, "0")).getTime();
      const end = new Date(text(item.endTime, "0")).getTime();
      if (status === "active") return Boolean(item.approved) && !item.revoked && start <= now && end >= now;
      if (status === "pending") return !item.reviewed;
      if (status === "approved") return Boolean(item.approved);
      if (status === "revoked") return Boolean(item.revoked);
      return true;
    });
    const lines = list.slice(0, 12).map((item) => `📝 **${text(item.username, `User ${item.userId}`)}** — ${timestamp(item.endTime, "R")} (${item.approved ? "approved" : "not approved"}, ${item.reviewed ? "reviewed" : "pending"}${item.revoked ? ", revoked" : ""})\n${trunc(text(item.reason, "No reason"), 150)}`);
    return response("", [embed("Inactivity notices", `Showing ${list.length} ${status === "all" ? "" : `${status} `}notice(s).`, [{ name: "Notices", value: lines.join("\n\n") || "No notices matched that filter." }])]);
  }

  if (name === "resignations") {
    const status = String(option(interaction, "status") ?? "pending");
    const data = await orbitRequest<{ data?: Array<{ username?: string; userId?: string; lastWorkingDay?: string; reason?: string; approved?: boolean; reviewed?: boolean }> }>(config, "/resignations");
    const list = (data.data ?? []).filter((item) => {
      if (status === "pending") return !item.reviewed;
      if (status === "approved") return Boolean(item.reviewed) && Boolean(item.approved);
      if (status === "rejected") return Boolean(item.reviewed) && !item.approved;
      return true;
    });
    const lines = list.slice(0, 12).map((item) => `📤 **${text(item.username, `User ${item.userId}`)}** — ${item.lastWorkingDay ? `last day ${String(item.lastWorkingDay).slice(0, 10)}` : "no last day"} • ${item.reviewed ? (item.approved ? "approved" : "rejected") : "pending"}\n${trunc(text(item.reason, "No reason"), 150)}`);
    return response("", [embed("Staff resignations", `Showing ${list.length} ${status === "all" ? "" : `${status} `}resignation(s).`, [{ name: "Resignations", value: lines.join("\n\n") || "No resignations matched that filter." }])]);
  }

  if (name === "wall") {
    const content = String(option(interaction, "post") ?? "").trim();
    if (content) {
      if (!hasPermission(interaction, MANAGE_GUILD)) return response("You need the **Manage Server** permission to post to the wall.");
      const data = await orbitRequest<{ post?: { content?: string; author?: { username?: string } } }>(config, "/wall", { method: "POST", body: { content } });
      return response("", [embed("Posted to the wall", text(data.post?.content, content), [{ name: "Author", value: text(data.post?.author?.username, user.username ?? "Unknown") }])]);
    }
    const limit = Number(option(interaction, "limit") ?? 10);
    const data = await orbitRequest<{ posts?: Array<{ content?: string; createdAt?: string; author?: { username?: string } }> }>(config, "/wall", { query: { limit } });
    const list = data.posts ?? [];
    const lines = list.map((post) => `💬 **${text(post.author?.username, "Unknown")}** — ${timestamp(post.createdAt, "R")}\n${trunc(text(post.content, ""), 240)}`);
    return response("", [embed("Workspace wall", `Showing the latest ${list.length} post(s).`, [{ name: "Latest posts", value: lines.join("\n\n") || "The wall is empty." }])]);
  }

  if (name === "rank") {
    const userId = String(option(interaction, "user_id") ?? "").trim();
    const roleId = String(option(interaction, "role_id") ?? "").trim();
    if (!/^\d+$/.test(userId) || !/^\d+$/.test(roleId)) return response("Both the user ID and role ID must be numeric.");
    const result = await orbitRequest<{ message?: string }>(config, "/rank", { method: "PATCH", body: { userid: userId, roleid: roleId } });
    return response(`**User ranked**\n${text(result.message, `User ${userId} was ranked to role ${roleId}.`)}\nUser ID: ${userId} • Role ID: ${roleId}`);
  }

  return response("That command is not supported by this deployment.");
}

async function runInteraction(interaction: Interaction, env: Env): Promise<void> {
  try {
    const payload = await executeCommand(interaction, env);
    await editOriginal(interaction, env, payload);
  } catch (error) {
    console.error("Command execution failed", error);
    const content = error instanceof OrbitApiError
      ? `Orbit API error: ${error.message}`
      : "Something went wrong while handling that command.";
    await editOriginal(interaction, env, { content }).catch((responseError) => {
      console.error("Could not send command error response", responseError);
    });
  }
}

async function resolveSessionTiming(session: OrbitSessionData, reminderMinutes: number) {
  const startValue = session.date ?? session.startedAt;
  const start = startValue ? new Date(String(startValue)) : null;
  const explicitEnd = session.endedAt ?? (typeof session.ended === "string" ? session.ended : null);
  const end = explicitEnd ? new Date(String(explicitEnd)) : start ? new Date(start.getTime() + 3_600_000) : null;
  const now = Date.now();
  const status = String(session.status ?? "").toLowerCase();
  if (session.cancelled || status === "cancelled") return { state: "cancelled", start, end };
  if (status === "ended" || session.ended === true || (end && now >= end.getTime())) return { state: "ended", start, end };
  if (status === "in_progress" || status === "in-progress" || session.startedAt || (start && now >= start.getTime())) return { state: "in-progress", start, end };
  if (start && now >= start.getTime() - reminderMinutes * 60_000) return { state: "joinable", start, end };
  return { state: "scheduled", start, end };
}

async function fingerprint(value: unknown): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(value)));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function runAnnouncementTick(env: Env): Promise<void> {
  const settingsResult = await env.DB.prepare(`SELECT s.guild_id, s.channel_id, s.role_id, s.reminder_minutes,
      l.workspace_id, l.api_url, l.api_key
    FROM session_announcement_settings s
    LEFT JOIN workspace_links l ON l.guild_id = s.guild_id
    WHERE s.enabled = 1`).all<{
      guild_id: string; channel_id: string; role_id: string | null; reminder_minutes: number;
      workspace_id: number | null; api_url: string | null; api_key: string | null;
    }>();
  const rows = settingsResult.results;
  if (env.GUILD_ID?.trim() && env.SESSION_ANNOUNCEMENTS_CHANNEL_ID?.trim()) {
    const stored = await env.DB.prepare("SELECT enabled FROM session_announcement_settings WHERE guild_id = ?")
      .bind(env.GUILD_ID.trim()).first<{ enabled: number }>();
    if (!stored) {
      rows.push({
        guild_id: env.GUILD_ID.trim(),
        channel_id: env.SESSION_ANNOUNCEMENTS_CHANNEL_ID.trim(),
        role_id: env.SESSION_ANNOUNCEMENTS_ROLE_ID?.trim() || null,
        reminder_minutes: 15,
        workspace_id: Number(env.ORBIT_WORKSPACE_ID) || null,
        api_url: env.ORBIT_BASE_URL ?? env.ORBIT_URL ?? null,
        api_key: env.ORBIT_API_KEY ?? null,
      });
    }
  }

  for (const row of rows) {
    try {
    const workspaceId = row.workspace_id ?? Number(env.ORBIT_WORKSPACE_ID);
    const baseUrl = row.api_url ?? env.ORBIT_BASE_URL ?? env.ORBIT_URL;
    if (!baseUrl || !Number.isInteger(workspaceId) || workspaceId <= 0) continue;
    const config: OrbitConfig = {
      baseUrl: normalizeBaseUrl(baseUrl),
      workspaceId,
      apiKey: row.api_key ?? env.ORBIT_API_KEY,
    };
    const sessions: OrbitSessionData[] = [];
    for (let page = 1; page <= 10; page += 1) {
      const data = await orbitRequest<{ sessions?: OrbitSessionData[]; pagination?: { totalPages?: number } }>(
        config,
        "/sessions/upcoming",
        { query: { page, limit: 100 } },
      );
      const batch = data.sessions ?? [];
      sessions.push(...batch);
      if (!batch.length || (data.pagination?.totalPages && page >= data.pagination.totalPages) || batch.length < 100) break;
    }
    const seen = new Set<string>();

    for (const session of sessions) {
      const sessionId = text(session.id, "");
      if (!sessionId) continue;
      seen.add(sessionId);
      const timing = await resolveSessionTiming(session, row.reminder_minutes);
      const existing = await env.DB.prepare("SELECT message_id, channel_id, fingerprint, status, reminded_at FROM session_announcements WHERE guild_id = ? AND session_id = ?")
        .bind(row.guild_id, sessionId).first<{ message_id: string; channel_id: string; fingerprint: string; status: string; reminded_at: number | null }>();
      if (!existing && ["ended", "cancelled"].includes(timing.state)) continue;

      const snapshot = {
        name: session.name, date: session.date, startedAt: session.startedAt, ended: session.ended,
        endedAt: session.endedAt, cancelled: session.cancelled, status: timing.state,
        type: session.type, host: session.host, participants: session.participants,
      };
      const signature = await fingerprint(snapshot);
      const needsReminder = ["joinable", "in-progress"].includes(timing.state) && !existing?.reminded_at;
      const roleId = needsReminder ? row.role_id : null;
      const start = timing.start && !Number.isNaN(timing.start.getTime()) ? timestamp(timing.start, "F") : "Not scheduled";
      const statusLine = timing.state === "cancelled" ? "This session has been cancelled."
        : timing.state === "ended" ? "This session has ended."
          : timing.state === "in-progress" ? "This session is happening right now."
            : timing.state === "joinable" ? "This session is about to start — you can join now."
              : "A session has been scheduled.";
      const sessionEmbed: Embed = {
        title: trunc(text(session.name ?? session.type?.name, "Session"), 256),
        description: `${statusLine}${session.cancellationReason ? `\nReason: ${trunc(session.cancellationReason, 500)}` : ""}`,
        color: timing.state === "cancelled" ? 0xed4245 : DEFAULT_COLOR,
        fields: [
          { name: "Type", value: `${text(session.type?.name, "Session")} (${text(session.type?.category, "session")})`, inline: true },
          { name: "Status", value: timing.state, inline: true },
          { name: "Start", value: start, inline: true },
          { name: "Host", value: text(session.host?.username, "Not assigned"), inline: true },
          { name: "Participants", value: String(session.participants?.length ?? 0), inline: true },
        ],
        footer: { text: `Session ID: ${sessionId}` },
        timestamp: new Date().toISOString(),
      };
      const body = {
        content: roleId ? `<@&${roleId}>` : "",
        embeds: [sessionEmbed],
        allowed_mentions: { roles: roleId ? [roleId] : [] },
      };

      let messageId = existing?.message_id;
      if (existing && existing.channel_id !== row.channel_id) {
        await discordRequest(env, `/channels/${existing.channel_id}/messages/${existing.message_id}`, "DELETE");
        messageId = undefined;
      }
      if (messageId) {
        const update = await discordRequest(env, `/channels/${row.channel_id}/messages/${messageId}`, "PATCH", body);
        if (update.status === 404) messageId = undefined;
      }
      if (!messageId) {
        const sent = await discordRequest(env, `/channels/${row.channel_id}/messages`, "POST", body);
        const message = await sent.json() as { id: string };
        messageId = message.id;
      }

      const now = Date.now();
      await env.DB.prepare(`INSERT INTO session_announcements
        (guild_id, session_id, channel_id, message_id, status, fingerprint, reminded_at, announced_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(guild_id, session_id) DO UPDATE SET channel_id = excluded.channel_id,
        message_id = excluded.message_id, status = excluded.status, fingerprint = excluded.fingerprint,
        reminded_at = COALESCE(session_announcements.reminded_at, excluded.reminded_at), updated_at = excluded.updated_at`)
        .bind(row.guild_id, sessionId, row.channel_id, messageId, timing.state, signature, needsReminder ? now : null, now, now).run();
    }

    const announcements = await env.DB.prepare("SELECT session_id, channel_id, message_id FROM session_announcements WHERE guild_id = ?")
      .bind(row.guild_id).all<{ session_id: string; channel_id: string; message_id: string }>();
    for (const old of announcements.results) {
      if (seen.has(old.session_id)) continue;
      await discordRequest(env, `/channels/${old.channel_id}/messages/${old.message_id}`, "DELETE");
      await env.DB.prepare("DELETE FROM session_announcements WHERE guild_id = ? AND session_id = ?")
        .bind(row.guild_id, old.session_id).run();
    }
    } catch (error) {
      console.error(`Session announcement sync failed for guild ${row.guild_id}`, error);
    }
  }
}

export default {
  async fetch(request: Request, env: Env, context: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health") {
      return new Response("OK", { status: 200 });
    }
    if (request.method !== "POST" || url.pathname !== "/interactions") {
      return new Response("Not found", { status: 404 });
    }

    const body = await request.text();
    if (!await verifySignature(request, body, env.DISCORD_PUBLIC_KEY)) {
      return new Response("Invalid request signature", { status: 401 });
    }

    let interaction: Interaction;
    try {
      interaction = JSON.parse(body) as Interaction;
    } catch {
      return new Response("Invalid JSON", { status: 400 });
    }

    if (interaction.type === 1) return json({ type: 1 });
    if (interaction.type !== 2 || !interaction.data?.name) return new Response("Unsupported interaction", { status: 400 });

    const ephemeral = PRIVATE_COMMANDS.has(interaction.data.name);
    context.waitUntil(runInteraction(interaction, env));
    return json({
      type: 5,
      ...(ephemeral ? { data: { flags: 64 } } : {}),
    });
  },

  async scheduled(_controller: unknown, env: Env, context: ExecutionContext): Promise<void> {
    context.waitUntil(runAnnouncementTick(env).catch((error) => {
      console.error("Session announcement schedule failed", error);
    }));
  },
};
