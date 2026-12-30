// A failed create or publish request. No React Native APIs, so the node tests can load it.
import { AppError, type TranslationKey } from "../../lib/errors";
import type { WebFormValues } from "../../lib/schemas";

export class CreateFailure extends AppError {
  /** The API error code when there was an answer. */
  readonly code: string | undefined;
  /** No clear answer came back (network failure or a 5xx): the request may have been applied. */
  readonly uncertain: boolean;

  constructor(key: TranslationKey, code?: string, uncertain = false) {
    super(key);
    this.name = "CreateFailure";
    this.code = code;
    this.uncertain = uncertain;
  }
}

/** What the server says when the activity has another version than the request names. */
export const STALE = "STALE_ACTIVITY_VERSION";

/** The draft's details were changed in another place, so nothing is published until the host has seen them. */
export class DraftChanged extends CreateFailure {
  /** The new details. */
  readonly values: WebFormValues;

  constructor(values: WebFormValues) {
    super("errors:rsvp.stale");
    this.name = "DraftChanged";
    this.values = values;
  }
}

/** The photo of the draft activity was not sent or not removed, so the activity is not published. */
export class PhotoFailure extends CreateFailure {
  constructor(key: TranslationKey, code?: string, uncertain = false) {
    super(key, code, uncertain);
    this.name = "PhotoFailure";
  }
}
