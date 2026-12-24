// The invitation the user opened, after the web's features/invites/storage.ts. It waits here through
// sign-in and onboarding, for at most an hour, in memory only: never in a route, a log or a file.
export type PendingInvite = {
  slug: string;
  token: string;
  deadline: number;
  /** Tells a later opening of the same link from an earlier one. */
  nonce: number;
  /** Who redeemed it; another account cannot continue it. */
  account?: string;
};

const HOUR = 3_600_000;
let pending: PendingInvite | undefined;
let opened = 0;

function read(): PendingInvite | undefined {
  if (pending && pending.deadline <= Date.now()) pending = undefined;
  return pending;
}

export function stashInvite(slug: string, token: string): void {
  const saved = read();
  if (saved?.slug === slug && saved.token === token) return;
  pending = { slug, token, deadline: Date.now() + HOUR, nonce: ++opened };
}

export function currentInvite(slug: string, account: string | undefined): PendingInvite | undefined {
  const entry = read();
  if (entry?.account && entry.account !== account) {
    if (account) pending = undefined;
    return undefined;
  }
  return entry?.slug === slug ? entry : undefined;
}

/** Another activity or another account starts the activity screen again, with its own invitation. */
export function screenKey(slug: string, account: string | undefined): string {
  return `${slug} ${account ?? ""}`;
}

/** The activity of an invitation nobody has redeemed yet, to open once the user is signed in. */
export function waitingInvite(): string | undefined {
  const entry = read();
  return entry && !entry.account ? entry.slug : undefined;
}

export function rememberRedeemed(entry: PendingInvite, account: string): void {
  const saved = read();
  if (saved?.nonce === entry.nonce && !saved.account) pending = { ...saved, account };
}

/** On leaving the signed-in app. `keepUnused` leaves one that no account has redeemed. */
export function forgetInvite(keepUnused: boolean): void {
  if (!keepUnused || pending?.account) pending = undefined;
}

/** Ends one invitation. A newer one, opened since for another activity, stays. */
export function clearInvite(entry: PendingInvite): void {
  if (read()?.nonce === entry.nonce) pending = undefined;
}
