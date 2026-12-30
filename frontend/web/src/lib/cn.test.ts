import { describe, expect, it } from "vitest";
import globalsCss from "../styles/globals.css?raw";
import { cn } from "./cn";

describe("cn", () => {
  it("lets a later class override a shadow token", () => {
    expect(cn("shadow-control", "shadow-float")).toBe("shadow-float");
    expect(cn("data-[state=active]:shadow-control", "data-[state=active]:shadow-none")).toBe(
      "data-[state=active]:shadow-none",
    );
    expect(cn("shadow-float", "shadow-[inset_0_-3px_0_var(--primary)]")).toBe(
      "shadow-[inset_0_-3px_0_var(--primary)]",
    );
  });

  it("keeps a shadow colour next to a shadow token", () => {
    expect(cn("shadow-control", "shadow-primary")).toBe("shadow-control shadow-primary");
  });

  it("lets a later class override each of our animations", () => {
    const names = [...globalsCss.matchAll(/--animate-([\w-]+):/g)].map(([, name]) => name);
    expect(names).toContain("zoom-in");
    for (const name of names) {
      expect(cn(`data-[state=open]:animate-${name}`, "data-[state=open]:animate-none")).toBe(
        "data-[state=open]:animate-none",
      );
    }
    expect(cn("animate-zoom-in", "animate-fade-in")).toBe("animate-fade-in");
  });
});
