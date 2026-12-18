/**
 * Validation messages are i18n keys (frontend/shared/i18n), translated by the app that shows the
 * form. frontend/web/src/lib/schemas.test.ts checks every key exists.
 */
export const schemaMessages = {
  required: "errors:validation.required",
  tooLong: "errors:validation.tooLong",
  email: "errors:validation.email",
  newPassword: "errors:validation.newPassword",
  passwordMismatch: "auth:reset.mismatch",
  username: "errors:validation.username",
  area: "errors:validation.area",
  interests: "errors:validation.interests",
  skill: "errors:validation.skill",

  createTitle: "activity:create.titleLimit",
  createStart: "activity:create.startLimit",
  createEnd: "activity:create.endLimit",
  createSpots: "activity:create.spotsLimit",
  createMin: "activity:create.minLimit",
  createWaitlist: "activity:create.waitlistLimit",
  createLevel: "activity:create.levelLimit",
  createFee: "activity:create.feeLimit",
  gearLabel: "activity:gear.required",
  gearDuplicate: "activity:gear.duplicate",
  gearLimit: "activity:gear.limit",
  pollOptions: "chat:poll.optionsLimit",
  pollDuplicate: "chat:poll.duplicate",
} as const;

export type SchemaMessage =
  (typeof schemaMessages)[keyof typeof schemaMessages];
