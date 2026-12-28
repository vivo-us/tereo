import { useState } from "react";

/**
 * A row's record, held as it was when the row's dialog opened until it closes.
 * DataTable keys rows by position, so a list that reloads under an open dialog
 * can hand the row, and the dialog in it, another record.
 */
export const useHeldWhileOpen = <T>(current: T, open: boolean): T => {
  const [held, setHeld] = useState<{ value: T }>();

  if (!open && held) setHeld(undefined);
  if (open && !held) setHeld({ value: current });

  return open && held ? held.value : current;
};
