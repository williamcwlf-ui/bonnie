const stringOption = (name: string, description: string, required = false) => ({
  type: 3,
  name,
  description,
  required,
});

const integerOption = (name: string, description: string, required = false, min_value?: number, max_value?: number) => ({
  type: 4,
  name,
  description,
  required,
  ...(min_value === undefined ? {} : { min_value }),
  ...(max_value === undefined ? {} : { max_value }),
});

const choices = (values: Array<[string, string]>) =>
  values.map(([name, value]) => ({ name, value }));

export const DISCORD_COMMANDS = [
  { name: "activity", description: "Show recent workspace or member activity", options: [stringOption("user_id", "Roblox user ID"), integerOption("days", "How many days back to look (default 7)", false, 1, 90)] },
  { name: "allies", description: "List workspace alliances" },
  { name: "announcements", description: "Configure automatic session announcements", default_member_permissions: "32", options: [
    { type: 1, name: "set", description: "Configure session announcements", options: [
      { type: 7, name: "channel", description: "Announcement channel", required: true, channel_types: [0, 5] },
      { type: 8, name: "role", description: "Optional reminder ping role" },
      integerOption("reminder", "Minutes before the session (default 15)", false, 1, 120),
    ] },
    { type: 1, name: "disable", description: "Disable automatic announcements" },
    { type: 1, name: "status", description: "Show announcement settings" },
  ] },
  { name: "birthdays", description: "Show upcoming member birthdays", options: [integerOption("days", "How many days ahead (default 7, max 14)", false, 1, 14)] },
  { name: "departments", description: "List workspace departments" },
  { name: "docs", description: "List workspace documents" },
  { name: "info", description: "Get information about this bot" },
  { name: "link", description: "Link this server to an Orbit workspace", default_member_permissions: "32", options: [
    integerOption("workspace", "Orbit workspace / Roblox group ID", true, 1),
    stringOption("url", "Orbit instance URL"),
    stringOption("api_key", "Orbit API key"),
  ] },
  { name: "member", description: "Show a workspace member's details", options: [stringOption("user_id", "Roblox user ID", true)] },
  { name: "members", description: "List workspace members", options: [stringOption("search", "Filter by username or role"), integerOption("page", "Page number", false, 1)] },
  { name: "notices", description: "List inactivity notices", options: [{ ...stringOption("status", "Filter notices"), choices: choices([["Active", "active"], ["Pending review", "pending"], ["Approved", "approved"], ["Revoked", "revoked"], ["All", "all"]]) }] },
  { name: "rank", description: "Rank a Roblox user through Orbit", default_member_permissions: "268435456", options: [stringOption("user_id", "Roblox user ID", true), stringOption("role_id", "Roblox group role ID", true)] },
  { name: "resignations", description: "List staff resignations", options: [{ ...stringOption("status", "Filter resignations"), choices: choices([["Pending", "pending"], ["Approved", "approved"], ["Rejected", "rejected"], ["All", "all"]]) }] },
  { name: "roles", description: "List workspace roles" },
  { name: "sessions", description: "List upcoming workspace sessions", options: [
    integerOption("hours", "How many hours ahead (default 24)", false, 1, 720),
    { ...stringOption("status", "Filter by status"), choices: choices([["Scheduled", "scheduled"], ["In progress", "in-progress"], ["Ended", "ended"], ["Missed", "missed"]]) },
    { ...stringOption("category", "Filter by category"), choices: choices([["Shift", "shift"], ["Training", "training"], ["Event", "event"], ["Other", "other"]]) },
    integerOption("limit", "Maximum sessions to show (default 10)", false, 1, 25),
  ] },
  { name: "unlink", description: "Remove this server's Orbit workspace link", default_member_permissions: "32" },
  { name: "wall", description: "Read the workspace wall or post to it", options: [integerOption("limit", "Number of posts (default 10)", false, 1, 25), stringOption("post", "Text to post (requires Manage Server)")] },
  { name: "workspace", description: "Show linked workspace information" },
];
