// A failed join, accept, leave or level change. No React Native APIs, so the node tests can load it.
import { AppError, type TranslationKey } from "../../lib/errors";

export class RsvpFailure extends AppError {
  /** The API error code when there was an answer. */
  readonly code: string | undefined;
  /**
   * No clear answer came back (network failure or a 5xx): the request may have been applied, so its
   * retry reuses the same idempotency key.
   */
  readonly uncertain: boolean;

  constructor(key: TranslationKey, code?: string, uncertain = false) {
    super(key);
    this.name = "RsvpFailure";
    this.code = code;
    this.uncertain = uncertain;
  }
}
