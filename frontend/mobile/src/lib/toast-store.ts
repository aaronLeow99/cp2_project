// Short messages over the app (ui-spec 6.2). At most three; the same message twice shows once.
import { create } from "zustand";

export type Toast = { id: number; tone: "success" | "error"; message: string };

type Toasts = { items: Toast[]; add: (tone: Toast["tone"], message: string) => void; dismiss: (id: number) => void; withdraw: (message: string) => void; clear: () => void };

let last = 0;

export const useToasts = create<Toasts>()((set) => ({
  items: [],
  add: (tone, message) =>
    set(({ items }) => ({
      items: [...items.filter((item) => item.message !== message || item.tone !== tone), { id: ++last, tone, message }].slice(-3),
    })),
  dismiss: (id) => set(({ items }) => ({ items: items.filter((item) => item.id !== id) })),
  /** Removes a message that is no longer true, such as "no connection" once it is back. */
  withdraw: (message) => set(({ items }) => ({ items: items.filter((item) => item.message !== message) })),
  clear: () => set({ items: [] }),
}));

/** Shows a message that is already translated. An error stays until it is dismissed. */
export function notify(tone: Toast["tone"], message: string): void {
  useToasts.getState().add(tone, message);
}
