import { AuthGate } from "./auth-gate";
import { HomeDashboard } from "./home-dashboard";

export const dynamic = "force-dynamic";

export default function Home() {
  let weddingGalleryUrl = "";
  try {
    const url = new URL(process.env.RYANOS_WEDDING_GALLERY_URL ?? "");
    if (url.protocol === "https:" && !url.username && !url.password) weddingGalleryUrl = url.href;
  } catch {}
  return (
    <AuthGate>
      <main className="min-h-screen">
        <HomeDashboard weddingGalleryUrl={weddingGalleryUrl} />
      </main>
    </AuthGate>
  );
}
