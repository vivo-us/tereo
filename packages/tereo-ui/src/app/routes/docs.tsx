import { faBook } from "@fortawesome/free-solid-svg-icons";
import { ApiDocsPage } from "@/features/api-docs";
import type { RouteObject } from "react-router";
import { suspended } from "./lazy";

// One spec at full width: no SectionLayout, so no section sidebar. Redoc's own
// operations menu does the navigating. Like `/account`, it's outside SECTIONS
// because it needs no permission.
export const docsRoute: RouteObject = {
  path: "docs",
  handle: { title: "API Docs" },
  element: <main className="t-main">{suspended(ApiDocsPage)}</main>,
};

export const docsNav = {
  to: "/docs",
  label: "API Docs",
  icon: faBook,
};
