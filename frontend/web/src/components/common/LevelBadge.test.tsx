import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { LevelBadge } from "./LevelBadge";

describe("LevelBadge", () => {
  it.each([
    ["all_levels", "All levels", 0, "bg-level-all"],
    ["beginner", "Beginner", 1, "bg-level-beginner"],
    ["intermediate", "Intermediate", 2, "bg-level-intermediate"],
    ["advanced", "Advanced", 3, "bg-level-advanced"],
  ] as const)("shows %s as the text %s with %i dots on its gold", (level, text, dots, fill) => {
    const { container } = render(<LevelBadge level={level} />);
    const badge = screen.getByText(text);
    expect(badge).toBeVisible();
    expect(badge).toHaveClass(fill, "text-on-level");
    expect(container.querySelectorAll("[data-dot]")).toHaveLength(dots);
    // The dots repeat the word, so screen readers skip them.
    expect(badge.querySelector("[aria-hidden]") === null).toBe(dots === 0);
  });
});
