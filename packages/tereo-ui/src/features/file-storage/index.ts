import { lazy } from "react";

// Public API barrel for the file-storage feature.

export { UploadTrackerProvider } from "./hooks/useUploadTracker";
export { UploadTracker } from "./components/UploadTracker";

// Page components load as separate chunks, one per route.
export const BucketDetail = lazy(() =>
  import("./components/buckets/BucketDetail").then((m) => ({
    default: m.BucketDetail,
  }))
);

export const BucketList = lazy(() =>
  import("./components/buckets/BucketList").then((m) => ({
    default: m.BucketList,
  }))
);
export const SharedPage = lazy(() => import("./components/shares/SharedPage"));
