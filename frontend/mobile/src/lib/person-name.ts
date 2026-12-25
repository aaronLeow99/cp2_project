import { useAppTranslation } from "./i18n";

/**
 * How another person is called, as on the web. The API sends a deleted account's name in English, with a flag,
 * and the viewer sees it in their own language (ADR 0028). Chat messages have their own rule: no sender name.
 */
export function usePersonName(): (name: string, deleted: boolean | undefined) => string {
  const { t } = useAppTranslation();
  return (name, deleted) => (deleted ? t("common:deletedUser") : name);
}
