// A failed create or publish request. No React Native APIs, so the node tests can load it.
import { AppError, type TranslationKey } from "../../lib/errors";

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
