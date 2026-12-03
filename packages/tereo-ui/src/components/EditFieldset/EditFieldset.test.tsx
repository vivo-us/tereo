import { render, screen } from "@testing-library/react";
import { useEditVersion } from "@/hooks/useEditVersion";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import useOnChange from "@/hooks/useOnChange";
import { useState } from "react";
import { EditFieldset } from ".";

interface Query {
  data: { name: string } | undefined;
  isFetching: boolean;
}

/** An edit form that resets to the version when it loads, like the app's. */
const NameForm = ({ query }: { query: Query }) => {
  const version = useEditVersion({ ...query, refetch: vi.fn() });
  const [name, setName] = useState("placeholder");
  useOnChange([version.data], () => {
    if (version.data) setName(version.data.name);
  });
  return (
    <EditFieldset ready={version.ready}>
      <input
        aria-label="Name"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
    </EditFieldset>
  );
};

describe("EditFieldset", () => {
  it("keeps the form disabled until its version loads, then keeps what is typed", async () => {
    const { rerender } = render(
      <NameForm query={{ data: undefined, isFetching: true }} />
    );
    const input = screen.getByLabelText("Name");
    expect(input).toBeDisabled();
    await userEvent.type(input, "lost");
    expect(input).toHaveValue("placeholder");

    // Data cached from an earlier read is not the version yet while it refetches.
    rerender(
      <NameForm query={{ data: { name: "stale" }, isFetching: true }} />
    );
    expect(input).toBeDisabled();

    rerender(
      <NameForm query={{ data: { name: "loaded" }, isFetching: false }} />
    );
    expect(input).toBeEnabled();
    expect(input).toHaveValue("loaded");
    await userEvent.type(input, " kept");
    expect(input).toHaveValue("loaded kept");
  });
});
