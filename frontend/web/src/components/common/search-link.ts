/** The history state of a link that opens Explore with its search field focused. */
export const SEARCH_STATE = { focusSearch: true } as const;

export function opensSearch(state: unknown): boolean {
  return (state as { focusSearch?: unknown } | null)?.focusSearch === true;
}
