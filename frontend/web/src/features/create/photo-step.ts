import { PhotoFailure, removePhoto, savePhoto } from "../photo/api";
import { CreateFailure, DraftChanged, readActivity, type Activity } from "./api";
import { shownValues } from "./details";
import type { LocalDraft, ServerDraft } from "./draft";

/*
 * The photo's part of publishing (ADR 0031, 5). It goes to the draft before that is published, so
 * a photo that fails never leaves a published activity behind.
 */

/** The part that was cut from a photo. It is only on the open page, until it is sent. */
export type ChosenPhoto = { id: string; file: Blob; url: string };

export interface PhotoOptions {
  /** What `draft.photo` calls chosen, while the page has it. */
  photo?: ChosenPhoto | null;
  /** The account is still the one that pressed the button. */
  canSend?: () => boolean;
  /** Whether the photo is on its way at this moment. */
  onSending?: (sending: boolean) => void;
}

/** How often one press sends or publishes again after something else has raised the version. */
export const TRIES = 3;

/** After this the request for the photo is cancelled, so the window never stays busy for good. */
const SENDING = 60_000;
/** The same for the short requests around it. */
const ASKING = 15_000;
/**
 * A photo that got through just before its request ended can still be saved: the API lets it wait up
 * to 15 seconds for its turn (backend media/images.py). After this it is saved or never will be.
 */
export const SETTLES = 20_000;

const within = (limit: number) => () => AbortSignal.timeout(limit);
const pause = (time: number) =>
  time > 0 ? new Promise<void>((done) => setTimeout(done, time)) : undefined;

export type OnServer = LocalDraft & { server: ServerDraft };

/** What the page keeps of the draft on the server. */
export const serverDraft = (
  { id, version, public_slug, cover_url }: Activity,
  unsure?: ServerDraft["unsure"],
): ServerDraft => ({
  id,
  version,
  slug: public_slug,
  ...(cover_url ? { cover: cover_url } : {}),
  ...(unsure ? { unsure } : {}),
});

/**
 * The draft after its activity was read. Its values are another object only when the activity says
 * something else than the host has seen (details.ts). A photo without an answer has arrived when the
 * address is another one than before. That there is one says nothing: it can be the photo from before.
 */
function afterReading(draft: OnServer, now: Activity, photo?: ChosenPhoto | null): OnServer {
  const { photo: wanted, server, ...others } = draft;
  const rest = { ...others, values: shownValues(draft.values, now) };
  const { unsure, cover } = server;
  const mine = unsure && (!photo || photo.id === unsure.photo);
  if (wanted === "chosen" && mine && now.cover_url && now.cover_url !== cover)
    return { ...rest, server: serverDraft(now) };
  return { ...rest, ...(wanted ? { photo: wanted } : {}), server: serverDraft(now, unsure) };
}

/**
 * For a page that opens a draft which is on the server: what it says, its photo and its version now.
 * Null when it is no draft any more. The page that was sending a photo is gone, and its request with it.
 */
export async function readAgain(draft: OnServer): Promise<OnServer | null> {
  const now = await readActivity(draft.server.id, within(ASKING)());
  if (now.status !== "draft") return null;
  const { unsure } = draft.server;
  const until = Math.min(unsure?.until ?? 0, Date.now() + SETTLES);
  return afterReading(
    { ...draft, server: { ...draft.server, unsure: unsure && { ...unsure, until } } },
    now,
  );
}

/**
 * Gives the draft on the server the photo that the host chose, or none. Answers with the draft to
 * publish: its version is the newest, because every photo that is saved or removed raises it. Or
 * with the activity, when that turns out to be published already. A draft that says something else
 * than its values is kept as it is now, and stops here (DraftChanged). `again`: it was on the server
 * before this press, so it is read first.
 */
export async function bringPhoto(
  draft: OnServer,
  save: (draft: LocalDraft) => void,
  { photo, canSend = () => true, onSending }: PhotoOptions,
  again: boolean,
): Promise<{ draft: OnServer; published?: Activity }> {
  const { id, cover, unsure } = draft.server;
  let current = draft;
  const keep = (next: OnServer) => {
    current = next;
    save(next);
  };
  const read = async (): Promise<Activity | undefined> => {
    const now = await readActivity(id, within(ASKING)());
    if (now.status === "published") return now;
    const before = current.values;
    keep(afterReading(current, now, photo));
    if (current.values !== before) throw new DraftChanged();
  };
  // No request for a photo runs now, so an earlier one has at most this long.
  const settled = () => pause(Math.min((unsure?.until ?? 0) - Date.now(), SETTLES));

  if (draft.photo === "removed") {
    if (!cover && !unsure) {
      const published = again ? await read() : undefined;
      if (published || !current.server.cover) return { draft: current, published };
    }
    await settled();
    for (let tries = 0; tries < 3; tries += 1) {
      await removePhoto(id, canSend, within(ASKING)).catch(() => {
        throw new CreateFailure("activity:create.failed");
      });
      const published = await read();
      // It is published only when it was seen without a photo, in the version that is named then.
      if (published || !current.server.cover) return { draft: current, published };
    }
    throw new CreateFailure("activity:create.failed");
  }

  if (unsure || again) {
    // Another photo must not be overtaken by the one from before.
    if (unsure && photo && photo.id !== unsure.photo) await settled();
    const published = await read().catch((cause: unknown) => {
      if (!unsure || cause instanceof DraftChanged) throw cause;
      throw new PhotoFailure("activity:photo.failed", true);
    });
    if (published) return { draft: current, published };
  }
  for (let tries = 1; photo && current.photo === "chosen"; tries += 1) {
    const before = current;
    const { slug, version: sentFor } = before.server;
    const waiting = (limit: number): OnServer => ({
      ...before,
      server: { ...before.server, unsure: { photo: photo.id, until: Date.now() + limit } },
    });
    // Kept first: the page can be closed before the answer.
    keep(waiting(SENDING + SETTLES));
    onSending?.(true);
    try {
      const { cover_url, version } = await savePhoto(
        id,
        photo.file,
        canSend,
        within(SENDING),
        sentFor,
      ).finally(() => onSending?.(false));
      keep({ ...before, photo: undefined, server: { id, slug, version, cover: cover_url } });
    } catch (cause) {
      const { uncertain, stale } =
        cause instanceof PhotoFailure ? cause : { uncertain: false, stale: false };
      keep(uncertain ? waiting(SETTLES) : before);
      if (!uncertain && !stale) throw cause;
      const published = await read().catch((failed: unknown) => {
        throw failed instanceof DraftChanged ? failed : cause;
      });
      if (published) return { draft: current, published };
      // Only the version or the photo there is another one: this one is sent for the newest.
      if (current.photo === "chosen" && (uncertain || tries === TRIES)) throw cause;
    }
  }
  return { draft: current };
}
