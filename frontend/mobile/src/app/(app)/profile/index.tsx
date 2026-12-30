// The user's own profile (A1.07).
import { useMe } from "../../../l4-features/auth/use-me";
import { ProfilePage } from "../../../l4-features/profile/ProfilePage";

export default function ProfileScreen() {
  const username = useMe().data?.username;
  return username ? <ProfilePage username={username} /> : null;
}
