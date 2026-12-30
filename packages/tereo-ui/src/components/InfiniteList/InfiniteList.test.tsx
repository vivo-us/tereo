import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { InfiniteList } from ".";

type Row = { id: string };

const ofQuery = (onQueryChange: ReturnType<typeof vi.fn>) => {
  const calls = onQueryChange.mock.calls.map((c) => c[0] as string);
  return calls[calls.length - 1];
};

const renderList = (onQueryChange = vi.fn(), onCreate = vi.fn()) =>
  render(
    <InfiniteList<Row>
      menu={{
        title: "Things",
        filters: [{ type: "SEARCH", title: "Name", dataKey: "name" }],
      }}
      data={[]}
      hasMore={false}
      isLoading={false}
      onQueryChange={onQueryChange}
      onLoadMore={() => {}}
      onReload={() => {}}
      columns={[{ title: "ID", dataKey: "id" }]}
      emptyMessage={
        <button type="button" onClick={onCreate}>
          Create thing
        </button>
      }
    />
  );

describe("InfiniteList", () => {
  it("shows its own empty message when nothing is filtered", () => {
    renderList();

    expect(
      screen.getByRole("button", { name: "Create thing" })
    ).toBeInTheDocument();
    expect(screen.queryByText("No results match your filters")).toBeNull();
  });

  it("with a search applied, says nothing matches and offers to clear it, not to create", async () => {
    const onQueryChange = vi.fn();
    renderList(onQueryChange);

    const search = screen.getByPlaceholderText("Search…");
    fireEvent.change(search, { target: { value: "zzz" } });
    fireEvent.keyDown(search, { key: "Enter" });

    expect(
      await screen.findByText("No results match your filters")
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Create thing" })).toBeNull();
    expect(ofQuery(onQueryChange)).toContain("filter%5Bname%5D=zzz");

    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));

    expect(
      await screen.findByRole("button", { name: "Create thing" })
    ).toBeInTheDocument();
    expect(ofQuery(onQueryChange)).not.toContain("filter");
  });
});
