// The Create tab (A1.04): full screen, without the app bar and the bottom bar (LAYOUT). `key` starts
// afresh if the account changes.
import { CreateForm } from "../../../../l4-features/create/CreateForm";
import { useMe } from "../../../../l4-features/auth/use-me";

export default function CreateScreen() {
  const me = useMe().data;
  return me ? <CreateForm key={me.id} profile={me} /> : null;
}
