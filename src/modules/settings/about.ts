import type { TKey } from "../../core/api.ts";

export interface AboutLink {
  readonly label: TKey;
  readonly url: string;
}

export const ABOUT_LINKS: readonly AboutLink[] = [
  { label: "about.website", url: "https://zsync.eu/zfontstudio/" },
  { label: "about.source", url: "https://github.com/TheHolyOneZ/ZFontStudio" },
  { label: "about.developer", url: "https://github.com/TheHolyOneZ" },
  { label: "about.projects", url: "https://zsync.eu/" },
];

export function shownUrl(url: string): string {
  return url.replace(/^https:\/\//, "").replace(/\/$/, "");
}
