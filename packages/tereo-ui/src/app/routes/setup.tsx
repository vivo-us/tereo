import { type RouteObject } from "react-router";
import { SetupPage } from "@/features/setup";
import { suspended } from "./lazy";

export const setupRoute: RouteObject = {
  path: "/setup",
  element: suspended(SetupPage),
};
