export type Platform = "mac" | "windows" | "linux";

export interface NavigatorLike {
  platform?: string;
  userAgent?: string;
  userAgentData?: { platform?: string };
}

export function detectPlatform(nav: NavigatorLike | undefined): Platform {
  const hint = `${nav?.userAgentData?.platform ?? ""} ${nav?.platform ?? ""} ${nav?.userAgent ?? ""}`;
  if (/mac|iphone|ipad|ipod/i.test(hint)) return "mac";
  if (/win/i.test(hint)) return "windows";
  return "linux";
}
