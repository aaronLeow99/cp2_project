/**
 * Where to go after signing in. Only a path on this site is accepted, so a crafted
 * `/login?next=https://evil.example` cannot send the user to another site.
 */
export function safeNext(value: string | null | undefined, fallback = "/"): string {
  if (!value || !value.startsWith("/")) return fallback;
  // Browsers read "//host" and "/\host" as another site; control characters are never valid.
  const otherSite = value.startsWith("//") || value.startsWith("/\\");
  const control = [...value].some((char) => char.charCodeAt(0) < 0x20);
  const loginLoop = value === "/login" || /^\/login[?/#]/.test(value);
  return otherSite || control || loginLoop ? fallback : value;
}

/** The sign-in URL that returns to `next` afterwards. */
export function loginPath(next: string): string {
  return `/login?next=${encodeURIComponent(next)}`;
}
