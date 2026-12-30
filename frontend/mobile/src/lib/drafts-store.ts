// Unsent chat text, kept while the app runs so leaving a room does not lose it (ui-spec section 9).
// Cleared when it is sent and on sign-out; never written to the phone.
import { create } from "zustand";

type Drafts = { byRoom: Record<string, string>; set: (activityId: string, text: string) => void; clear: () => void };

export const useDrafts = create<Drafts>()((set) => ({
  byRoom: {},
  set: (activityId, text) => set(({ byRoom }) => ({ byRoom: { ...byRoom, [activityId]: text } })),
  clear: () => set({ byRoom: {} }),
}));
