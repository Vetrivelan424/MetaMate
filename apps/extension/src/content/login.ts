export function verifiedLogiFlowPage(): boolean {
  if (!/^\/(?:shipments(?:\/[^/]+)?|reports)\/?$/.test(location.pathname)) return false;
  if (!document.title.endsWith("· LogiFlow Sandbox")) return false;
  const brand = document.querySelector<HTMLAnchorElement>('header a.brand[href="/shipments"]');
  const navigation = document.querySelector<HTMLElement>('nav[aria-label="Primary"]');
  if (brand?.textContent?.replace(/\s+/g, "") !== "LogiFlow" || !navigation) return false;
  if (!navigation.querySelector('a[href="/shipments"]') || !navigation.querySelector('a[href="/reports"]') ||
    !navigation.querySelector('form[action="/logout"] button[type="submit"]')) return false;
  return !document.querySelector('form[action="/login"] input[type="password"]');
}
