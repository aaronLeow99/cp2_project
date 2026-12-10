import { resources } from "@gatherx/i18n";
import { useQuery } from "@tanstack/react-query";
import { api, type Schemas } from "../../lib/api";
import { AppError } from "../../lib/errors";

export type Category = Schemas["CategoryView"];
/** A category code with a display name in the `categories` i18n namespace. */
export type CategoryCode = keyof (typeof resources)["en"]["categories"];

export const categoryKeys = { all: ["categories"] as const };

/** Active categories in display order (public endpoint, no session needed). */
export async function listCategories(): Promise<Category[]> {
  const { data } = await api.GET("/api/v1/categories");
  if (!data) throw new AppError("errors:categories.loadFailed");
  return data.items;
}

/** Categories rarely change: one fetch per hour is enough (the API caches for an hour too). */
export function useCategories() {
  return useQuery({ queryKey: categoryKeys.all, queryFn: listCategories, staleTime: 3_600_000 });
}

/** Whether the code has a translated display name; otherwise show the API's English `name`. */
export function isCategoryCode(code: string): code is CategoryCode {
  return Object.hasOwn(resources.en.categories, code);
}
