import useInfiniteAuditLogEntries from "@/features/audit-log/api/useInfiniteAuditLogEntries";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import useAuditLogFacets from "@/features/audit-log/api/useAuditLogFacets";
import { adminAuditLogColumns, auditLogColumns } from "./columns";
import type { AuditLogEntry } from "@/features/audit-log/types";
import { InfiniteList } from "@/components/InfiniteList";
import AuditLogDetailModal from "./AuditLogDetailModal";
import { ListEmpty } from "@/components/ListEmpty";
import { useSearchParams } from "react-router";
import { Page } from "@kosmeo-ui/react";
import { useAuth } from "@/lib/auth";
import {
  filterKey,
  menuFromSearchParams,
  searchParamsFromQuery,
} from "@/features/audit-log/utils/urlFilters";

/**
 * `/audit-log/entries` — every entry in the caller's organization, newest
 * first; tereo.audit.admin can switch to another organization or to
 * system-wide entries.
 *
 * Filters live in the URL (see `utils/urlFilters.ts`) so a view can be linked;
 * `?entry=<id>` opens that entry's detail.
 */
export const AuditLogList = () => {
  const { hasPermission, organizations } = useAuth();
  const isAdmin = hasPermission("tereo.audit.admin");
  const [searchParams, setSearchParams] = useSearchParams();
  const entries = useInfiniteAuditLogEntries();
  const { data, hasMore, isLoading, onQueryChange, reload } = entries;
  const organizationFilter = isAdmin
    ? searchParams.get("organizationId")
    : null;
  const { data: facets } = useAuditLogFacets(organizationFilter);

  // The menu seeds InfiniteScroll's filter state; rebuilding it resets that
  // state. Rebuild only when the URL's filters change from outside (a link,
  // back/forward) or new dropdown options arrive — not when this page wrote
  // them after the user applied.
  const urlFilters = filterKey(searchParams);
  const [writtenFilters, setWrittenFilters] = useState<string | null>(null);
  const [menuInputs, setMenuInputs] = useState({ source: urlFilters, facets });
  if (
    menuInputs.facets !== facets ||
    (menuInputs.source !== urlFilters && urlFilters !== writtenFilters)
  ) {
    setMenuInputs({ source: urlFilters, facets });
  }
  const { source: menuSource, facets: menuFacets } = menuInputs;
  const organizationOptions = useMemo(
    () =>
      isAdmin ? organizations.map(({ id, name }) => ({ id, name })) : undefined,
    [isAdmin, organizations]
  );
  const menu = useMemo(
    () =>
      menuFromSearchParams(new URLSearchParams(menuSource), {
        facets: menuFacets,
        organizations: organizationOptions,
      }),
    [menuSource, menuFacets, organizationOptions]
  );

  // InfiniteScroll reports its query once with empty filters before the
  // menu's filters land; don't let that wipe the URL.
  const skipNextWriteRef = useRef(true);
  useLayoutEffect(() => {
    skipNextWriteRef.current = true;
  }, [menu]);

  // Kept in refs so `handleQueryChange` stays stable: InfiniteScroll re-sends
  // its query whenever that callback changes, and the hook reads a repeated
  // query as "fetch the next page".
  const searchParamsRef = useRef(searchParams);
  const setSearchParamsRef = useRef(setSearchParams);
  useLayoutEffect(() => {
    searchParamsRef.current = searchParams;
    setSearchParamsRef.current = setSearchParams;
  });

  const handleQueryChange = useCallback(
    (queryString: string) => {
      onQueryChange(queryString);
      if (skipNextWriteRef.current) {
        skipNextWriteRef.current = false;
        return;
      }
      const current = searchParamsRef.current;
      const next = searchParamsFromQuery(queryString, current);
      const nextFilters = filterKey(next);
      setWrittenFilters(nextFilters);
      if (nextFilters !== filterKey(current)) {
        setSearchParamsRef.current(next, { replace: true });
      }
    },
    [onQueryChange]
  );

  const selectedId = searchParams.get("entry");
  const selectedEntry = useMemo(
    () => data.find((e) => e.id === selectedId) ?? null,
    [data, selectedId]
  );

  const entryLink = useCallback(
    (entry: AuditLogEntry) => {
      const next = new URLSearchParams(searchParams);
      next.set("entry", entry.id);
      return { search: next.toString() };
    },
    [searchParams]
  );
  const columns = useMemo(
    () => (isAdmin ? adminAuditLogColumns : auditLogColumns)(entryLink),
    [isAdmin, entryLink]
  );

  const openEntry = (entry: AuditLogEntry) => {
    setSearchParams(entryLink(entry).search);
  };

  const closeEntry = () => {
    const next = new URLSearchParams(searchParams);
    next.delete("entry");
    setSearchParams(next, { replace: true });
  };

  if (!hasPermission("tereo.audit.read")) return null;
  return (
    <Page fillHeight maxWidth="none">
      <InfiniteList<AuditLogEntry>
        menu={menu}
        data={data}
        hasMore={hasMore}
        isLoading={isLoading}
        onQueryChange={handleQueryChange}
        onReload={reload}
        columns={columns}
        onRowClick={openEntry}
        emptyMessage={
          <ListEmpty>No audit log entries match these filters</ListEmpty>
        }
        hideSelectColumn
      />
      <AuditLogDetailModal
        entryId={selectedId}
        entry={selectedEntry}
        onClose={closeEntry}
        organizationFilter={organizationFilter}
      />
    </Page>
  );
};
