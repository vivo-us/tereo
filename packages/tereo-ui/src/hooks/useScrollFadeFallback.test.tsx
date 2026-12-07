import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useScrollFadeFallback } from "./useScrollFadeFallback";
import { act, render } from "@testing-library/react";

const Probe = () => {
  useScrollFadeFallback();
  return <div className="t-table-scroll" data-testid="box" />;
};

const size = (el: HTMLElement, scrollWidth: number, clientWidth: number) => {
  Object.defineProperty(el, "scrollWidth", {
    configurable: true,
    value: scrollWidth,
  });
  Object.defineProperty(el, "clientWidth", {
    configurable: true,
    value: clientWidth,
  });
};

describe("useScrollFadeFallback", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      }
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.innerHTML = "";
  });

  it("marks a container with more to scroll to, and clears it at the end", async () => {
    vi.stubGlobal("CSS", { supports: () => false });
    const { getByTestId, rerender } = render(<Probe />);
    const box = getByTestId("box");
    expect(box).not.toHaveAttribute("data-more");

    size(box, 900, 400);
    await act(async () => {
      box.appendChild(document.createElement("span"));
      await Promise.resolve();
    });
    expect(box).toHaveAttribute("data-more");

    box.scrollLeft = 500;
    await act(async () => {
      box.dispatchEvent(new Event("scroll"));
    });
    expect(box).not.toHaveAttribute("data-more");
    rerender(<Probe />);
  });

  it("leaves containers alone where CSS fades them from scroll position", async () => {
    vi.stubGlobal("CSS", { supports: () => true });
    const { getByTestId } = render(<Probe />);
    const box = getByTestId("box");
    size(box, 900, 400);
    await act(async () => {
      box.appendChild(document.createElement("span"));
      await Promise.resolve();
    });
    expect(box).not.toHaveAttribute("data-more");
  });
});
