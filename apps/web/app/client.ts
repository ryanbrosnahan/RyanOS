"use client";

import { apiFetch, apiPath } from "./api-client";

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

/** Calls the API and returns its JSON, or throws with the message the server gave. */
export async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const response = await apiFetch(apiPath(path), {
    method,
    cache: "no-store",
    ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
  });
  const payload = await response.json().catch(() => ({})) as T & {
    error?: string;
    result?: { messageForUser?: string; confirmationPrompt?: string; clarificationPrompt?: string };
  };
  if (!response.ok) {
    const { error, result } = payload;
    throw new ApiError(
      error ?? result?.messageForUser ?? result?.confirmationPrompt ?? result?.clarificationPrompt ?? "Something went wrong. Please try again.",
      response.status
    );
  }
  return payload;
}

export const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

export const localTimezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Chicago";

export function localDateKey(date = new Date()): string {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
}

export function formatDay(key: string, options: Intl.DateTimeFormatOptions = { weekday: "short", month: "short", day: "numeric" }): string {
  return new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" }).format(new Date(`${key.slice(0, 10)}T12:00:00.000Z`));
}

export function formatMoment(iso: string): string {
  return new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

/** Tells every open list that something changed. */
export function refreshLists(): void {
  for (const name of ["ryanos-items-refresh", "ryanos-focus-refresh", "ryanos-counts-refresh"]) window.dispatchEvent(new Event(name));
}

export type Toast = { message: string; undo?: () => Promise<unknown> | void };
export function toast(message: string, undo?: Toast["undo"]): void {
  window.dispatchEvent(new CustomEvent<Toast>("ryanos-toast", { detail: undo ? { message, undo } : { message } }));
}

/** Opens the log of a routine. With a day, it starts on the details for that day. */
export type LogRequest = { itemId: string; title: string; day?: string };
export function openLog(request: LogRequest): void {
  window.dispatchEvent(new CustomEvent<LogRequest>("ryanos-log", { detail: request }));
}
export function openCapture(): void {
  window.dispatchEvent(new Event("ryanos-capture"));
}

/** Opens the add, edit or repeat dialog from anywhere. */
export type EditorRequest = { itemId?: string; title?: string; section?: "repeat" };
export function openEditor(request: EditorRequest = {}): void {
  window.dispatchEvent(new CustomEvent<EditorRequest>("ryanos-edit-task", { detail: request }));
}
