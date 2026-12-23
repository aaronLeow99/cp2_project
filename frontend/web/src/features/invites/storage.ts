const key = "gatherx.pending-invite";
const hour = 3_600_000;
export type PendingInvite = {
  slug: string;
  token: string;
  deadline: number;
  nonce: string;
  account?: string;
};
let expiryTimer: number | undefined;

function readPending(): PendingInvite | undefined {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return undefined;
    const entry = JSON.parse(raw) as PendingInvite;
    if (typeof entry.deadline === "number" && entry.deadline > Date.now()) return entry;
  } catch {
    // A browser may deny access or contain an invalid entry.
  }
  clearInvites();
  return undefined;
}

function writePending(entry: PendingInvite) {
  try {
    sessionStorage.setItem(key, JSON.stringify(entry));
  } catch {
    // Invite continuation requires tab storage.
    return;
  }
  scheduleExpiry(entry);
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
  const saved = readPending();
  if (saved?.slug === slug && saved.token === token) return;
  writePending({ slug, token, deadline: Date.now() + hour, nonce: crypto.randomUUID() });
}

export function currentInvite(
  slug: string,
  account: string | undefined,
): PendingInvite | undefined {
  const entry = readPending();
  if (entry?.account && entry.account !== account) {
    if (account) clearInvites();
    return undefined;
  }
  return entry?.slug === slug ? entry : undefined;
}

export function rememberRedeemed(entry: PendingInvite, account: string) {
  const saved = readPending();
  if (saved?.nonce === entry.nonce && !saved.account) writePending({ ...saved, account });
}

/** Ends one invitation. A newer one, opened since for another activity, stays. */
export function clearInvite(entry: PendingInvite) {
  if (readPending()?.nonce === entry.nonce) clearInvites();
}

export function clearInvites() {
  window.clearTimeout(expiryTimer);
  try {
    sessionStorage.removeItem(key);
  } catch {
    // Nothing can be removed if storage is unavailable.
  }
}
