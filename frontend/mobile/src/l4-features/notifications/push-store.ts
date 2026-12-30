// What the screens know about push on this phone (push.ts reports it). In memory only.
import { create } from "zustand";

import type { PushStatus } from "./push";

type PushState = {
  status: PushStatus;
  /** With `blocked`: Android still shows its question. */
  canAskAgain: boolean;
  /** Our own question is open. */
  offered: boolean;
  /** A push was pressed: the notifications page opens as soon as someone is signed in. */
  wanted: boolean;
};

export const usePush = create<PushState>(() => ({ status: "unknown", canAskAgain: false, offered: false, wanted: false }));
