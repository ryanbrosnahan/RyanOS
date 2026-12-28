import type { Metadata, Viewport } from "next";
import { AppShell } from "./app-shell";
import { AuthGate } from "./auth-gate";
import "./globals.css";
import { moduleUrl } from "./module-links";

export const metadata: Metadata = {
  title: "RyanOS",
  description: "AI-first personal operating system"
};
export const viewport: Viewport = { themeColor: "#10372b" };

// The links in the menu come from the running server's settings, not the build's.
export const dynamic = "force-dynamic";

// Runs before the first paint so a dark page never flashes white.
const themeScript = `(()=>{const d=document.documentElement,m=matchMedia("(prefers-color-scheme: dark)");
const set=()=>{let t="system";try{t=localStorage.getItem("ryanos-theme")||t}catch{}
d.dataset.theme=t==="dark"||(t==="system"&&m.matches)?"dark":"light"};
set();m.addEventListener("change",set);addEventListener("ryanos-theme",set)})()`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: themeScript }} /></head>
      <body>
        <AuthGate>
          <AppShell
            moduleUrls={{
              homeReel: moduleUrl(process.env.RYANOS_HOME_REEL_URL),
              homeNoise: moduleUrl(process.env.RYANOS_HOME_NOISE_URL),
              piHole: moduleUrl(process.env.RYANOS_PIHOLE_URL),
              weddingPhotos: moduleUrl(process.env.RYANOS_WEDDING_GALLERY_URL)
            }}
          >
            {children}
          </AppShell>
        </AuthGate>
      </body>
    </html>
  );
}
