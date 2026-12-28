import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";

export type GogOAuthContext = {
  clientName: string;
  configHome: string;
  distinctFrom?: { clientName: string; configHome: string };
};

function validate(context: GogOAuthContext): void {
  if (!/^[a-zA-Z0-9_-]+$/.test(context.clientName) || !isAbsolute(context.configHome)) {
    throw new Error("Google OAuth client name and absolute credential-store path must be configured.");
  }
  if (context.distinctFrom) {
    validate(context.distinctFrom);
    if (resolve(context.configHome) === resolve(context.distinctFrom.configHome)) {
      throw new Error("AI and standard Google access must use separate credential stores.");
    }
  }
}

export function googleOAuthContexts(env: NodeJS.ProcessEnv = process.env): {
  standard: GogOAuthContext;
  agentGmail: GogOAuthContext;
  agentCalendar: GogOAuthContext;
} {
  const platformHome = process.platform === "darwin"
    ? join(homedir(), "Library", "Application Support")
    : join(homedir(), ".config");
  const standard = {
    clientName: env.RYANOS_GOOGLE_STANDARD_CLIENT?.trim() || env.GOG_CLIENT?.trim() || "default",
    configHome: env.XDG_CONFIG_HOME?.trim() || platformHome
  };
  const agentBase = {
    clientName: env.RYANOS_GOOGLE_AGENT_CLIENT?.trim() || "ryanos-agent",
    configHome: env.RYANOS_GOOGLE_AGENT_HOME?.trim() || join(standard.configHome, "ryanos-agent"),
    distinctFrom: standard
  };
  validate(standard);
  const agentGmail = { ...agentBase, configHome: join(agentBase.configHome, "gmail") };
  const agentCalendar = { ...agentBase, configHome: join(agentBase.configHome, "calendar") };
  // Check the configured root as well as the per-service stores.
  validate(agentBase);
  validate(agentGmail);
  validate(agentCalendar);
  return { standard, agentGmail, agentCalendar };
}

async function clientId(context: GogOAuthContext): Promise<string> {
  const file = context.clientName === "default" ? "credentials.json" : `credentials-${context.clientName}.json`;
  try {
    const value = JSON.parse(await readFile(join(context.configHome, "gogcli", file), "utf8"));
    const id: unknown = (value.installed ?? value.web ?? value).client_id;
    if (typeof id === "string" && id.endsWith(".apps.googleusercontent.com")) return id;
  } catch {
    // Never include credential contents or a parser error in diagnostics.
  }
  throw new Error("Google OAuth credentials are missing or invalid for this workflow. Complete its separate Google setup.");
}

export async function prepareGogOAuth(
  args: string[],
  env: NodeJS.ProcessEnv,
  context?: GogOAuthContext
): Promise<{ args: string[]; env: NodeJS.ProcessEnv }> {
  if (!context) return { args, env };
  validate(context);
  if (context.distinctFrom && await clientId(context) === await clientId(context.distinctFrom)) {
    throw new Error("AI Google access must use a different OAuth client ID from standard Google access.");
  }
  const isolatedEnv: NodeJS.ProcessEnv = {
    ...env,
    XDG_CONFIG_HOME: context.configHome,
    GOG_HOME: context.configHome,
    GOG_CLIENT: context.clientName,
    GOG_KEYRING_BACKEND: "file"
  };
  // Ambient direct tokens must never bypass the selected OAuth client/store.
  delete isolatedEnv.GOG_ACCESS_TOKEN;
  delete isolatedEnv.GOG_AUTH_MODE;
  return { args: ["--client", context.clientName, ...args], env: isolatedEnv };
}

export function accountsForGogOAuth(accounts: unknown[], context?: GogOAuthContext): unknown[] {
  if (!context) return accounts;
  return accounts.filter((account) => account !== null && typeof account === "object" &&
    "client" in account && account.client === context.clientName);
}

/** Asks Google for only what this link names, not for everything the account allowed RyanOS before. */
export function withoutEarlierGrants(authUrl: string): string {
  const url = new URL(authUrl);
  url.searchParams.set("include_granted_scopes", "false");
  return url.toString();
}
