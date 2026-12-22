import { render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Logo, LogoMark } from "./Logo";

const favicon = readFileSync("public/favicon.svg", "utf8");

describe("Logo", () => {
  it("shows the name as text and hides the drawing from screen readers", () => {
    const { container } = render(<Logo />);
    expect(screen.getByText("TracePilot")).toBeInTheDocument();
    expect(container.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  });

  it("uses the same shapes as the favicon", () => {
    const { container } = render(<LogoMark />);
    const paths = [...container.querySelectorAll("path")].map((path) => path.getAttribute("d"));
    expect(paths).toHaveLength(2);
    for (const d of paths) expect(favicon).toContain(`d="${d}"`);
  });
});
