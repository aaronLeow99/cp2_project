// A message for the next screen, such as the sign-in screen after a partial sign-out (A1.01).
import { create } from "zustand";

import type { TranslationKey } from "./errors";

type Notice = {
  key: TranslationKey | null;
  show(key: TranslationKey): void;
  clear(): void;
};

export const useNotice = create<Notice>()((set) => ({
  key: null,
  show: (key) => set({ key }),
  clear: () => set({ key: null }),
}));
