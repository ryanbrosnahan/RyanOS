export type ModuleUrls = { homeReel?: string; homeNoise?: string; piHole?: string; weddingPhotos?: string };

// Links are public to dashboard users. Accept only web URLs, never credentials
// or executable schemes, even when an operator supplies a malformed setting.
export function moduleUrl(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password
      ? url.href
      : undefined;
  } catch {
    return undefined;
  }
}

