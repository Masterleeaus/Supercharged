export function settingsTabFromSearch(search: string): string {
  return new URLSearchParams(search).get("tab") || "profile";
}

export function settingsTabUrl(href: string, tab: string): string {
  const url = new URL(href);
  url.searchParams.set("tab", tab);
  return url.href;
}
