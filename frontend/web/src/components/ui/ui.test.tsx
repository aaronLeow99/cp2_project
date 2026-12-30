import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { Avatar, initials } from "./avatar";
import { Button } from "./button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "./dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./dropdown-menu";
import { FieldError } from "./field-error";
import { GlassSurface } from "./glass";
import { Input } from "./input";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "./sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./tabs";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./tooltip";

describe("Button", () => {
  it("applies variant and size classes", () => {
    render(
      <Button variant="outline" size="sm">
        Save
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Save" });
    expect(button).toHaveClass("border-input", "h-9");
  });

  it("blocks clicks and sets aria-busy while loading", async () => {
    let clicks = 0;
    render(
      <Button loading onClick={() => (clicks += 1)}>
        Save
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Save" });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("aria-busy", "true");
    // The label stays and the star lies in the padding, so the width does not change (ui-spec 4.2).
    expect(button.querySelector("[data-pending-star]")).toHaveClass("absolute", "wait-delay");
    await userEvent.setup().click(button);
    expect(clicks).toBe(0);
  });

  it("is a pill with press feedback and the spec heights", () => {
    render(<Button>Join</Button>);
    expect(screen.getByRole("button", { name: "Join" })).toHaveClass(
      "rounded-full",
      "pressable",
      "h-12",
      "md:h-11",
    );
  });

  it("turns an outline to the text colour on hover and press, where the input border is too faint", () => {
    render(<Button variant="outline">Leave</Button>);
    expect(screen.getByRole("button", { name: "Leave" })).toHaveClass(
      "border-input",
      "hover:border-text",
      "active:border-text",
    );
  });

  it("renders its child with button styles when asChild is set", () => {
    render(
      <Button asChild variant="link">
        <a href="/status">Status</a>
      </Button>,
    );
    expect(screen.getByRole("link", { name: "Status" })).toHaveClass("text-primary");
  });
});

describe("Dialog", () => {
  it("closes on Escape and returns focus to the trigger", async () => {
    const user = userEvent.setup();
    render(
      <Dialog>
        <DialogTrigger asChild>
          <Button>Open</Button>
        </DialogTrigger>
        <DialogContent closeLabel="Close">
          <DialogTitle>Title</DialogTitle>
          <DialogDescription>Body</DialogDescription>
        </DialogContent>
      </Dialog>,
    );
    const trigger = screen.getByRole("button", { name: "Open" });
    await user.click(trigger);
    expect(screen.getByRole("dialog", { name: "Title" })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it("closes with the labelled close button", async () => {
    const user = userEvent.setup();
    render(
      <Dialog defaultOpen>
        <DialogContent closeLabel="Close dialog">
          <DialogTitle>Title</DialogTitle>
          <DialogDescription>Body</DialogDescription>
        </DialogContent>
      </Dialog>,
    );
    await user.click(screen.getByRole("button", { name: "Close dialog" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("Sheet", () => {
  it("opens from its trigger and closes on Escape", async () => {
    const user = userEvent.setup();
    render(
      <Sheet>
        <SheetTrigger asChild>
          <Button>Menu</Button>
        </SheetTrigger>
        <SheetContent side="bottom" closeLabel="Close">
          <SheetTitle>Filters</SheetTitle>
          <SheetDescription>Pick filters</SheetDescription>
        </SheetContent>
      </Sheet>,
    );
    await user.click(screen.getByRole("button", { name: "Menu" }));
    expect(screen.getByRole("dialog", { name: "Filters" })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("Sheet from the left", () => {
  it("opens as the account drawer and closes with its button", async () => {
    const user = userEvent.setup();
    render(
      <Sheet defaultOpen>
        <SheetContent side="left" closeLabel="Close menu">
          <SheetTitle>Account</SheetTitle>
          <SheetDescription>Profile and sign out</SheetDescription>
        </SheetContent>
      </Sheet>,
    );
    expect(screen.getByRole("dialog", { name: "Account" })).toHaveClass("glass-strong", "left-0");
    await user.click(screen.getByRole("button", { name: "Close menu" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("Tabs", () => {
  it("moves between tabs with the arrow keys", async () => {
    const user = userEvent.setup();
    render(
      <Tabs defaultValue="one">
        <TabsList aria-label="Sections">
          <TabsTrigger value="one">One</TabsTrigger>
          <TabsTrigger value="two">Two</TabsTrigger>
        </TabsList>
        <TabsContent value="one">First</TabsContent>
        <TabsContent value="two">Second</TabsContent>
      </Tabs>,
    );
    await user.click(screen.getByRole("tab", { name: "One" }));
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { name: "Two" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Second");
  });
});

describe("DropdownMenu", () => {
  it("opens from the keyboard and runs the chosen item", async () => {
    const user = userEvent.setup();
    let chosen = "";
    render(
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button>Actions</Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem onSelect={() => (chosen = "edit")}>Edit</DropdownMenuItem>
          <DropdownMenuItem destructive onSelect={() => (chosen = "delete")}>
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    screen.getByRole("button", { name: "Actions" }).focus();
    await user.keyboard("{Enter}");
    await user.click(await screen.findByRole("menuitem", { name: "Delete" }));
    expect(chosen).toBe("delete");
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });
});

describe("Input", () => {
  it("is a pill at the spec heights and marks invalid input", () => {
    render(<Input aria-label="Email" aria-invalid="true" />);
    expect(screen.getByRole("textbox", { name: "Email" })).toHaveClass(
      "rounded-full",
      "h-12",
      "md:h-11",
      "aria-invalid:border-danger",
    );
  });
});

describe("GlassSurface", () => {
  it("applies the glass material and floating shadow", () => {
    render(<GlassSurface data-testid="bar" />);
    expect(screen.getByTestId("bar")).toHaveClass("glass", "shadow-float");
  });

  it("uses dense glass and renders its child when asked", () => {
    render(
      <GlassSurface asChild density="strong" elevation="none">
        <nav aria-label="Main" />
      </GlassSurface>,
    );
    const nav = screen.getByRole("navigation", { name: "Main" });
    expect(nav).toHaveClass("glass-strong");
    expect(nav).not.toHaveClass("shadow-float");
  });
});

describe("Avatar", () => {
  it.each([
    ["Ada Lovelace", "AL"],
    ["ada", "A"],
    ["ada.lovelace@example.com", "AL"],
    ["李雷", "李"],
    ["  ", "?"],
  ])("shows initials for %j", (name, expected) => {
    expect(initials(name)).toBe(expected);
  });

  it("is hidden from assistive technology", () => {
    render(<Avatar name="Ada Lovelace" data-testid="avatar" />);
    const avatar = screen.getByTestId("avatar");
    expect(avatar).toHaveTextContent("AL");
    expect(avatar).toHaveAttribute("aria-hidden", "true");
  });
});

describe("Popover", () => {
  it("opens in glass, closes on Escape and returns focus", async () => {
    const user = userEvent.setup();
    render(
      <Popover>
        <PopoverTrigger asChild>
          <Button>Filters</Button>
        </PopoverTrigger>
        <PopoverContent aria-label="Filter options">Options</PopoverContent>
      </Popover>,
    );
    const trigger = screen.getByRole("button", { name: "Filters" });
    await user.click(trigger);
    const popover = await screen.findByRole("dialog", { name: "Filter options" });
    expect(popover).toHaveClass("glass-strong", "shadow-overlay", "rounded-lg");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });
});

describe("Tooltip", () => {
  it("shows supplementary text on keyboard focus", async () => {
    const user = userEvent.setup();
    render(
      <TooltipProvider delayDuration={0}>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button>Explore</Button>
          </TooltipTrigger>
          <TooltipContent>Coming soon</TooltipContent>
        </Tooltip>
      </TooltipProvider>,
    );
    await user.tab();
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Coming soon");
  });
});

describe("FieldError", () => {
  it("shows the translated message with the given id", () => {
    render(<FieldError id="email-error" message="errors:validation.email" />);
    const message = screen.getByText("Enter a valid email address.");
    expect(message).toHaveAttribute("id", "email-error");
    expect(message).toHaveClass("text-danger");
  });

  it("renders nothing without a message", () => {
    const { container } = render(<FieldError id="email-error" />);
    expect(container).toBeEmptyDOMElement();
  });
});
