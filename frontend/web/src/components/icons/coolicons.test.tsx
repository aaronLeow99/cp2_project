import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { categoryIcon } from "../common/category-visual";
import { HouseIcon, PlusIcon } from "./coolicons";
import licence from "./COOLICONS-LICENSE.txt?raw";

/** The icon keys of GET /categories (ui-spec 7.3). */
const KEYS = [
  "trophy",
  "dice",
  "gamepad",
  "mountain",
  "dumbbell",
  "music-notes",
  "palette",
  "utensils",
  "graduation-cap",
  "users",
  "hand-heart",
  "building-arch",
];

describe("coolicons", () => {
  it.each(KEYS)("has its own icon for the category key %s", (key) => {
    const Icon = categoryIcon(key);
    const { container } = render(<Icon />);
    expect(container.querySelector("svg")).toHaveAttribute("data-icon", key);
  });

  it("draws the line in the current colour over a 20% tone", () => {
    const { container } = render(<HouseIcon className="size-6" aria-hidden="true" />);
    const svg = container.querySelector("svg");
    expect(svg).toHaveClass("size-6");
    const [tone, line] = container.querySelectorAll("path");
    expect(tone).toHaveAttribute("fill", "currentColor");
    expect(tone).toHaveAttribute("fill-opacity", "0.2");
    expect(line).toHaveAttribute("stroke", "currentColor");
  });

  it("draws an icon that has no area, such as plus, with its line only", () => {
    const { container } = render(<PlusIcon />);
    expect(container.querySelectorAll("path")).toHaveLength(1);
  });

  it("keeps the MIT notice beside the icons", () => {
    expect(licence).toContain("MIT License");
    expect(licence).toContain("Kryston Schwarze");
  });
});
