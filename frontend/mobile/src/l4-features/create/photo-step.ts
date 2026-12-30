// The photo's part of publishing (ADR 0031, 5): it goes to the draft activity before that is published, so a photo that
// fails never leaves a published activity behind. tests/mobile/create-photo.test.mjs covers the rules.
import type { File } from "expo-file-system";

import type { Activity } from "../../lib/models";
import { UPLOAD_MS } from "../photo/photo";
import { serverDraft, type LocalDraft, type ServerDraft } from "./draft";
import { CreateFailure, DraftChanged, PhotoFailure } from "./failure";

export type PhotoRequests = {
  /** Refused with STALE when the draft has another version than `version`. */
  uploadPhoto: (id: string, photo: File, version: number) => Promise<{ cover_url: string; version: number }>;
  /** Nothing happens when there is none. */
  removePhoto: (id: string) => Promise<void>;
  readActivity: (id: string) => Promise<Activity>;
  pause: (ms: number) => Promise<void>;
};

/**
 * A photo whose request ended without an answer can still be saved a little later: the server lets it wait up to 15 s
 * for its turn (backend media/images.py). After this time it is saved or never will be.
 */
export const SETTLES = 20_000;

export type OnServer = LocalDraft & { server: ServerDraft };

/**
 * The draft after its activity was read. A photo without an answer has arrived when the address is another one than
 * before: that there is one says nothing, because it can be the photo from before. If different photos were sent
 * without an answer, a new address does not say whose it is.
 */
export function afterReading(draft: OnServer, now: Activity, part?: Pick<File, "uri"> | null): OnServer {
  const { photo, ...rest } = draft;
  const { cover, unsure = [] } = draft.server;
  const mine = unsure.length === 1 && (!part || unsure[0] === part.uri);
  if (photo === "chosen" && mine && now.cover_url && now.cover_url !== cover) return { ...rest, server: serverDraft(now) };
  return { ...draft, server: serverDraft(now, draft.server) };
}

/**
 * Waits until a photo without an answer is saved or never will be. Its request is over by now, also when the app was
 * closed meanwhile, so this never takes longer than SETTLES.
 */
async function settled({ until = 0 }: ServerDraft, send: PhotoRequests): Promise<void> {
  const left = Math.min(until - Date.now(), SETTLES);
  if (left > 0) await send.pause(left);
}

/** How often one press takes a photo off, or tries again after another version, before it says that it failed. */
export const MOST_TRIES = 3;

/**
 * Brings the photo of the draft activity in line with what the host chose. `part` is the chosen photo while its file is
 * there. `save` keeps a step; `read` reads the activity, keeps it and answers with the draft, and throws when there is
 * no draft to go on with. The draft that was kept last has the version to publish, which every upload and removal raises.
 */
export async function bringPhoto(draft: OnServer, part: File | null, save: (draft: OnServer) => void, read: () => Promise<OnServer>, send: PhotoRequests): Promise<void> {
  const { id, cover, unsure = [] } = draft.server;
  let current = draft;
  try {
    if (draft.photo === "removed") {
      if (!cover && unsure.length === 0) return;
      // Otherwise it could still appear on the published activity.
      await settled(draft.server, send);
      for (let tries = 1; tries <= MOST_TRIES; tries++) {
        await send.removePhoto(id);
        // Whatever was on its way is saved by now, or never will be.
        const { version, cover: before } = current.server;
        save({ ...current, server: serverDraft({ id, version, cover_url: before ?? null }) });
        current = await read();
        if (!current.server.cover) return;
      }
      throw new CreateFailure("activity:photo.removeFailed");
    }
    // Another photo must not be overtaken by the one from before.
    if (part && unsure.some((uri) => uri !== part.uri)) {
      await settled(draft.server, send);
      current = await read();
    }
    if (!part || current.photo !== "chosen") return;
    const { server, photo: _, ...rest } = current;
    // Saved first: the app can be closed before the answer.
    const waiting = (time: number): OnServer => ({
      ...current,
      server: { ...server, unsure: [...unsure.filter((uri) => uri !== part.uri), part.uri], until: Date.now() + time },
    });
    save(waiting(UPLOAD_MS + SETTLES));
    try {
      const { cover_url, version } = await send.uploadPhoto(id, part, server.version);
      save({ ...rest, server: serverDraft({ id, version, cover_url }) });
    } catch (cause) {
      if (!(cause instanceof CreateFailure)) throw cause;
      if (!cause.uncertain) {
        save(current);
        throw cause;
      }
      save(waiting(SETTLES));
      try {
        current = await read();
      } catch (problem) {
        if (!(problem instanceof CreateFailure) || problem instanceof DraftChanged) throw problem;
      }
      if (current.photo === "chosen") throw cause;
    }
  } catch (cause) {
    throw cause instanceof CreateFailure && !(cause instanceof DraftChanged) ? new PhotoFailure(cause.key, cause.code, cause.uncertain) : cause;
  }
}

/**
 * Takes the photo off a draft activity that the host gives up. Only off a draft: a publish without an answer may have
 * been done, and that activity keeps its photo.
 */
export async function dropPhoto(server: ServerDraft, send: PhotoRequests): Promise<void> {
  const { id, cover, unsure } = server;
  if (!cover && !unsure) return;
  await settled(server, send);
  const now = await send.readActivity(id);
  if (now.status === "draft") await send.removePhoto(id);
}
