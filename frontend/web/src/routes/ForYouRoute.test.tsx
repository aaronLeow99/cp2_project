import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { TooltipProvider } from "../components/ui/tooltip";
import { initI18n } from "../lib/i18n";
import { renderWithProviders } from "../test/render";
import { ForYouRoute } from "./ForYouRoute";

function renderPage() {
  renderWithProviders(
    <TooltipProvider>
      <ForYouRoute />
    </TooltipProvider>,
  );
}

describe("ForYouRoute", () => {
  afterEach(() => {
    initI18n("en");
  });

  it("has the For You heading and the empty feed", () => {
    renderPage();
    expect(screen.getByRole("heading", { level: 1, name: "For You" })).toBeInTheDocument();
    expect(screen.getByRole("tabpanel")).toHaveTextContent(
      "Recommendations arrive in a later update.",
    );
  });

  it("shows search and region but marks them as not yet available", async () => {
    renderPage();
    const search = screen.getByRole("searchbox", { name: "Search" });
    expect(search).toBeDisabled();
    expect(search).toHaveAccessibleDescription("Coming soon");
    const region = screen.getByRole("button", { name: "Malaysia Coming soon" });
    expect(region).toHaveAttribute("aria-disabled", "true");
    await userEvent.setup().click(region);
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Coming soon");
  });

  it("selects For You; the other tabs are disabled", () => {
    renderPage();
    const tabs = within(screen.getByRole("tablist", { name: "Activity feeds" }));
    expect(tabs.getByRole("tab", { name: "For You" })).toHaveAttribute("aria-selected", "true");
    for (const name of ["Nearby", "This weekend", "Free only"]) {
      expect(tabs.getByRole("tab", { name: `${name} Coming soon` })).toBeDisabled();
    }
  });

  it("has the right-rail empty state and a disabled Create activity", () => {
    renderPage();
    expect(screen.getByRole("heading", { name: "Your next games" })).toBeInTheDocument();
    expect(screen.getByText("No upcoming games yet.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Short a player?" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create activity Coming soon" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });

  it("is translated into Chinese", () => {
    initI18n("zh-CN");
    renderPage();
    expect(screen.getByRole("searchbox", { name: "搜索" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "附近 即将推出" })).toBeDisabled();
    expect(screen.getByText("推荐功能将在后续版本上线。")).toBeInTheDocument();
  });
});
