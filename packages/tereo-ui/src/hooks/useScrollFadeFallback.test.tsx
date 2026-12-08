import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useScrollFadeFallback } from "./useScrollFadeFallback";
import { act, render } from "@testing-library/react";

const Probe = () => {
  useScrollFadeFallback();
  return <div className="t-table-scroll" data-testid="box" />;
};

const HookOnly = () => {
  useScrollFadeFallback();
  return null;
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

const unobserved: Element[] = [];
let frames: Array<() => void> = [];
/** Runs the animation frames asked for so far, as the browser would between mutations. */
const flushFrames = () => {
  const due = frames;
  frames = [];
  due.forEach((run) => run());
};

describe("useScrollFadeFallback", () => {
  beforeEach(() => {
    unobserved.length = 0;
    frames = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve(el: Element) {
          unobserved.push(el);
        }
        disconnect() {}
      }
    );
    vi.stubGlobal("requestAnimationFrame", (run: () => void) => {
      frames.push(run);
      return frames.length;
    });
    vi.stubGlobal("cancelAnimationFrame", () => {
      frames = [];
    });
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
      flushFrames();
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
      flushFrames();
    });
    expect(box).not.toHaveAttribute("data-more");
  });

  it("rescans once per frame however many changes land in it", async () => {
    vi.stubGlobal("CSS", { supports: () => false });
    const { getByTestId } = render(<Probe />);
    const box = getByTestId("box");
    const scan = vi.spyOn(document, "querySelectorAll");

    await act(async () => {
      for (let i = 0; i < 20; i++) {
        box.appendChild(document.createElement("span"));
      }
      await Promise.resolve();
    });

    expect(frames).toHaveLength(1);
    expect(scan).not.toHaveBeenCalled();
    flushFrames();
    expect(scan).toHaveBeenCalledTimes(1);
  });

  it("lets go of a container that left the page", async () => {
    vi.stubGlobal("CSS", { supports: () => false });
    const box = document.createElement("div");
    box.className = "t-table-scroll";
    document.body.appendChild(box);
    render(<HookOnly />);
    const remove = vi.spyOn(box, "removeEventListener");

    await act(async () => {
      box.remove();
      document.body.appendChild(document.createElement("div"));
      await Promise.resolve();
      flushFrames();
    });

    expect(unobserved).toContain(box);
    expect(remove).toHaveBeenCalledWith("scroll", expect.any(Function));
  });
});
