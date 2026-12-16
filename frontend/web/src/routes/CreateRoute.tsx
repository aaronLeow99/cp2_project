import { useSession } from "../features/auth/api";
import { CreatePage } from "../features/create/components/CreatePage";

/**
 * /create (T-W3.01): a verified account creates and publishes an activity. The page keeps one
 * draft per account on the device, so it waits for the signed-in profile; `key` starts afresh
 * if the account changes.
 */
export function CreateRoute() {
  const session = useSession();
  if (!session.data) return null;
  return <CreatePage key={session.data.id} profile={session.data} />;
}
