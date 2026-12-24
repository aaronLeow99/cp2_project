import { useAppTranslation, type TranslationKey } from "../../lib/i18n";

/**
 * A field's validation message under the field (D-16). `message` is an i18n key from
 * @gatherx/schemas (web/src/lib/schemas.test.ts checks each exists); link it to the input with
 * aria-describedby={id}.
 */
export function FieldError({ id, message }: { id: string; message?: string }) {
  const { t } = useAppTranslation();
  if (!message) return null;
  return (
    <p id={id} className="text-body text-danger">
      {/* The schema package cannot import the web key type; the test above keeps it in step. */}
      {t(message as TranslationKey)}
    </p>
  );
}
