// The Create tab (A1.04): full screen, without the app bar and the bottom bar (LAYOUT). `key` starts
// afresh if the account changes, or when "Host again" has prepared a new draft.
import { useLocalSearchParams } from "expo-router";

import { useMe } from "../../../../l4-features/auth/use-me";
import { CreateForm } from "../../../../l4-features/create/CreateForm";

export default function CreateScreen() {
  const { again } = useLocalSearchParams<{ again?: string }>();
  const me = useMe().data;
  return me ? <CreateForm key={`${me.id}:${again ?? ""}`} profile={me} /> : null;
}
