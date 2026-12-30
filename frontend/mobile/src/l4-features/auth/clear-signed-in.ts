// Leaves the signed-in app, after a sign-out or when the server refused the login (INV-30).
import type { QueryClient } from "@tanstack/react-query";

import { deleteDraftFile } from "../../lib/draft-file";
import { applyLocale, deviceLanguages } from "../../lib/i18n";
import { chooseLocale } from "../../lib/preferences";
import { deleteAllPicked } from "../../lib/picked-files";
import { deletePreferencesFile } from "../../lib/preferences-file";
import { usePreferences } from "../../lib/preferences-store";
import { meKey } from "../../lib/query";
import { forgetChoices } from "./signed-out";

/**
 * Forgets everything of the signed-in user: cached data, messages, unsent chat text, the unfinished Create form,
 * the Explore filters, chosen pictures, teams that are not confirmed, a waiting invitation, saved language and
 * theme. The gate then sends the app to the sign-in screen, in the device's language.
 */
export function clearSignedInState(client: QueryClient, reason: Parameters<typeof forgetChoices>[0] = "signed out"): void {
  client.removeQueries({ predicate: (query) => query.queryKey[0] !== meKey[0] });
  client.setQueryData(meKey, null);
  usePreferences.getState().reset();
  deletePreferencesFile();
  deleteDraftFile();
  deleteAllPicked();
  forgetChoices(reason);
  void applyLocale(chooseLocale(null, deviceLanguages()));
}
