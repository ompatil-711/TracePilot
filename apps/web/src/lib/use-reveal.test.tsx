import { act, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useReveal, useScrolled } from "./use-reveal";

function Revealed() {
  useReveal();
  return <p data-reveal>Hello</p>;
}

function ScrollFlag() {
  return <p>{useScrolled() ? "scrolled" : "top"}</p>;
}

describe("useReveal", () => {
  it("shows everything at once when the browser has no IntersectionObserver", () => {
    render(<Revealed />);
    expect(screen.getByText("Hello")).toHaveClass("is-visible");
  });
});

describe("useScrolled", () => {
  it("turns true once the page scrolls past the offset", () => {
    render(<ScrollFlag />);
    expect(screen.getByText("top")).toBeInTheDocument();
    act(() => {
      window.scrollY = 40;
      window.dispatchEvent(new Event("scroll"));
    });
    expect(screen.getByText("scrolled")).toBeInTheDocument();
  });
});
