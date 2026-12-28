"use client";

import {
  BookOpen, CalendarDays, ChartNoAxesColumn, ExternalLink, House, Inbox, Link2, ListTodo, Menu, MessageSquare, Search, Settings, ShoppingBasket, Users, X
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useSession } from "./auth-gate";
import { CaptureDialog } from "./capture-dialog";
import { ChatPanel } from "./chat-panel";
import { api, localTimezone, openEditor, type EditorRequest, type LogRequest, type Toast } from "./client";
import { CommandBox } from "./command-box";
import { LogDialog } from "./log-dialog";
import { moduleUrl, type ModuleUrls } from "./module-links";
import { TaskEditor } from "./task-editor";

type Counts = {
  inbox: number; practice: number; shopping: number;
  areas: Record<string, number>; projects: Record<string, number>; unassigned: number;
};
type Scope = { id: string; name: string; areaId?: string };

const sections = [
  { href: "/", label: "Today", icon: ListTodo },
  { href: "/inbox", label: "Inbox", icon: Inbox, count: "inbox" },
  { href: "/calendar", label: "Calendar", icon: CalendarDays },
  { href: "/shopping", label: "Shopping", icon: ShoppingBasket, count: "shopping" },
  { href: "/vocabulary", label: "Vocabulary", icon: BookOpen, count: "practice" },
  { href: "/people", label: "People", icon: Users },
  { href: "/house", label: "House file", icon: House },
  { href: "/shared", label: "Shared", icon: Link2 },
  { href: "/review", label: "Weekly review", icon: ChartNoAxesColumn }
] as const;

/** Companion apps live on this host unless the operator set an address for them. */
function companions(urls: ModuleUrls) {
  const remote = window.location.hostname.toLowerCase().endsWith(".ts.net");
  const here = (port: number) => {
    const url = new URL(window.location.origin);
    url.protocol = remote ? "https:" : "http:";
    url.port = String(port);
    return url.href;
  };
  return [
    { label: "Home Reel", href: moduleUrl(urls.homeReel) ?? here(remote ? 8443 : 3210) },
    { label: "Home Noise", href: moduleUrl(urls.homeNoise) ?? here(remote ? 8444 : 3220) },
    { label: "Wedding Photos", href: moduleUrl(urls.weddingPhotos) ?? (remote ? here(8445) : undefined) },
    { label: "Pi-hole", href: moduleUrl(urls.piHole) }
  ].filter((link): link is { label: string; href: string } => link.href !== undefined);
}

export function AppShell({ moduleUrls, children }: { moduleUrls: ModuleUrls; children: ReactNode }) {
  const pathname = usePathname();
  const params = useSearchParams();
  const router = useRouter();
  const session = useSession();
  const [counts, setCounts] = useState<Counts>();
  const [areas, setAreas] = useState<Scope[]>([]);
  const [projects, setProjects] = useState<Scope[]>([]);
  const [links, setLinks] = useState<Array<{ label: string; href: string }>>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const [chat, setChat] = useState<{ draft?: string }>();
  const [editor, setEditor] = useState<EditorRequest>();
  const [log, setLog] = useState<LogRequest>();
  const [capturing, setCapturing] = useState(false);
  const [notice, setNotice] = useState<Toast>();

  const loadCounts = useCallback(() => {
    if (document.visibilityState !== "visible") return;
    void api<Counts>(`/v1/counts?timezone=${encodeURIComponent(localTimezone())}`).then(setCounts).catch(() => undefined);
  }, []);

  useEffect(() => { setLinks(companions(moduleUrls)); }, [moduleUrls]);
  useEffect(() => {
    void api<{ areas: Scope[]; projects: Scope[] }>("/v1/taxonomy")
      .then((taxonomy) => { setAreas(taxonomy.areas); setProjects(taxonomy.projects); }).catch(() => undefined);
    loadCounts();
    const timer = window.setInterval(loadCounts, 60_000);
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearching(true);
      }
    };
    const onToast = (event: Event) => setNotice((event as CustomEvent<Toast>).detail);
    const onEdit = (event: Event) => setEditor((event as CustomEvent<EditorRequest>).detail);
    const onLog = (event: Event) => setLog((event as CustomEvent<LogRequest>).detail);
    const onCapture = () => setCapturing(true);
    window.addEventListener("ryanos-log", onLog);
    window.addEventListener("ryanos-capture", onCapture);
    window.addEventListener("ryanos-counts-refresh", loadCounts);
    window.addEventListener("keydown", onKey);
    window.addEventListener("ryanos-toast", onToast);
    window.addEventListener("ryanos-edit-task", onEdit);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("ryanos-log", onLog);
      window.removeEventListener("ryanos-capture", onCapture);
      window.removeEventListener("ryanos-counts-refresh", loadCounts);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("ryanos-toast", onToast);
      window.removeEventListener("ryanos-edit-task", onEdit);
    };
  }, [loadCounts]);
  useEffect(() => { setMenuOpen(false); }, [pathname, params]);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(undefined), notice.undo ? 9_000 : 5_000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    if (!chat && !menuOpen) return;
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setChat(undefined); setMenuOpen(false); }
    };
    window.addEventListener("keydown", onEscape);
    return () => window.removeEventListener("keydown", onEscape);
  }, [chat, menuOpen]);

  const activeArea = pathname === "/" ? params.get("area") : null;
  const activeProject = pathname === "/" ? params.get("project") : null;
  const scopeLink = (href: string, label: string, count: number | undefined, active: boolean, nested = false) => (
    <Link
      key={href} href={href} aria-current={active ? "page" : undefined}
      className={`flex items-center rounded-lg pr-3 ${nested ? "min-h-8 pl-7 text-sm" : "min-h-9 pl-3 text-[15px]"} ${active ? "bg-white/15 font-semibold text-white" : "text-side-ink hover:bg-white/10"}`}
    >
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {count ? <span className="text-sm text-side-quiet tabular-nums">{count}</span> : null}
    </Link>
  );

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[15rem_minmax(0,1fr)]">
      <a href="#content" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded-lg focus:bg-white focus:px-3 focus:py-2">Skip to content</a>

      <div className="sticky top-0 z-30 flex items-center gap-1 bg-side px-2 py-1.5 text-white lg:hidden">
        <button type="button" onClick={() => setMenuOpen(true)} aria-label="Open menu" aria-expanded={menuOpen} className="flex h-11 w-11 items-center justify-center rounded-lg hover:bg-white/10"><Menu className="h-5 w-5" aria-hidden="true" /></button>
        <span className="flex-1 text-lg font-bold tracking-tight">RyanOS</span>
        <button type="button" onClick={() => setSearching(true)} aria-label="Search, add or ask" className="flex h-11 w-11 items-center justify-center rounded-lg hover:bg-white/10"><Search className="h-5 w-5" aria-hidden="true" /></button>
        <button type="button" onClick={() => setChat({})} aria-label="Open chat" className="flex h-11 w-11 items-center justify-center rounded-lg hover:bg-white/10"><MessageSquare className="h-5 w-5" aria-hidden="true" /></button>
      </div>

      {menuOpen ? <button type="button" aria-label="Close menu" onClick={() => setMenuOpen(false)} className="fixed inset-0 z-30 bg-black/40 lg:hidden" /> : null}
      <nav
        aria-label="Main"
        className={`${menuOpen ? "fixed inset-y-0 left-0 z-40 flex w-72" : "hidden"} flex-col gap-0.5 overflow-y-auto bg-side px-3 py-5 text-white lg:sticky lg:top-0 lg:z-10 lg:flex lg:h-dvh lg:w-auto`}
      >
        <div className="flex items-center justify-between px-3 pb-3">
          <span className="text-[21px] font-bold tracking-tight">RyanOS</span>
          <button type="button" onClick={() => setMenuOpen(false)} aria-label="Close menu" className="flex h-9 w-9 items-center justify-center rounded-lg hover:bg-white/10 lg:hidden"><X className="h-5 w-5" aria-hidden="true" /></button>
        </div>
        {sections.map((section) => {
          const active = section.href === "/" ? pathname === "/" && !activeArea && !activeProject : pathname.startsWith(section.href);
          const count = "count" in section ? counts?.[section.count] : undefined;
          return (
            <Link
              key={section.href} href={section.href} aria-current={active ? "page" : undefined}
              className={`flex min-h-10 items-center gap-3 rounded-lg px-3 text-[15px] ${active ? "bg-lime font-semibold text-lime-ink" : "font-medium text-side-ink hover:bg-white/10"}`}
            >
              <section.icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
              <span className="flex-1">{section.label}</span>
              {count ? <span className="text-sm tabular-nums" aria-label={`${count} waiting`}>{count}</span> : null}
            </Link>
          );
        })}

        <h2 className="px-3 pb-1 pt-4 text-sm text-side-quiet">Areas</h2>
        {areas.map((area) => (
          <div key={area.id}>
            {scopeLink(`/?area=${area.id}`, area.name, counts?.areas[area.id], activeArea === area.id && !activeProject)}
            {projects.filter((project) => project.areaId === area.id && (counts?.projects[project.id] || activeProject === project.id))
              .map((project) => scopeLink(`/?project=${project.id}`, project.name, counts?.projects[project.id], activeProject === project.id, true))}
          </div>
        ))}
        {projects.filter((project) => !project.areaId && (counts?.projects[project.id] || activeProject === project.id))
          .map((project) => scopeLink(`/?project=${project.id}`, project.name, counts?.projects[project.id], activeProject === project.id))}
        {counts?.unassigned || activeArea === "unassigned" ? scopeLink("/?area=unassigned", "No area", counts?.unassigned, activeArea === "unassigned") : null}

        {links.length > 0 ? <h2 className="px-3 pb-1 pt-4 text-sm text-side-quiet">Around the house</h2> : null}
        {links.map((link) => (
          <a key={link.label} href={link.href} target="_blank" rel="noopener noreferrer" className="flex min-h-9 items-center justify-between rounded-lg px-3 text-[15px] text-side-ink hover:bg-white/10">
            {link.label}<span className="sr-only"> (opens in a new tab)</span><ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        ))}

        <div className="mt-auto pt-4">
          <Link
            href="/data" aria-current={pathname === "/data" ? "page" : undefined}
            className={`flex min-h-10 items-center gap-3 rounded-lg px-3 text-[15px] ${pathname === "/data" || pathname.startsWith("/admin") ? "bg-lime font-semibold text-lime-ink" : "font-medium text-side-ink hover:bg-white/10"}`}
          >
            <Settings className="h-[18px] w-[18px]" aria-hidden="true" />Settings and data
          </Link>
          <p className="truncate px-3 pt-2 text-sm text-side-quiet">{session.email}</p>
          {session.signOut ? <button type="button" onClick={session.signOut} className="min-h-9 rounded-lg px-3 text-sm text-side-ink underline-offset-2 hover:underline">Sign out</button> : null}
        </div>
      </nav>

      <div className="min-w-0">
        <div className="hidden items-center justify-end gap-3 px-8 pt-5 lg:flex">
          <button type="button" onClick={() => setSearching(true)} className="flex h-11 w-full max-w-xl items-center gap-3 rounded-xl border border-stone-300 bg-white px-4 text-left text-[15px] text-stone-600 hover:border-stone-400">
            <Search className="h-4 w-4" aria-hidden="true" />
            <span className="flex-1">Search, add or ask anything</span>
            <kbd className="font-sans text-sm text-stone-500">⌘K</kbd>
          </button>
          <button type="button" onClick={() => setChat({})} className="secondary-button h-11 rounded-xl"><MessageSquare className="h-4 w-4" aria-hidden="true" />Chat</button>
        </div>
        <main id="content" className="mx-auto max-w-[1240px] px-4 pb-16 pt-5 sm:px-8">{children}</main>
      </div>

      {searching ? (
        <CommandBox
          onClose={() => setSearching(false)}
          onAsk={(draft) => { setSearching(false); setChat({ draft }); }}
          onNavigate={(href) => { setSearching(false); router.push(href); }}
          onOpenTask={(itemId) => { setSearching(false); openEditor({ itemId }); }}
        />
      ) : null}
      {editor ? <TaskEditor request={editor} areas={areas} projects={projects} onClose={() => setEditor(undefined)} /> : null}
      {log ? <LogDialog key={`${log.itemId}:${log.day}`} request={log} onClose={() => setLog(undefined)} /> : null}
      {capturing ? <CaptureDialog onClose={() => setCapturing(false)} /> : null}
      {chat ? (
        <div className="fixed inset-0 z-40 flex bg-black/40 sm:p-6" role="dialog" aria-modal="true" aria-label="Chat">
          <div className="relative flex h-full min-h-0 w-full flex-col overflow-hidden bg-white shadow-xl sm:mx-auto sm:max-w-3xl sm:rounded-xl">
            <button type="button" onClick={() => setChat(undefined)} className="icon-button absolute right-3 top-3 z-10" aria-label="Close chat"><X className="h-4 w-4" aria-hidden="true" /></button>
            <ChatPanel variant="overlay" {...(chat.draft ? { draft: chat.draft } : {})} />
          </div>
        </div>
      ) : null}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-5 z-50 flex justify-center px-4">
        {notice ? (
          <div className="pointer-events-auto flex items-center gap-4 rounded-xl bg-side px-4 py-3 text-[15px] text-white shadow-xl ring-1 ring-white/20">
            <span>{notice.message}</span>
            {notice.undo ? <button type="button" className="font-semibold text-lime" onClick={() => { const { undo } = notice; setNotice(undefined); void undo!(); }}>Undo</button> : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
