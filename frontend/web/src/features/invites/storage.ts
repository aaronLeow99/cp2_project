const key = "gatherx.pending-invite";
const hour = 3_600_000;
export type PendingInvite = { slug: string; token: string; deadline: number; nonce: string };
let accepted: { entry: PendingInvite; account: string } | undefined;
let expiryTimer: number | undefined;

function readPending(): PendingInvite | undefined {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return undefined;
    const entry = JSON.parse(raw) as PendingInvite;
    if (typeof entry.deadline === "number" && entry.deadline > Date.now()) return entry;
    sessionStorage.removeItem(key);
  } catch {
    // Storage may be unavailable in this browser.
  }
  return undefined;
}

function removePending() {
  try {
    sessionStorage.removeItem(key);
  } catch {
    // Memory is still cleared even when the browser blocks storage.
  }
}

function scheduleExpiry(entry: PendingInvite) {
  window.clearTimeout(expiryTimer);
  expiryTimer = window.setTimeout(clearInvites, Math.max(0, entry.deadline - Date.now()));
}

export function resumeInviteExpiry() {
  const entry = readPending();
  if (entry) scheduleExpiry(entry);
}

export function stashInvite(slug: string, token: string) {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(token)) return;
  const entry = { slug, token, deadline: Date.now() + hour, nonce: crypto.randomUUID() };
  try {
    sessionStorage.setItem(key, JSON.stringify(entry));
  } catch {
    return;
  }
  accepted = undefined;
  scheduleExpiry(entry);
}

export function currentInvite(
  slug: string,
  account: string | undefined,
): PendingInvite | undefined {
  if (accepted && accepted.entry.deadline <= Date.now()) accepted = undefined;
  if (accepted?.account === account && accepted?.entry.slug === slug) return accepted.entry;
  const entry = readPending();
  return entry?.slug === slug ? entry : undefined;
}

export function rememberRedeemed(entry: PendingInvite, account: string) {
  if (entry.deadline <= Date.now() || readPending()?.nonce !== entry.nonce) return;
  accepted = { entry, account };
  removePending();
  scheduleExpiry(entry);
}

export function clearInvites() {
  window.clearTimeout(expiryTimer);
  accepted = undefined;
  removePending();
}
