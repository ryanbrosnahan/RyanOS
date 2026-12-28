import { spawn } from "node:child_process";
import { accountsForGogOAuth, prepareGogOAuth, withoutEarlierGrants, type GogOAuthContext } from "./gog-oauth.js";

export type GogCommandResult = {
  stdout: string;
  stderr: string;
  exitCode: number;
};

export type GogRunner = (
  args: string[],
  options: { command: string; env: NodeJS.ProcessEnv; timeoutMs: number }
) => Promise<GogCommandResult>;

export type GogAccount = {
  email: string;
  externalAccountId: string;
  displayName?: string;
  scopes: string[];
  status: string;
  raw: unknown;
};

export type GogSearchMessage = {
  id: string;
  threadId?: string;
  messageCount?: number;
  subject?: string;
  from?: string;
  date?: string;
  snippet?: string;
  labels?: string[];
  raw: unknown;
};

export type GogEmailMessage = GogSearchMessage & {
  to?: string;
  cc?: string;
  bodyText?: string;
  bodyHtml?: string;
};

export type GogSearchPage = {
  messages: GogSearchMessage[];
  nextPageToken?: string;
};

export type GogEmailThread = {
  id: string;
  messages: GogEmailMessage[];
  raw: unknown;
};

export type GogDoctorStatus = {
  installed: boolean;
  ok: boolean;
  version?: string;
  raw?: unknown;
  error?: string;
  stderr?: string;
};

export type GogRemoteAuthStart = {
  authUrl: string;
  raw?: unknown;
};

export type GogRemoteAuthComplete = {
  raw?: unknown;
};

export type GogGmailClientOptions = {
  oauth?: GogOAuthContext;
  command?: string;
  runner?: GogRunner;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
};

function defaultRunner(
  args: string[],
  options: { command: string; env: NodeJS.ProcessEnv; timeoutMs: number }
): Promise<GogCommandResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(options.command, args, {
      env: options.env,
      stdio: ["ignore", "pipe", "pipe"]
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new Error(`gog command timed out after ${options.timeoutMs}ms: ${args.join(" ")}`));
    }, options.timeoutMs);
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (exitCode) => {
      clearTimeout(timer);
      resolve({
        stdout,
        stderr,
        exitCode: exitCode ?? 1
      });
    });
  });
}

function parseJson(stdout: string, command: string): unknown {
  const trimmed = stdout.trim();
  if (!trimmed) return undefined;
  try {
    return JSON.parse(trimmed);
  } catch (err) {
    throw new Error(
      `gog ${command} returned non-JSON output: ${err instanceof Error ? err.message : String(err)}`
    );
  }
}

function ensureSuccess(result: GogCommandResult, command: string): void {
  if (result.exitCode === 0) return;
  const stderr = result.stderr.trim();
  throw new Error(`gog ${command} failed with exit ${result.exitCode}${stderr ? `: ${stderr}` : ""}`);
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function asRecordArray(value: unknown): Array<Record<string, unknown>> {
  if (!Array.isArray(value)) return [];
  return value.map(asRecord).filter((record): record is Record<string, unknown> => record !== undefined);
}

function textField(record: Record<string, unknown> | undefined, keys: string[]): string | undefined {
  if (!record) return undefined;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim().length > 0) return value;
    if (typeof value === "number") return String(value);
  }
  return undefined;
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => (typeof item === "string" ? item.trim() : ""))
    .filter((item) => item.length > 0);
}

function nestedRecord(record: Record<string, unknown> | undefined, key: string): Record<string, unknown> | undefined {
  return asRecord(record?.[key]);
}

function arrayPayload(payload: unknown, keys: string[]): unknown[] {
  if (Array.isArray(payload)) return payload;
  const record = asRecord(payload);
  if (!record) return [];
  for (const key of keys) {
    const value = record[key];
    if (Array.isArray(value)) return value;
  }
  return [];
}

function findUrlInPayload(payload: unknown): string | undefined {
  if (typeof payload === "string") {
    const match = payload.match(/https:\/\/[^\s"'<>]+/);
    return match?.[0];
  }
  if (Array.isArray(payload)) {
    for (const item of payload) {
      const found = findUrlInPayload(item);
      if (found) return found;
    }
    return undefined;
  }
  const record = asRecord(payload);
  if (!record) return undefined;
  for (const key of ["authUrl", "auth_url", "url", "authorizationUrl", "authorization_url"]) {
    const value = record[key];
    if (typeof value === "string" && value.startsWith("https://")) return value;
  }
  for (const value of Object.values(record)) {
    const found = findUrlInPayload(value);
    if (found) return found;
  }
  return undefined;
}

function headerValue(raw: unknown, name: string): string | undefined {
  const rawRecord = asRecord(raw);
  const messageRecord = nestedRecord(rawRecord, "message");
  const payloadRecord = nestedRecord(rawRecord, "payload") ?? nestedRecord(messageRecord, "payload");
  const headers = rawRecord?.headers ?? messageRecord?.headers ?? payloadRecord?.headers;
  if (Array.isArray(headers)) {
    const match = headers
      .map(asRecord)
      .find((header) => textField(header, ["name"])?.toLowerCase() === name.toLowerCase());
    return textField(match, ["value"]);
  }
  const headerRecord = asRecord(headers);
  if (!headerRecord) return undefined;
  const direct = headerRecord[name] ?? headerRecord[name.toLowerCase()] ?? headerRecord[name.toUpperCase()];
  return typeof direct === "string" ? direct : undefined;
}

function messageIdFromRecord(record: Record<string, unknown>): string | undefined {
  return textField(record, ["id", "messageId", "message_id", "externalId", "external_id"]);
}

function searchMessageFromUnknown(value: unknown): GogSearchMessage | undefined {
  if (typeof value === "string" && value.trim().length > 0) {
    return {
      id: value,
      raw: value
    };
  }
  const record = asRecord(value);
  const messageRecord = nestedRecord(record, "message");
  const id = record
    ? messageIdFromRecord(record) ?? (messageRecord ? messageIdFromRecord(messageRecord) : undefined)
    : undefined;
  if (!record || !id) return undefined;
  const message: GogSearchMessage = {
    id,
    raw: value
  };
  const threadId =
    textField(record, ["threadId", "thread_id"]) ?? textField(messageRecord, ["threadId", "thread_id"]);
  if (threadId) message.threadId = threadId;
  const messageCount = Number(
    textField(record, ["messageCount", "message_count", "messagesTotal", "messages_total"])
  );
  if (Number.isFinite(messageCount) && messageCount > 0) message.messageCount = messageCount;
  const subject = textField(record, ["subject", "title"]) ?? headerValue(value, "Subject");
  if (subject) message.subject = subject;
  const from = textField(record, ["from", "sender"]) ?? headerValue(value, "From");
  if (from) message.from = from;
  const date =
    textField(record, ["date", "internalDate", "receivedAt", "received_at"]) ??
    textField(messageRecord, ["date", "internalDate", "receivedAt", "received_at"]) ??
    headerValue(value, "Date");
  if (date) message.date = date;
  const snippet =
    textField(record, ["snippet", "summary", "preview"]) ??
    textField(messageRecord, ["snippet", "summary", "preview"]);
  if (snippet) message.snippet = snippet;
  const labels = stringList(record.labelIds ?? record.labels ?? messageRecord?.labelIds ?? messageRecord?.labels);
  if (labels.length > 0) message.labels = labels;
  return message;
}

function emailMessageFromUnknown(value: unknown, fallbackId: string): GogEmailMessage {
  const record = asRecord(value);
  const messageRecord = nestedRecord(record, "message");
  const search = record ? searchMessageFromUnknown(record) : undefined;
  const message: GogEmailMessage = {
    id: search?.id ?? fallbackId,
    raw: value
  };
  if (search?.threadId) message.threadId = search.threadId;
  if (search?.messageCount) message.messageCount = search.messageCount;
  const subject = search?.subject ?? headerValue(value, "Subject");
  if (subject) message.subject = subject;
  const from = search?.from ?? headerValue(value, "From");
  if (from) message.from = from;
  const to = textField(record, ["to"]) ?? textField(messageRecord, ["to"]) ?? headerValue(value, "To");
  if (to) message.to = to;
  const cc = textField(record, ["cc"]) ?? textField(messageRecord, ["cc"]) ?? headerValue(value, "Cc");
  if (cc) message.cc = cc;
  const date = search?.date ?? headerValue(value, "Date");
  if (date) message.date = date;
  const snippet =
    search?.snippet ??
    textField(record, ["snippet", "summary", "preview"]) ??
    textField(messageRecord, ["snippet", "summary", "preview"]);
  if (snippet) message.snippet = snippet;
  const bodyText =
    textField(record, ["bodyText", "body_text", "text", "plain", "content", "sanitizedContent", "body"]) ??
    textField(messageRecord, ["bodyText", "body_text", "text", "plain", "content", "sanitizedContent", "body"]);
  if (bodyText) message.bodyText = bodyText;
  const bodyHtml = textField(record, ["bodyHtml", "body_html", "html"]) ?? textField(messageRecord, ["bodyHtml", "body_html", "html"]);
  if (bodyHtml) message.bodyHtml = bodyHtml;
  if (search?.labels) message.labels = search.labels;
  return message;
}

function threadFromUnknown(value: unknown, fallbackId: string): GogEmailThread {
  const record = asRecord(value);
  const threadRecord = nestedRecord(record, "thread") ?? record;
  const id = textField(threadRecord, ["id", "threadId", "thread_id"]) ?? fallbackId;
  const rawMessages = arrayPayload(threadRecord, ["messages", "items", "results"]);
  return {
    id,
    messages: rawMessages.map((message, index) => emailMessageFromUnknown(message, `${id}:${index}`)),
    raw: value
  };
}

function accountFromUnknown(value: unknown): GogAccount | undefined {
  if (typeof value === "string" && value.includes("@")) {
    return {
      email: value,
      externalAccountId: value,
      scopes: ["gmail"],
      status: "active",
      raw: value
    };
  }
  const record = asRecord(value);
  const email = textField(record, ["email", "account", "accountEmail", "user", "id"]);
  if (!record || !email || !email.includes("@")) return undefined;
  const displayName = textField(record, ["displayName", "display_name", "name"]);
  const services = stringList(record.services ?? record.scopes ?? record.enabledServices);
  return {
    email,
    externalAccountId: textField(record, ["externalAccountId", "external_account_id", "id"]) ?? email,
    ...(displayName ? { displayName } : {}),
    scopes: services.length > 0 ? services : ["gmail"],
    status: textField(record, ["status"]) ?? "active",
    raw: value
  };
}

export class GogGmailClient {
  private readonly command: string;
  private readonly runner: GogRunner;
  private readonly env: NodeJS.ProcessEnv;
  private readonly timeoutMs: number;
  private readonly oauth: GogOAuthContext | undefined;

  constructor(options: GogGmailClientOptions = {}) {
    this.oauth = options.oauth;
    this.command = options.command ?? "gog";
    this.runner = options.runner ?? defaultRunner;
    this.env = options.env ?? process.env;
    this.timeoutMs = options.timeoutMs ?? 60000;
  }

  private async run(args: string[], timeoutMs = this.timeoutMs): Promise<GogCommandResult> {
    const prepared = await prepareGogOAuth(args, { ...process.env, ...this.env }, this.oauth);
    return this.runner(prepared.args, {
      command: this.command,
      env: prepared.env,
      timeoutMs
    });
  }

  async doctor(): Promise<GogDoctorStatus> {
    let version: string | undefined;
    try {
      const versionResult = await this.run(["--version"], 10000);
      if (versionResult.exitCode !== 0) {
        return {
          installed: false,
          ok: false,
          stderr: versionResult.stderr.trim(),
          error: versionResult.stderr.trim() || `gog --version exited ${versionResult.exitCode}`
        };
      }
      version = versionResult.stdout.trim() || versionResult.stderr.trim();
    } catch (err) {
      return {
        installed: false,
        ok: false,
        error: err instanceof Error ? err.message : String(err)
      };
    }

    try {
      const result = await this.run(["auth", "doctor", "--check", "--json"], 30000);
      const raw = parseJson(result.stdout, "auth doctor --check --json");
      const status: GogDoctorStatus = {
        installed: true,
        ok: result.exitCode === 0,
        raw
      };
      if (version) status.version = version;
      const stderr = result.stderr.trim();
      if (stderr) status.stderr = stderr;
      if (result.exitCode !== 0) status.error = stderr || `gog auth doctor exited ${result.exitCode}`;
      return status;
    } catch (err) {
      const status: GogDoctorStatus = {
        installed: true,
        ok: false,
        error: err instanceof Error ? err.message : String(err)
      };
      if (version) status.version = version;
      return status;
    }
  }

  async listAccounts(): Promise<GogAccount[]> {
    const args = ["auth", "list", "--check", "--json"];
    const result = await this.run(args, 30000);
    ensureSuccess(result, args.join(" "));
    const payload = parseJson(result.stdout, args.join(" "));
    return accountsForGogOAuth(arrayPayload(payload, ["accounts", "items", "results"]), this.oauth)
      .map(accountFromUnknown)
      .filter((account): account is GogAccount => account !== undefined);
  }

  async startRemoteAuth(input: { email: string }): Promise<GogRemoteAuthStart> {
    const args = [
      "auth",
      "add",
      input.email,
      "--services",
      "gmail",
      "--readonly",
      "--gmail-no-send",
      "--remote",
      "--step",
      "1",
      "--json"
    ];
    const result = await this.run(args, 30000);
    ensureSuccess(result, args.join(" "));
    const raw = parseJson(result.stdout, args.join(" "));
    const authUrl = findUrlInPayload(raw) ?? findUrlInPayload(result.stdout);
    if (!authUrl) {
      throw new Error("gog remote auth did not return an authorization URL.");
    }
    return { authUrl: withoutEarlierGrants(authUrl), raw };
  }

  async completeRemoteAuth(input: { email: string; redirectUrl: string }): Promise<GogRemoteAuthComplete> {
    const args = [
      "auth",
      "add",
      input.email,
      "--services",
      "gmail",
      "--readonly",
      "--gmail-no-send",
      "--remote",
      "--step",
      "2",
      "--auth-url",
      input.redirectUrl,
      "--json"
    ];
    const result = await this.run(args, 60000);
    ensureSuccess(result, args.join(" "));
    return {
      raw: parseJson(result.stdout, args.join(" "))
    };
  }

  async searchMessagePage(input: {
    accountEmail: string;
    query: string;
    max: number;
    pageToken?: string;
  }): Promise<GogSearchPage> {
    const args = [
      "--gmail-no-send",
      "--account",
      input.accountEmail,
      "gmail",
      "search",
      input.query,
      "--max",
      String(input.max)
    ];
    if (input.pageToken) args.push("--page", input.pageToken);
    args.push("--json");
    const result = await this.run(args);
    ensureSuccess(result, args.join(" "));
    const payload = parseJson(result.stdout, args.join(" "));
    const messages = arrayPayload(payload, ["messages", "threads", "items", "results"])
      .map(searchMessageFromUnknown)
      .filter((message): message is GogSearchMessage => message !== undefined);
    const record = asRecord(payload);
    const nextPageToken = textField(record, [
      "nextPageToken",
      "next_page_token",
      "nextPage",
      "next_page"
    ]);
    return {
      messages,
      ...(nextPageToken ? { nextPageToken } : {})
    };
  }

  async searchMessages(input: {
    accountEmail: string;
    query: string;
    max: number;
  }): Promise<GogSearchMessage[]> {
    return (await this.searchMessagePage(input)).messages;
  }

  async getMessage(input: {
    accountEmail: string;
    messageId: string;
  }): Promise<GogEmailMessage> {
    const args = [
      "--gmail-no-send",
      "--account",
      input.accountEmail,
      "gmail",
      "get",
      input.messageId,
      "--sanitize-content",
      "--json"
    ];
    const result = await this.run(args);
    ensureSuccess(result, args.join(" "));
    const payload = parseJson(result.stdout, args.join(" "));
    return emailMessageFromUnknown(payload, input.messageId);
  }

  async getThread(input: {
    accountEmail: string;
    threadId: string;
  }): Promise<GogEmailThread> {
    const args = [
      "--gmail-no-send",
      "--account",
      input.accountEmail,
      "gmail",
      "thread",
      "get",
      input.threadId,
      "--sanitize-content",
      "--json"
    ];
    const result = await this.run(args);
    ensureSuccess(result, args.join(" "));
    const payload = parseJson(result.stdout, args.join(" "));
    return threadFromUnknown(payload, input.threadId);
  }
}
