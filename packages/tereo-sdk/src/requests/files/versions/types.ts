import type { FileServiceObjectMetadata } from "../objects/types.js";
import type { ListPage, ListQuery } from "../../../utils/pages.js";
import type { UserRef } from "../../refs.js";

export interface ObjectVersion {
  versionId: string;
  contentBlobHash: string | null;
  etag: string | null;
  sizeBytes: string | null;
  contentType: string | null;
  metadata: FileServiceObjectMetadata | null;
  tags: string[];
  isCurrent: boolean;
  isDeleteMarker: boolean;
  restoredFromVersionId: string | null;
  createdAt: string;
  createdBy: string;
  /**
   * The writer, by email and name. All three are `null` for a caller served
   * only because the bucket is public, and when the user no longer resolves.
   */
  createdByEmail: string | null;
  createdByName: string | null;
  creator: UserRef | null;
}

export interface ListObjectVersionsOptions extends ListQuery {
  limit?: number;
  cursor?: string;
}

export type ListObjectVersionsResponse = ListPage<ObjectVersion>;

export interface RestoreObjectVersionResponse {
  versionId: string;
  contentBlobHash: string | null;
  etag: string | null;
  sizeBytes: string | null;
  contentType: string | null;
  createdAt: string;
}
