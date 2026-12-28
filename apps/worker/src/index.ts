import { internalSharedCapturePath, signInternalSharedCaptureRequest } from "./internal-shared-auth.js";
import { run, type TaskList } from "graphile-worker";
import { nowIso } from "@ryanos/shared";
import { readFile } from "node:fs/promises";
import {
  internalEmailScanPath,
  loadInternalEmailMasterKey,
  signInternalEmailScanRequest
} from "./internal-email-auth.js";
import {
  internalLotteryCheckPath,
  signInternalLotteryCheckRequest
} from "./internal-lottery-auth.js";
import {
  internalCalendarSyncPath,
  signInternalCalendarSyncRequest
} from "./internal-calendar-auth.js";

import { internalNudgePath, signInternalNudgeRequest } from "./internal-nudge-auth.js";

const apiUrl = process.env.RYANOS_API_URL?.trim() || "http://api:4000";
const codexAutomationIngestToken = process.env.RYANOS_CODEX_AUTOMATION_INGEST_TOKEN?.trim()
  || process.env.RYANOS_RFP_INGEST_TOKEN?.trim();
const emailScanEnabled = process.env.EMAIL_TRIAGE_ENABLED !== "false";
const emailScanIntervalMinutes = Math.min(
  Math.max(Number(process.env.EMAIL_SCAN_INTERVAL_MINUTES ?? "15") || 15, 5),
  1440
);
const lotteryCheckEnabled = process.env.LOTTERY_INTEGRATION_ENABLED !== "false";
const lotteryCheckIntervalMinutes = 15;
const lotteryRefreshIntervalMinutes = 60;
const calendarSyncEnabled = process.env.CALENDAR_INTEGRATION_ENABLED !== "false";
const calendarSyncIntervalMinutes = 15;
const calendarCatalogRefreshIntervalMinutes = 60;
const rfpReportIngestEnabled = (
  process.env.CODEX_AUTOMATION_REPORT_INGEST_ENABLED
    ?? process.env.RFP_REPORT_INGEST_ENABLED
) !== "false";
const rfpReportIngestIntervalMinutes = Math.min(
  Math.max(
    Number(
      process.env.CODEX_AUTOMATION_REPORT_INGEST_INTERVAL_MINUTES
        ?? process.env.RFP_REPORT_INGEST_INTERVAL_MINUTES
        ?? "60"
    ) || 60,
    5
  ),
  1440
);

type ReportSource = {
  path: string;
  userId: string;
};

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function configuredReportSources(): ReportSource[] {
  const raw = process.env.RYANOS_CODEX_AUTOMATION_REPORT_SOURCES?.trim()
    || process.env.RYANOS_RFP_REPORT_SOURCES?.trim();
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      return parsed.flatMap((entry): ReportSource[] => {
        if (typeof entry === "string" && entry.trim()) {
          return [{ path: entry.trim(), userId: "local-owner" }];
        }
        const record = asRecord(entry);
        if (typeof record.path === "string" && record.path.trim()) {
          return [{
            path: record.path.trim(),
            userId: typeof record.userId === "string" && record.userId.trim() ? record.userId.trim() : "local-owner"
          }];
        }
        return [];
      });
    }
  } catch {
    // Fall through to comma-separated parsing.
  }
  return raw
    .split(",")
    .map((path) => path.trim())
    .filter(Boolean)
    .map((path) => ({ path, userId: "local-owner" }));
}

async function readReportSource(source: ReportSource): Promise<Record<string, unknown>> {
  const raw = await readFile(source.path, "utf8");
  const report = JSON.parse(raw) as unknown;
  return {
    userId: source.userId,
    report
  };
}

const tasks: TaskList = {
  "ryanos.shared.capture": async payload => {
    const body = JSON.stringify(payload);
    const signed = signInternalSharedCaptureRequest(await loadInternalEmailMasterKey(), body);
    const response = await fetch(`${apiUrl}${internalSharedCapturePath}`, {
      method: "POST", signal: AbortSignal.timeout(150_000),
      headers: { "content-type": "application/json", "x-ryanos-internal-timestamp": signed.timestamp, "x-ryanos-internal-signature": signed.signature },
      body
    });
    if (!response.ok) throw new Error(`Shared capture returned HTTP ${response.status}`);
  },
  "ryanos.health": async (_payload, helpers) => {
    helpers.logger.info(`RyanOS worker health task ran at ${nowIso()}`);
  },
  "ryanos.email.scan": async (payload, helpers) => {
    const input = asRecord(payload);
    const body = {
      syncAccounts: input.syncAccounts !== false,
      ...(typeof input.query === "string" ? { query: input.query } : {}),
      ...(typeof input.maxPerAccount === "number" ? { maxPerAccount: input.maxPerAccount } : {})
    };
    const result = await requestEmailScan(body);
    helpers.logger.info(`Email scan result: ${JSON.stringify(result)}`);
  },
  "ryanos.lottery.check": async (payload, helpers) => {
    const input = asRecord(payload);
    const result = await requestLotteryCheck({ refresh: input.refresh !== false });
    helpers.logger.info(`Lottery check result: ${JSON.stringify(result)}`);
  },
  "ryanos.calendar.sync": async (payload, helpers) => {
    const input = asRecord(payload);
    const result = await requestCalendarSync({ refreshCatalog: input.refreshCatalog === true });
    helpers.logger.info(`Calendar sync result: ${JSON.stringify(result)}`);
  },
  "ryanos.codex_automations.ingest": async (payload, helpers) => {
    const input = asRecord(payload);
    const sources = Array.isArray(input.sources)
      ? input.sources.flatMap((entry): ReportSource[] => {
          if (typeof entry === "string" && entry.trim()) return [{ path: entry.trim(), userId: "local-owner" }];
          const record = asRecord(entry);
          if (typeof record.path === "string" && record.path.trim()) {
            return [{
              path: record.path.trim(),
              userId: typeof record.userId === "string" && record.userId.trim() ? record.userId.trim() : "local-owner"
            }];
          }
          return [];
        })
      : configuredReportSources();
    if (sources.length === 0) {
      helpers.logger.info("No Codex automation report sources configured.");
      return;
    }
    const results = [];
    for (const source of sources) {
      const body = await readReportSource(source);
      const result = await requestOpportunityReportIngest(body);
      results.push({ path: source.path, result });
    }
    helpers.logger.info(`Codex automation report ingest results: ${JSON.stringify(results)}`);
  },
  "ryanos.rfp_reports.ingest": async (payload, helpers) => {
    await tasks["ryanos.codex_automations.ingest"]!(payload, helpers);
  },
  "ryanos.daily_plan.prompt": async (payload, helpers) => {
    helpers.logger.info(`Daily plan prompt task is retired; ignoring payload: ${JSON.stringify(payload)}`);
  },
  "ryanos.reminder.evaluate": async (payload, helpers) => {
    helpers.logger.info(`Reminder evaluation placeholder: ${JSON.stringify(payload)}`);
  }
};

async function requestEmailScan(body: Record<string, unknown>): Promise<unknown> {
  const serializedBody = JSON.stringify(body);
  const masterKey = await loadInternalEmailMasterKey();
  const signed = signInternalEmailScanRequest(masterKey, serializedBody);
  const response = await fetch(`${apiUrl}${internalEmailScanPath}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-ryanos-internal-timestamp": signed.timestamp,
      "x-ryanos-internal-signature": signed.signature
    },
    body: serializedBody
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(`Email scan returned HTTP ${response.status}: ${JSON.stringify(result)}`);
  }
  return result;
}

async function requestLotteryCheck(body: Record<string, unknown>): Promise<unknown> {
  const serializedBody = JSON.stringify(body);
  const masterKey = await loadInternalEmailMasterKey();
  const signed = signInternalLotteryCheckRequest(masterKey, serializedBody);
  const response = await fetch(`${apiUrl}${internalLotteryCheckPath}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-ryanos-internal-timestamp": signed.timestamp,
      "x-ryanos-internal-signature": signed.signature
    },
    body: serializedBody
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(`Lottery check returned HTTP ${response.status}: ${JSON.stringify(result)}`);
  }
  return result;
}

async function requestNudges(): Promise<unknown> {
  const body = "{}";
  const signed = signInternalNudgeRequest(await loadInternalEmailMasterKey(), body);
  const response = await fetch(`${apiUrl}${internalNudgePath}`, {
    method: "POST",
    signal: AbortSignal.timeout(60_000),
    headers: {
      "content-type": "application/json",
      "x-ryanos-internal-timestamp": signed.timestamp,
      "x-ryanos-internal-signature": signed.signature
    },
    body
  });
  if (!response.ok) throw new Error(`Nudges returned HTTP ${response.status}`);
  return response.json();
}

async function requestCalendarSync(body: Record<string, unknown>): Promise<unknown> {
  const serializedBody = JSON.stringify(body);
  const masterKey = await loadInternalEmailMasterKey();
  const signed = signInternalCalendarSyncRequest(masterKey, serializedBody);
  const response = await fetch(`${apiUrl}${internalCalendarSyncPath}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-ryanos-internal-timestamp": signed.timestamp,
      "x-ryanos-internal-signature": signed.signature
    },
    body: serializedBody
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(`Calendar sync returned HTTP ${response.status}: ${JSON.stringify(result)}`);
  }
  return result;
}

async function requestOpportunityReportIngest(body: Record<string, unknown>): Promise<unknown> {
  const headers: Record<string, string> = {
    "content-type": "application/json"
  };
  if (codexAutomationIngestToken) {
    headers.authorization = `Bearer ${codexAutomationIngestToken}`;
  }
  const response = await fetch(
    codexAutomationIngestToken
      ? `${apiUrl}/v1/automation/codex-automations/ingest`
      : `${apiUrl}/v1/opportunity-proposals/ingest`,
    {
      method: "POST",
      headers,
      body: JSON.stringify(body)
    }
  );
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(`Opportunity report ingest returned HTTP ${response.status}: ${JSON.stringify(result)}`);
  }
  return result;
}

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  console.error("DATABASE_URL is required to start the worker.");
  process.exit(1);
}

const runner = await run({
  connectionString,
  concurrency: 2,
  noHandleSignals: false,
  pollInterval: 1000,
  taskList: tasks
});

console.log("RyanOS worker started.");

if (emailScanEnabled) {
  const runScheduledScan = async () => {
    try {
      const result = await requestEmailScan({
        syncAccounts: true
      });
      console.log(`RyanOS scheduled email scan completed: ${JSON.stringify(result)}`);
    } catch (err) {
      console.error(`RyanOS scheduled email scan failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };
  setTimeout(() => {
    void runScheduledScan();
  }, 60000);
  setInterval(() => {
    void runScheduledScan();
  }, emailScanIntervalMinutes * 60 * 1000);
}

if (lotteryCheckEnabled) {
  let lastSuccessfulRefreshAt = 0;
  const runScheduledLotteryCheck = async () => {
    const refresh = Date.now() - lastSuccessfulRefreshAt >= lotteryRefreshIntervalMinutes * 60_000;
    try {
      const result = await requestLotteryCheck({ refresh }) as {
        snapshots?: Array<{ status?: string }>;
      };
      if (
        refresh &&
        result.snapshots?.length === 4 &&
        result.snapshots.every((snapshot) => snapshot.status === "ready")
      ) {
        lastSuccessfulRefreshAt = Date.now();
      }
      console.log(`RyanOS scheduled lottery check completed: ${JSON.stringify(result)}`);
    } catch (err) {
      console.error(`RyanOS scheduled lottery check failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };
  setTimeout(() => {
    void runScheduledLotteryCheck();
  }, 75_000);
  setInterval(() => {
    void runScheduledLotteryCheck();
  }, lotteryCheckIntervalMinutes * 60_000);
}

if (calendarSyncEnabled) {
  let lastCatalogRefreshAt = 0;
  const runScheduledCalendarSync = async () => {
    const refreshCatalog = Date.now() - lastCatalogRefreshAt >= calendarCatalogRefreshIntervalMinutes * 60_000;
    try {
      const result = await requestCalendarSync({ refreshCatalog });
      if (refreshCatalog) lastCatalogRefreshAt = Date.now();
      console.log(`RyanOS scheduled calendar sync completed: ${JSON.stringify(result)}`);
    } catch (err) {
      console.error(`RyanOS scheduled calendar sync failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };
  setTimeout(() => {
    void runScheduledCalendarSync();
  }, 90_000);
  setInterval(() => {
    void runScheduledCalendarSync();
  }, calendarSyncIntervalMinutes * 60_000);
}

// Nobody gets a nudge until they turn them on, so this costs one query when they are off.
setInterval(() => {
  requestNudges().catch((err: unknown) => {
    console.error(`RyanOS nudge run failed: ${err instanceof Error ? err.message : String(err)}`);
  });
}, 10 * 60_000);

const reportSources = configuredReportSources();
if (rfpReportIngestEnabled && reportSources.length > 0) {
  const runReportIngest = async () => {
    try {
      const results = [];
      for (const source of reportSources) {
        const body = await readReportSource(source);
        const result = await requestOpportunityReportIngest(body);
        results.push({ path: source.path, result });
      }
      console.log(`RyanOS Codex automation report ingest completed: ${JSON.stringify(results)}`);
    } catch (err) {
      console.error(`RyanOS Codex automation report ingest failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };
  setTimeout(() => {
    void runReportIngest();
  }, 90000);
  setInterval(() => {
    void runReportIngest();
  }, rfpReportIngestIntervalMinutes * 60 * 1000);
}

await runner.promise;
