import type { ReactNode } from "react";
import "./styles.css";

/**
 * Holds an edit form's fields, disabled until the version it edits has loaded
 * (`useEditVersion`'s `ready`): the form resets to that version when it
 * arrives, which would overwrite anything typed before.
 */
export const EditFieldset = ({
  ready,
  children,
}: {
  ready: boolean;
  children: ReactNode;
}) => (
  <fieldset className="t-edit-fieldset" disabled={!ready} aria-busy={!ready}>
    {children}
  </fieldset>
);
