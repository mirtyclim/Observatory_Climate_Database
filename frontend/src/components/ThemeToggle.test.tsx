import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ThemeToggle } from "./ThemeToggle";

const STORAGE_KEY = "jujuy-climate-theme";

describe("theme toggle", () => {
  beforeEach(() => {
    window.localStorage.clear();
    delete document.documentElement.dataset.theme;
  });

  afterEach(() => {
    cleanup();
  });

  it("changes the theme and restores the saved choice", () => {
    const { unmount } = render(<ThemeToggle />);
    fireEvent.click(screen.getByRole("button", { name: "Activar modo oscuro" }));

    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe("dark");

    unmount();
    render(<ThemeToggle />);
    expect(
      screen.getByRole("button", { name: "Activar modo claro" }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(document.documentElement.dataset.theme).toBe("dark");
  });
});
