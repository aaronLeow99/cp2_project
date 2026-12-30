// Edit profile, full screen (LAYOUT).
import { Skeleton } from "../../../l1-controls";
import { ErrorState, Screen } from "../../../l2-compositions";
import { useMe } from "../../../l4-features/auth/use-me";
import { EditProfile } from "../../../l4-features/profile/EditProfile";
import { useProfile } from "../../../l4-features/profile/use-profile";
import { useAppTranslation } from "../../../lib/i18n";

export default function EditProfileScreen() {
  const { t } = useAppTranslation();
  const me = useMe().data;
  const profile = useProfile(me?.username ?? "");
  if (me && profile.data) return <EditProfile me={me} view={profile.data} />;
  return (
    <Screen>
      {profile.isPending ? (
        <Skeleton style={{ height: 200 }} />
      ) : (
        <ErrorState message={t("profile:loadFailed")} retryLabel={t("common:retry")} busy={profile.isFetching} onRetry={() => void profile.refetch()} />
      )}
    </Screen>
  );
}
