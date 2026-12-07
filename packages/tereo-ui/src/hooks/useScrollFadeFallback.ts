import { useEffect } from "react";

export const SCROLL_FADE_SELECTOR =
  ".t-table-scroll, .k-table-scroll-container, .k-infinite-scroll-table-container";

/** Browsers without scroll-driven animations (Firefox) cannot fade a table's edge by scroll position. */
export const supportsScrollTimeline = () =>
  typeof CSS !== "undefined" &&
  typeof CSS.supports === "function" &&
  CSS.supports("animation-timeline: scroll()");

const update = (el: Element) => {
  const more = el.scrollWidth - el.clientWidth - el.scrollLeft > 1;
  el.toggleAttribute("data-more", more);
};

/**
 * Marks each scrollable table container that has more to scroll to on its
 * right with `data-more`, which polish.css fades. Chrome and Safari fade
 * from scroll position in CSS alone, so this does nothing there.
 */
export const useScrollFadeFallback = () => {
  useEffect(() => {
    if (supportsScrollTimeline()) return;

    const tracked = new Set<Element>();
    const onScroll = (e: Event) => update(e.currentTarget as Element);
    const resized = new ResizeObserver((entries) =>
      entries.forEach((entry) => update(entry.target))
    );
    const scan = () => {
      document.querySelectorAll(SCROLL_FADE_SELECTOR).forEach((el) => {
        if (!tracked.has(el)) {
          tracked.add(el);
          el.addEventListener("scroll", onScroll, { passive: true });
          resized.observe(el);
        }
        update(el);
      });
    };
    scan();
    // Rows load and tabs change after mount, which changes how wide a table is.
    const mutations = new MutationObserver(scan);
    mutations.observe(document.body, { childList: true, subtree: true });

    return () => {
      mutations.disconnect();
      resized.disconnect();
      tracked.forEach((el) => {
        el.removeEventListener("scroll", onScroll);
        el.removeAttribute("data-more");
      });
    };
  }, []);
};
