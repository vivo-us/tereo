import { useState } from "react";

const sameDeps = (a: readonly unknown[], b: readonly unknown[]) =>
  a.length === b.length && a.every((value, i) => Object.is(value, b[i]));

/**
 * Runs `onChange` while rendering, on the first render and whenever one of
 * `deps` changes. Use it to reset state a prop or loaded record seeds, where
 * an effect would paint the stale state first (React's "adjusting state
 * while rendering"). `onChange` should only set state.
 */
const useOnChange = (deps: readonly unknown[], onChange: () => void): void => {
  const [seen, setSeen] = useState<readonly unknown[] | null>(null);
  if (seen === null || !sameDeps(seen, deps)) {
    setSeen(deps);
    onChange();
  }
};

export default useOnChange;
