import type { ComponentProps, ReactNode } from "react";
import { useCallback, useRef, useState } from "react";
import { ListEmpty } from "@/components/ListEmpty";
import { InfiniteScroll } from "@kosmeo-ui/react";

type InfiniteListProps<T extends object> = Omit<
  ComponentProps<typeof InfiniteScroll<T>>,
  "emptyMessage"
> & {
  /** Shown when the list is empty with no filter or search applied. */
  emptyMessage?: ReactNode;
};

/** The filters and search of a query string, in a fixed order; sort and paging do not count. */
const filtersOf = (queryString: string): string =>
  [...new URLSearchParams(queryString).entries()]
    .filter(([name]) => name.startsWith("filter["))
    .map(([name, value]) => `${name}=${value}`)
    .sort()
    .join("&");

/**
 * Kosmeo's InfiniteScroll renders `emptyMessage` as children but types it as a
 * string. This is the one place that cast lives: nothing here passes it
 * anywhere that needs a string.
 */
const asKosmeoEmptyMessage = (node: ReactNode) => node as unknown as string;

/**
 * InfiniteScroll whose empty state knows about filters: with a filter or
 * search applied, an empty result says so and offers to clear them, instead
 * of the list's own "create one" prompt.
 */
export const InfiniteList = <T extends object>({
  emptyMessage,
  onQueryChange,
  ...props
}: InfiniteListProps<T>) => {
  // The first query after a (re)mount carries the menu's own defaults.
  const defaults = useRef<string | null>(null);
  const [filtered, setFiltered] = useState(false);
  // Remounting InfiniteScroll puts its filters back to the menu's defaults.
  const [generation, setGeneration] = useState(0);

  const handleQueryChange = useCallback(
    (queryString: string) => {
      const filters = filtersOf(queryString);
      defaults.current ??= filters;
      setFiltered(filters !== defaults.current);
      onQueryChange(queryString);
    },
    [onQueryChange]
  );

  const clear = () => {
    defaults.current = null;
    setFiltered(false);
    setGeneration((g) => g + 1);
  };

  return (
    <InfiniteScroll<T>
      key={generation}
      {...(props as ComponentProps<typeof InfiniteScroll<T>>)}
      onQueryChange={handleQueryChange}
      emptyMessage={asKosmeoEmptyMessage(
        filtered ? (
          <ListEmpty onCreate={clear} createLabel="Clear filters">
            No results match your filters
          </ListEmpty>
        ) : (
          emptyMessage
        )
      )}
    />
  );
};
