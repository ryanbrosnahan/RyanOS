import { describe, expect, it } from "vitest";
import { GogGmailClient, type GogRunner } from "../src/gog-gmail.js";

describe("GogGmailClient", () => {
  it("keeps every operation in the explicitly selected OAuth store", async () => {
    const calls: string[][] = [];
    const client = new GogGmailClient({
      oauth: { clientName: "isolated", configHome: "/tmp/ryanos-isolated-test" },
      env: { GOG_CLIENT: "wrong", GOG_ACCESS_TOKEN: "must-not-be-used" },
      runner: async (args, options) => {
        calls.push(args);
        expect(options.env.XDG_CONFIG_HOME).toBe("/tmp/ryanos-isolated-test");
        expect(options.env.GOG_CLIENT).toBe("isolated");
        expect(options.env.GOG_ACCESS_TOKEN).toBeUndefined();
        return { exitCode: 0, stderr: "", stdout: JSON.stringify({
          authUrl: "https://accounts.google.com/o/oauth2/auth?client_id=test",
          id: "one", summary: "Test",
          start: { dateTime: "2026-10-27T10:00:00Z" }, end: { dateTime: "2026-10-27T11:00:00Z" }
        }) };
      }
    });
    await client.doctor();
    await client.listAccounts();
    await client.startRemoteAuth({ email: "same@example.com" });
    await client.completeRemoteAuth({ email: "same@example.com", redirectUrl: "http://localhost/oauth2/callback?code=test" });
    await client.searchMessages({ accountEmail: "same@example.com", query: "in:inbox", max: 1 });
    await client.getMessage({ accountEmail: "same@example.com", messageId: "one" });
    await client.getThread({ accountEmail: "same@example.com", threadId: "one" });
    expect(calls.length).toBeGreaterThan(5);
    for (const args of calls) expect(args.slice(0, 2)).toEqual(["--client", "isolated"]);
  });

  it("constructs Gmail search and get commands with no-send guard", async () => {
    const calls: string[][] = [];
    const runner: GogRunner = async (args) => {
      calls.push(args);
      if (args.includes("search")) {
        return {
          exitCode: 0,
          stderr: "",
          stdout: JSON.stringify({
            messages: [
              {
                id: "msg-1",
                threadId: "thread-1",
                subject: "Court filing",
                from: "sender@example.com"
              }
            ]
          })
        };
      }
      return {
        exitCode: 0,
        stderr: "",
        stdout: JSON.stringify({
          id: "msg-1",
          headers: {
            Subject: "Court filing",
            From: "sender@example.com",
            To: "ryan@example.com"
          },
          text: "Please review this filing."
        })
      };
    };
    const client = new GogGmailClient({ runner });

    const messages = await client.searchMessages({
      accountEmail: "ryan@example.com",
      query: "in:inbox is:unread newer_than:7d",
      max: 25
    });
    const message = await client.getMessage({
      accountEmail: "ryan@example.com",
      messageId: "msg-1"
    });

    expect(calls[0]).toEqual([
      "--gmail-no-send",
      "--account",
      "ryan@example.com",
      "gmail",
      "search",
      "in:inbox is:unread newer_than:7d",
      "--max",
      "25",
      "--json"
    ]);
    expect(calls[1]).toEqual([
      "--gmail-no-send",
      "--account",
      "ryan@example.com",
      "gmail",
      "get",
      "msg-1",
      "--sanitize-content",
      "--json"
    ]);
    expect(messages).toEqual([
      expect.objectContaining({
        id: "msg-1",
        subject: "Court filing"
      })
    ]);
    expect(message).toMatchObject({
      id: "msg-1",
      subject: "Court filing",
      from: "sender@example.com",
      to: "ryan@example.com",
      bodyText: "Please review this filing."
    });
  });

  it("parses account lists from gog auth JSON", async () => {
    const runner: GogRunner = async () => ({
      exitCode: 0,
      stderr: "",
      stdout: JSON.stringify({
        accounts: [
          {
            email: "one@example.com",
            displayName: "One",
            services: ["gmail"]
          },
          "two@example.com"
        ]
      })
    });
    const client = new GogGmailClient({ runner });

    await expect(client.listAccounts()).resolves.toEqual([
      expect.objectContaining({
        email: "one@example.com",
        displayName: "One",
        scopes: ["gmail"]
      }),
      expect.objectContaining({
        email: "two@example.com",
        scopes: ["gmail"]
      })
    ]);
  });

  it("constructs remote Gmail auth commands", async () => {
    const calls: string[][] = [];
    const runner: GogRunner = async (args) => {
      calls.push(args);
      if (args.includes("1")) {
        return {
          exitCode: 0,
          stderr: "",
          stdout: JSON.stringify({
            authUrl: "https://accounts.google.com/o/oauth2/v2/auth?client_id=test"
          })
        };
      }
      return {
        exitCode: 0,
        stderr: "",
        stdout: JSON.stringify({ status: "stored" })
      };
    };
    const client = new GogGmailClient({ runner });

    await expect(client.startRemoteAuth({ email: "chrissy@example.com" })).resolves.toMatchObject({
      authUrl: "https://accounts.google.com/o/oauth2/v2/auth?client_id=test&include_granted_scopes=false"
    });
    await expect(
      client.completeRemoteAuth({
        email: "chrissy@example.com",
        redirectUrl: "https://example.com/oauth2/callback?code=abc"
      })
    ).resolves.toMatchObject({
      raw: { status: "stored" }
    });

    expect(calls[0]).toEqual([
      "auth",
      "add",
      "chrissy@example.com",
      "--services",
      "gmail",
      "--readonly",
      "--gmail-no-send",
      "--remote",
      "--step",
      "1",
      "--json"
    ]);
    expect(calls[1]).toEqual([
      "auth",
      "add",
      "chrissy@example.com",
      "--services",
      "gmail",
      "--readonly",
      "--gmail-no-send",
      "--remote",
      "--step",
      "2",
      "--auth-url",
      "https://example.com/oauth2/callback?code=abc",
      "--json"
    ]);
  });

  it("parses live gog Gmail thread search and wrapped get output", async () => {
    const runner: GogRunner = async (args) => {
      if (args.includes("search")) {
        return {
          exitCode: 0,
          stderr: "",
          stdout: JSON.stringify({
            nextPageToken: "next",
            threads: [
              {
                id: "thread-1",
                date: "Jun 21",
                from: "sender@example.com",
                subject: "Question",
                labels: ["INBOX", "UNREAD"],
                messageCount: 1
              }
            ]
          })
        };
      }
      return {
        exitCode: 0,
        stderr: "",
        stdout: JSON.stringify({
          id: "thread-1",
          messages: [{
            headers: {
              date: "Sun, 21 Jun 2026 10:00:00 -0500",
              from: "sender@example.com",
              message_id: "<message-1@example.com>",
              subject: "Question",
              to: "ryan@example.com"
            },
            body: "Can you take a look at this?",
            message: {
              id: "message-1",
              threadId: "thread-1",
              snippet: "Can you take a look"
            }
          }]
        })
      };
    };
    const client = new GogGmailClient({ runner });

    const page = await client.searchMessagePage({
      accountEmail: "ryan@example.com",
      query: "in:inbox is:unread newer_than:7d",
      max: 25
    });
    const thread = await client.getThread({
      accountEmail: "ryan@example.com",
      threadId: page.messages[0]!.id
    });

    expect(page).toMatchObject({
      nextPageToken: "next",
      messages: [
      expect.objectContaining({
        id: "thread-1",
        subject: "Question",
        from: "sender@example.com",
        messageCount: 1
      })
    ]});
    expect(thread.messages[0]).toMatchObject({
      id: "message-1",
      threadId: "thread-1",
      subject: "Question",
      from: "sender@example.com",
      to: "ryan@example.com",
      bodyText: "Can you take a look at this?"
    });
  });
});
