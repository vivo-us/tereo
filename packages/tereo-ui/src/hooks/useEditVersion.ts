import { etagOf, isConflict } from "@/lib/etag";
import { useState } from "react";

interface VersionedQuery<T> {
  data: T | undefined;
  isFetching: boolean;
  refetch: () => Promise<{ data?: T }>;
}

export interface EditVersion<T> {
  /** The version the form edits; undefined until the read lands. */
  data: T | undefined;
  /**
   * Whether that version has loaded. A form that starts from it stays
   * disabled until then (`EditFieldset`): what it shows before is a
   * placeholder its reset would overwrite.
   */
  ready: boolean;
  /** Its ETag, for the update's `If-Match`. */
  etag: string | undefined;
  /** Changes when the version is reloaded: key the form on it so it resets. */
  key: number;
  /** Loads the current version (after a save, for a form that stays open). */
  reload: () => Promise<void>;
  /** After a failed update: on a `412`, loads the current version. */
  onError: (error: unknown) => void;
}

/**
 * The version of a resource an edit form starts from: the query's data once
 * it has finished loading, kept while the query refetches in the background so
 * the form and its `If-Match` stay on the version the user is editing. A `412`
 * loads the server's version; the form, keyed on `key`, starts again from it.
 * `active` false (the form closed) forgets the version.
 */
export const useEditVersion = <T>(
  query: VersionedQuery<T>,
  active = true
): EditVersion<T> => {
  const [pinned, setPinned] = useState<{ data: T; key: number }>();

  if (!active && pinned) setPinned(undefined);
  if (active && !pinned && query.data !== undefined && !query.isFetching) {
    setPinned({ data: query.data, key: 0 });
  }

  const reload = async () => {
    const { data } = await query.refetch();
    if (data !== undefined) {
      setPinned((p) => ({ data, key: (p?.key ?? 0) + 1 }));
    }
  };

  const onError = (error: unknown) => {
    if (isConflict(error)) void reload();
  };

  return {
    data: pinned?.data,
    ready: pinned !== undefined,
    etag: etagOf(pinned?.data),
    key: pinned?.key ?? 0,
    reload,
    onError,
  };
};
