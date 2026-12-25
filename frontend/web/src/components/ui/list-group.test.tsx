import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Download, LogOut, Sparkles, User } from "lucide-react";
import type { ReactNode } from "react";
import { createMemoryRouter, Link } from "react-router";
import { RouterProvider } from "react-router/dom";
import { describe, expect, it } from "vitest";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRowItem,
  DropdownMenuTrigger,
} from "./dropdown-menu";
import { ListGroup, ListRow } from "./list-group";

function inRouter(element: ReactNode) {
  const router = createMemoryRouter([
    { path: "/", element },
    { path: "/downloads", element: <h1>Downloads page</h1> },
  ]);
  render(<RouterProvider router={router} />);
}

describe("ListGroup and ListRow", () => {
  it("lists rows with icon, label, value and chevron; separators start at the label", () => {
    render(
      <ListGroup aria-label="Settings">
        <ListRow icon={Download} label="Offline downloads" value="2.4 GB" chevron />
        <ListRow icon={Sparkles} label="Certificates" value="3 earned" chevron />
        {false}
      </ListGroup>,
    );
    const list = screen.getByRole("list", { name: "Settings" });
    expect(list).toHaveClass("bg-surface", "rounded-lg");
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(2);

    const row = within(items[0] as HTMLElement).getByRole("button", {
      name: "Offline downloads 2.4 GB",
    });
    // Icon and chevron are decoration; the hairline belongs to the body, after the icon.
    const [icon, ...rest] = row.querySelectorAll("svg");
    expect(icon).toHaveAttribute("aria-hidden", "true");
    expect(rest).toHaveLength(1);
    const body = row.querySelector('[data-slot="list-row-body"]');
    expect(body?.previousElementSibling).toBe(icon);
    expect(body).toHaveTextContent("Offline downloads 2.4 GB");
  });

  it("has one line of description under the label, as a part of the row's name", () => {
    render(
      <ListGroup>
        <ListRow icon={User} label="Account information" description="Email and username" chevron />
      </ListGroup>,
    );
    const row = screen.getByRole("button", { name: "Account information Email and username" });
    expect(row).toHaveTextContent("Account information Email and username");
  });

  it("runs a button row's action", async () => {
    let clicks = 0;
    render(
      <ListGroup>
        <ListRow icon={LogOut} label="Sign out" onClick={() => (clicks += 1)} />
      </ListGroup>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(clicks).toBe(1);
  });

  it("keeps a disabled row focusable and inert", async () => {
    let clicks = 0;
    render(
      <ListGroup>
        <ListRow
          icon={User}
          label="Profile"
          value="Coming soon"
          chevron
          disabled
          onClick={() => (clicks += 1)}
        />
      </ListGroup>,
    );
    const row = screen.getByRole("button", { name: "Profile Coming soon" });
    expect(row).toHaveAttribute("aria-disabled", "true");
    expect(row).not.toBeDisabled();
    await userEvent.tab();
    expect(row).toHaveFocus();
    await userEvent.click(row);
    await userEvent.keyboard("{Enter}");
    expect(clicks).toBe(0);
  });

  it("renders a router link as the row", async () => {
    inRouter(
      <ListGroup>
        <ListRow asChild icon={Download} label="Offline downloads" value="2.4 GB" chevron>
          <Link to="/downloads" />
        </ListRow>
      </ListGroup>,
    );
    const link = await screen.findByRole("link", { name: "Offline downloads 2.4 GB" });
    expect(link).toHaveAttribute("href", "/downloads");
    expect(link).toHaveAttribute("data-slot", "list-row");
    expect(link).not.toHaveAttribute("type");
    await userEvent.click(link);
    expect(await screen.findByRole("heading", { name: "Downloads page" })).toBeInTheDocument();
  });

  it("renders menu items as rows, keeping the menu's disabled state", async () => {
    let selected = 0;
    render(
      <DropdownMenu>
        <DropdownMenuTrigger>Account</DropdownMenuTrigger>
        <DropdownMenuContent>
          <ListRow asChild icon={User} label="Profile" value="Coming soon" chevron>
            <DropdownMenuRowItem disabled />
          </ListRow>
          <ListRow asChild icon={LogOut} label="Sign out">
            <DropdownMenuRowItem onSelect={() => (selected += 1)} />
          </ListRow>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Account" }));
    const menu = await screen.findByRole("menu");
    expect(within(menu).getByRole("menuitem", { name: "Profile Coming soon" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    const signOut = within(menu).getByRole("menuitem", { name: "Sign out" });
    expect(signOut).not.toHaveAttribute("aria-disabled");
    expect(signOut).toHaveAttribute("data-slot", "list-row");
    await userEvent.click(signOut);
    expect(selected).toBe(1);
  });
});
