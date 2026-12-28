import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { accountsForGogOAuth, googleOAuthContexts, prepareGogOAuth } from "../src/gog-oauth.js";

const homes: string[] = [];
afterEach(async () => { await Promise.all(homes.splice(0).map((home) => rm(home, { recursive: true, force: true }))); });

async function fixture(agentId = "agent.apps.googleusercontent.com") {
  const home = await mkdtemp(join(tmpdir(), "ryanos-oauth-test-"));
  homes.push(home);
  const contexts = googleOAuthContexts({ XDG_CONFIG_HOME: home });
  for (const [context, file, id] of [
    [contexts.standard, "credentials.json", "standard.apps.googleusercontent.com"],
    [contexts.agentGmail, "credentials-ryanos-agent.json", agentId]
  ] as const) {
    await mkdir(join(context.configHome, "gogcli"), { recursive: true });
    await writeFile(join(context.configHome, "gogcli", file), JSON.stringify({ client_id: id }));
  }
  return contexts;
}

describe("Google workflow isolation", () => {
  it("pins the client, separate file keyring and config directory over ambient routing", async () => {
    const { agentGmail: agent, agentCalendar, standard } = await fixture();
    const result = await prepareGogOAuth(["--account", "same@example.com", "calendar", "events"], {
      GOG_ACCESS_TOKEN: "ambient-token-must-not-be-used",
      GOG_CLIENT: "human",
      GOG_AUTH_MODE: "adc",
      XDG_CONFIG_HOME: standard.configHome,
      GOG_KEYRING_BACKEND: "keychain"
    }, agent);
    expect(result.args.slice(0, 2)).toEqual(["--client", "ryanos-agent"]);
    expect(result.env).toMatchObject({ GOG_CLIENT: "ryanos-agent", XDG_CONFIG_HOME: agent.configHome, GOG_HOME: agent.configHome, GOG_KEYRING_BACKEND: "file" });
    expect(result.env).not.toHaveProperty("GOG_ACCESS_TOKEN");
    expect(result.env).not.toHaveProperty("GOG_AUTH_MODE");
    expect(agent.configHome).not.toBe(standard.configHome);
    expect(agent.configHome).not.toBe(agentCalendar.configHome);
  });

  it("refuses a copied human client ID even under a different alias and store", async () => {
    const { agentGmail: agent } = await fixture("standard.apps.googleusercontent.com");
    await expect(prepareGogOAuth(["auth", "add"], {}, agent)).rejects.toThrow("different OAuth client ID");
  });

  it("does not fall back to human credentials when agent credentials are missing", async () => {
    const { agentGmail: agent } = await fixture();
    await rm(join(agent.configHome, "gogcli", "credentials-ryanos-agent.json"));
    await expect(prepareGogOAuth(["auth", "list"], {}, agent)).rejects.toThrow("separate Google setup");
  });

  it("rejects a shared store and unsafe client names", () => {
    expect(() => googleOAuthContexts({ XDG_CONFIG_HOME: "/tmp/human", RYANOS_GOOGLE_AGENT_HOME: "/tmp/human" })).toThrow("separate credential stores");
    expect(() => googleOAuthContexts({ RYANOS_GOOGLE_AGENT_CLIENT: "../default" })).toThrow("client name");
  });

  it("does not import a different client's account or an ambiguous legacy entry", () => {
    const contexts = googleOAuthContexts({ XDG_CONFIG_HOME: "/tmp/human" });
    const own = { email: "same@example.com", client: "ryanos-agent" };
    expect(accountsForGogOAuth([
      { email: "same@example.com", client: "default" }, own, "same@example.com", { email: "other@example.com" }
    ], contexts.agentGmail)).toEqual([own]);
  });
});
