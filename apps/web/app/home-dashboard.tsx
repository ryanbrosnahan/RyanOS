"use client";

import Link from "next/link";
import { ExternalLink, Film, Images, MessageSquare, Shield, Volume2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { ChatPanel } from "./chat-panel";
import { CalendarAgendaPanel } from "./calendar-agenda-panel";
import { DailyFocusPanel } from "./daily-focus-panel";
import { EmailProposalsPanel } from "./email-proposals-panel";
import { ItemsPanel } from "./items-panel";
import { OpportunityProposalsPanel } from "./opportunity-proposals-panel";

export function HomeDashboard({ weddingGalleryUrl = "" }: { weddingGalleryUrl?: string }) {
  const [chatOpen, setChatOpen] = useState(false);
  const [galleryUrl, setGalleryUrl] = useState(weddingGalleryUrl);
  const [homeReelUrl, setHomeReelUrl] = useState("https://ryan-lenovo-desktop.taile89fa5.ts.net:8443/");

  const [homeNoiseUrl, setHomeNoiseUrl] = useState("https://ryan-lenovo-desktop.taile89fa5.ts.net:8444/");

  useEffect(() => {
    if (!weddingGalleryUrl && window.location.hostname.endsWith(".ts.net")) {
      const url = new URL(window.location.origin);
      url.protocol = "https:";
      url.port = "8445";
      setGalleryUrl(url.origin + "/");
    }
    if (["192.168.1.219", "ryan-lenovo-desktop", "ryan-lenovo-desktop.local"].includes(window.location.hostname.toLowerCase())) {
      setHomeReelUrl("http://192.168.1.219:3210/");
      setHomeNoiseUrl("http://192.168.1.219:3220/");
    }
  }, [weddingGalleryUrl]);

  useEffect(() => {
    if (!chatOpen) return;
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setChatOpen(false);
    }
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [chatOpen]);

  return (
    <>
      <section className="border-b border-stone-300 bg-stone-100">
        <div className="mx-auto flex max-w-[1800px] flex-col gap-3 px-4 py-3 sm:px-6">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div className="flex items-center gap-3">
              <p className="text-lg font-semibold text-stone-950">RyanOS</p>
              <h1 className="border-l border-stone-300 pl-3 text-lg font-medium text-stone-600">
                Today
              </h1>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link
                href="/calendar"
                className="inline-flex h-9 items-center justify-center rounded-md border border-sky-200 bg-sky-50 px-3 text-sm font-medium text-sky-900 hover:bg-sky-100"
              >
                Calendar
              </Link>
              <Link
                href="/vocabulary"
                className="inline-flex h-9 items-center justify-center rounded-md border border-indigo-200 bg-indigo-50 px-3 text-sm font-medium text-indigo-900 hover:bg-indigo-100"
              >
                Vocabulary
              </Link>
              <Link
                href="/shopping"
                className="inline-flex h-9 items-center justify-center rounded-md border border-emerald-200 bg-emerald-50 px-3 text-sm font-medium text-emerald-900 hover:bg-emerald-100"
              >
                Shopping
              </Link>
              <a
                href={homeReelUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Home Reel (opens in a new tab)"
                title="Browse camera recordings"
                className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 text-sm font-medium text-emerald-900 hover:bg-emerald-100"
              >
                <Film className="h-4 w-4" aria-hidden="true" />
                Home Reel
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
              <a
                href={homeNoiseUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Home Noise (opens in a new tab)"
                title="Sleep sounds, custom mixes, and home speakers"
                className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 text-sm font-medium text-emerald-900 hover:bg-emerald-100"
              >
                <Volume2 className="h-4 w-4" aria-hidden="true" />
                Home Noise
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
              {galleryUrl && <a
                href={galleryUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Wedding Photos (opens in a new tab)"
                title="Browse wedding photos by person and collection"
                className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 text-sm font-medium text-emerald-900 hover:bg-emerald-100"
              >
                <Images className="h-4 w-4" aria-hidden="true" />
                Wedding Photos
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>}
              <a
                href="http://192.168.1.238/admin/"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Pi-hole (opens in a new tab)"
                title="Pi-hole admin on the home network"
                className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 text-sm font-medium text-emerald-900 hover:bg-emerald-100"
              >
                <Shield className="h-4 w-4" aria-hidden="true" />
                Pi-hole
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
              <Link
                href="/admin"
                className="inline-flex h-9 items-center justify-center rounded-md border border-stone-300 bg-white px-3 text-sm font-medium text-stone-700 hover:bg-stone-50"
              >
                Admin
              </Link>
              <button
                type="button"
                onClick={() => setChatOpen(true)}
                className="inline-flex h-9 items-center gap-2 rounded-md border border-sky-200 bg-sky-50 px-3 text-sm font-medium text-sky-900 hover:bg-sky-100"
                aria-haspopup="dialog"
              >
                <MessageSquare className="h-4 w-4" aria-hidden="true" />
                Chat
              </button>
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-[1800px] px-4 py-4 sm:px-6">
        <ItemsPanel
          overview={<><DailyFocusPanel /><CalendarAgendaPanel /></>}
          footer={<div className="grid min-w-0 gap-3 xl:grid-cols-2"><OpportunityProposalsPanel /><EmailProposalsPanel /></div>}
        />
      </section>

      {chatOpen ? (
        <div
          className="fixed inset-0 z-50 flex bg-stone-950/35 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label="Assistant chat"
        >
          <div className="relative flex h-full w-full min-h-0 flex-col bg-white shadow-xl sm:mx-auto sm:max-w-4xl sm:rounded-md sm:border sm:border-stone-300">
            <button
              type="button"
              onClick={() => setChatOpen(false)}
              className="absolute right-3 top-3 z-10 inline-flex h-8 w-8 items-center justify-center rounded-md bg-white text-stone-600 ring-1 ring-stone-200 hover:bg-stone-50 hover:text-stone-950"
              aria-label="Close chat"
              title="Close chat"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
            <ChatPanel variant="overlay" />
          </div>
        </div>
      ) : null}
    </>
  );
}
