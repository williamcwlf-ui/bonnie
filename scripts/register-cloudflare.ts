import "dotenv/config";
import { DISCORD_COMMANDS } from "../src/cloudflare/commands.js";

const token = process.env.TOKEN;
const applicationId = process.env.CLIENT_ID;

if (!token || !applicationId) {
  throw new Error("Set TOKEN and CLIENT_ID in .env before registering commands.");
}

const result = await fetch(
  `https://discord.com/api/v10/applications/${applicationId}/commands`,
  {
    method: "PUT",
    headers: {
      authorization: `Bot ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(DISCORD_COMMANDS),
  },
);

if (!result.ok) {
  throw new Error(`Discord rejected command registration (${result.status}): ${await result.text()}`);
}

console.log(`Registered ${DISCORD_COMMANDS.length} slash commands.`);
