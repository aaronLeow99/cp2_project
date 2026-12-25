// Guards for frontend/shared/schemas (D-16): the rules match the backend, every message is an
// existing i18n key, and the package stays free of browser APIs so the Android rebuild can use it.
import { defaultLocale, localeEntries } from "@gatherx/i18n";
import {
  changePasswordSchema,
  emailOnlySchema,
  gearInputs,
  gearLabel,
  onboardingSchema,
  pollForm,
  pollPayload,
  registerSchema,
  resetPasswordSchema,
  schemaMessages,
  signInBody,
  signInSchema,
} from "./schemas";
import { describe, expect, it } from "vitest";
import { config } from "zod/v4/core";

const sources = import.meta.glob<string>("../../../shared/schemas/src/**/*.ts", {
  query: "?raw",
  import: "default",
  eager: true,
});

/** The first error message for each failing path, e.g. { email: "errors:validation.email" }. */
function errors(result: {
  success: boolean;
  error?: { issues: { path: PropertyKey[]; message: string }[] };
}) {
  const found: Record<string, string> = {};
  for (const issue of result.error?.issues ?? []) found[issue.path.join(".")] ??= issue.message;
  return found;
}

describe("shared form schemas", () => {
  it("sets Zod to jitless before the schemas are built (the Web CSP blocks code generation)", () => {
    expect(config().jitless).toBe(true);
    expect(registerSchema.def).toBeDefined();
  });

  it("uses only existing English keys as messages", () => {
    const english = localeEntries(defaultLocale);
    for (const key of Object.values(schemaMessages)) {
      const [namespace, path] = key.split(":");
      expect(english, key).toHaveProperty([`${namespace}:${path}`]);
    }
  });

  it("uses no browser or React API", () => {
    const files = Object.entries(sources);
    expect(files.length).toBeGreaterThanOrEqual(5);
    for (const [file, text] of files) {
      expect(text, file).not.toMatch(
        /\b(window|document|localStorage|sessionStorage|navigator|fetch|HTMLElement|from "react)/,
      );
    }
  });

  it("asks for the current password and the new one twice", () => {
    const values = { current: "old", password: "twelve chars", confirm: "twelve chars" };
    expect(changePasswordSchema.safeParse(values).success).toBe(true);
    expect(
      errors(changePasswordSchema.safeParse({ current: "", password: "short", confirm: "x" })),
    ).toEqual({
      current: schemaMessages.required,
      password: schemaMessages.newPassword,
      confirm: schemaMessages.passwordMismatch,
    });
    expect(errors(changePasswordSchema.safeParse({ ...values, confirm: "other" }))).toEqual({
      confirm: schemaMessages.passwordMismatch,
    });
  });

  it("sends a value with @ as email, anything else as username", () => {
    expect(signInBody({ identifier: "a@example.com", password: "p" })).toEqual({
      email: "a@example.com",
      password: "p",
    });
    expect(signInBody({ identifier: "aaron_1", password: "p" })).toEqual({
      username: "aaron_1",
      password: "p",
    });
  });

  it("checks sign-in and register fields like the backend", () => {
    expect(errors(signInSchema.safeParse({ identifier: "  ", password: "" }))).toEqual({
      identifier: schemaMessages.required,
      password: schemaMessages.required,
    });
    expect(signInSchema.parse({ identifier: " aaron ", password: "x" }).identifier).toBe("aaron");
    expect(
      errors(registerSchema.safeParse({ display_name: "", email: "no-at", password: "short" })),
    ).toEqual({
      display_name: schemaMessages.required,
      email: schemaMessages.email,
      password: schemaMessages.newPassword,
    });
    expect(
      errors(
        registerSchema.safeParse({
          display_name: "x".repeat(101),
          email: `${"a".repeat(250)}@b.co`,
          password: "x".repeat(129),
        }),
      ),
    ).toEqual({
      display_name: schemaMessages.tooLong,
      email: schemaMessages.tooLong,
      password: schemaMessages.tooLong,
    });
    expect(emailOnlySchema.safeParse({ email: " a@example.com " }).data).toEqual({
      email: "a@example.com",
    });
  });

  it("asks for a matching new password on reset", () => {
    expect(
      errors(resetPasswordSchema.safeParse({ password: "x".repeat(12), confirm: "y" })),
    ).toEqual({ confirm: schemaMessages.passwordMismatch });
    expect(
      resetPasswordSchema.safeParse({ password: "x".repeat(12), confirm: "x".repeat(12) }).success,
    ).toBe(true);
  });

  it("checks onboarding: username, area and 1 to 5 interests", () => {
    const valid = {
      username: " Aaron_1 ",
      state_id: "state",
      home_area_id: "area",
      interests: [{ category_id: "futsal" }],
    };
    expect(onboardingSchema.parse(valid).username).toBe("aaron_1");
    for (const name of ["ab", "a".repeat(21), "bad-name", "bad name"]) {
      expect(errors(onboardingSchema.safeParse({ ...valid, username: name }))).toEqual({
        username: schemaMessages.username,
      });
    }
    expect(errors(onboardingSchema.safeParse({ ...valid, home_area_id: "" }))).toEqual({
      home_area_id: schemaMessages.area,
    });
    const interest = (id: string) => ({ category_id: id });
    for (const interests of [
      [],
      ["a", "b", "c", "d", "e", "f"].map(interest),
      [interest("a"), interest("a")],
    ]) {
      expect(errors(onboardingSchema.safeParse({ ...valid, interests }))).toEqual({
        interests: schemaMessages.interests,
      });
    }
  });
});

describe("gear form validation", () => {
  it("uses character counts and accepts only a trimmed single line", () => {
    const symbol = String.fromCodePoint(0x1f3be);
    expect(gearLabel.parse(" " + symbol.repeat(60) + " ")).toBe(symbol.repeat(60));
    for (const label of ["", " ", "Two" + String.fromCharCode(10) + "lines", symbol.repeat(61)]) {
      expect(errors(gearLabel.safeParse(label))).toEqual({ "": schemaMessages.gearLabel });
    }
  });

  it("enforces the shared and total caps and case-insensitive uniqueness", () => {
    const shared = Array.from({ length: 20 }, (_, i) => ({ kind: "shared", label: "Shared " + i }));
    const personal = Array.from({ length: 10 }, (_, i) => ({
      kind: "personal",
      label: "Personal " + i,
    }));
    expect(gearInputs.safeParse([...shared, ...personal]).success).toBe(true);
    expect(errors(gearInputs.safeParse([...shared, { kind: "shared", label: "Extra" }]))).toEqual({
      "": schemaMessages.gearLimit,
    });
    expect(
      errors(gearInputs.safeParse([...shared, ...personal, { kind: "personal", label: "Extra" }])),
    ).toEqual({
      "": schemaMessages.gearLimit,
    });
    expect(
      errors(gearInputs.safeParse([shared[0], { kind: "personal", label: " SHARED 0 " }])),
    ).toEqual({
      "": schemaMessages.gearDuplicate,
    });
  });
});

describe("poll form", () => {
  const row = (label: string) => ({ label });
  const valid = {
    question: "  Where to eat?  ",
    options: [row(" Nasi lemak "), row("Roti canai"), row("   ")],
    deadline: "none",
  };

  it("accepts 2 to 6 options, ignores blank rows and trims the text", () => {
    const parsed = pollForm.safeParse(valid);
    expect(parsed.success).toBe(true);
    if (parsed.success)
      expect(pollPayload(parsed.data)).toEqual({
        question: "Where to eat?",
        options: ["Nasi lemak", "Roti canai"],
      });
    const six = Array.from({ length: 6 }, (_, index) => row(`Option ${index}`));
    expect(pollForm.safeParse({ ...valid, options: six }).success).toBe(true);
  });

  it("needs a question and 2 to 6 options", () => {
    expect(errors(pollForm.safeParse({ ...valid, question: "  " }))).toEqual({
      question: schemaMessages.required,
    });
    expect(errors(pollForm.safeParse({ ...valid, options: [row("Only"), row(" ")] }))).toEqual({
      options: schemaMessages.pollOptions,
    });
    const seven = Array.from({ length: 7 }, (_, index) => row(`Option ${index}`));
    expect(errors(pollForm.safeParse({ ...valid, options: seven }))).toEqual({
      options: schemaMessages.pollOptions,
    });
  });

  it("counts characters, not UTF-16 units, against 200 and 80", () => {
    expect(pollForm.safeParse({ ...valid, question: "😀".repeat(200) }).success).toBe(true);
    expect(errors(pollForm.safeParse({ ...valid, question: "x".repeat(201) }))).toEqual({
      question: schemaMessages.tooLong,
    });
    const options = [row("😀".repeat(80)), row("x".repeat(81))];
    expect(errors(pollForm.safeParse({ ...valid, options }))).toEqual({
      "options.1.label": schemaMessages.tooLong,
    });
  });

  it("rejects options that differ only by case, width or spacing", () => {
    const options = [row("Tea"), row("Kopi"), row(" ＴＥＡ ")];
    expect(errors(pollForm.safeParse({ ...valid, options }))).toEqual({
      "options.2.label": schemaMessages.pollDuplicate,
    });
  });

  it("keeps markup as text and refuses control characters", () => {
    expect(pollForm.safeParse({ ...valid, question: "<b>Bold?</b> **no**" }).success).toBe(true);
    expect(errors(pollForm.safeParse({ ...valid, question: "a\u0000b" }))).toEqual({
      question: schemaMessages.required,
    });
  });
});
