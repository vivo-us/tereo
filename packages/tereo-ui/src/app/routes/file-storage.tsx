import { FileStorageSidebar } from "@/app/layouts/FileStorageSidebar";
import { BucketDetail, BucketList } from "@/features/file-storage";
import { UploadTrackerProvider } from "@/features/file-storage";
import { SectionLayout } from "@/app/layouts/SectionLayout";
import { UploadTracker } from "@/features/file-storage";
import type { RouteObject } from "react-router";
import { RequireAuth } from "@/features/auth";
import { Navigate } from "react-router";
import { suspended } from "./lazy";

const canRead = (element: React.ReactNode) => (
  <RequireAuth requiredPermission="tereo.files.buckets.read">
    {element}
  </RequireAuth>
);

const fileStorageElement = (
  <UploadTrackerProvider>
    <SectionLayout title="File Storage" sidebar={<FileStorageSidebar />} />
    <UploadTracker />
  </UploadTrackerProvider>
);

export const fileStorageRoute: RouteObject = {
  path: "file-storage",
  element: fileStorageElement,
  handle: { title: "File Storage" },
  children: [
    {
      index: true,
      element: <Navigate to="/file-storage/buckets" replace />,
    },
    {
      path: "buckets",
      handle: { title: "Buckets" },
      element: canRead(suspended(BucketList)),
    },
    {
      path: "buckets/:bucketName",
      element: canRead(suspended(BucketDetail)),
    },
  ],
};
