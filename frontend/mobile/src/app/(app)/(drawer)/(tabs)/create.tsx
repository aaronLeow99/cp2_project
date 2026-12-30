// The Create tab (A1.04): full screen, without the app bar and the bottom bar (LAYOUT). `key` starts
// afresh if the account changes, or when "Host again" has prepared a new draft.
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";

import { useMe } from "../../../../l4-features/auth/use-me";
import { CreateForm } from "../../../../l4-features/create/CreateForm";

export default function CreateScreen() {
  const { again } = useLocalSearchParams<{ again?: string }>();
  // The tab bar opens Create without `again`; that is still the same draft, with the photo that was chosen for it.
  const [draft, setDraft] = useState(again);
  if (again && again !== draft) setDraft(again);
  const me = useMe().data;
  return me ? <CreateForm key={`${me.id}:${draft ?? ""}`} profile={me} /> : null;
}
