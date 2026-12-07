import type { ReactNode } from "react";

/** Lets a wide table scroll sideways inside its card, with a shadow that says so. */
export const TableScroll = ({ children }: { children: ReactNode }) => (
  <div className="t-table-scroll">{children}</div>
);
