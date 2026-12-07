import { Button, EmptyState } from "@kosmeo-ui/react";
import type { ReactElement, ReactNode } from "react";

interface ListEmptyProps {
  /** What is missing, in sentence case: "No users found". */
  children: ReactNode;
  /** Set when the signed-in user may create one; the button sits under the text. */
  onCreate?: () => void;
  createLabel?: string;
}

/** The one empty state for lists: centred, with a button where the list can be added to. */
export const ListEmpty = ({
  children,
  onCreate,
  createLabel,
}: ListEmptyProps) => (
  <EmptyState
    layout="block"
    action={
      onCreate && createLabel ? (
        <Button size="sm" onClick={onCreate}>
          {createLabel}
        </Button>
      ) : undefined
    }
  >
    {children}
  </EmptyState>
);

/**
 * InfiniteScroll renders `emptyMessage` as children but types it as a string,
 * so a ListEmpty has to be passed through this.
 */
export const asEmptyMessage = (node: ReactElement): string =>
  node as unknown as string;
