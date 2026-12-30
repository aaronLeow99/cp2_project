/** A random UUID v4 from the native side of Expo, for idempotency keys and message ids. */
export function newId(): string {
  const make = (globalThis as { expo?: { uuidv4?: () => string } }).expo?.uuidv4;
  if (!make) throw new Error("Expo's native UUID generator is missing.");
  return make();
}
