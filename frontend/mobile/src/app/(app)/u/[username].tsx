// Someone's profile by username, as the web's /u/:username.
import { useLocalSearchParams } from "expo-router";

import { ProfilePage } from "../../../l4-features/profile/ProfilePage";

export default function UserScreen() {
  const { username } = useLocalSearchParams<{ username: string }>();
  const name = username.trim().toLowerCase();
  return <ProfilePage key={name} username={name} />;
}
