import { useEffect, useState, type ReactElement } from "react";
import { renderWithProviders } from "@/testing/render";
import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { authMock } from "@/testing/authMock";

/** Every field the buttons read, with the record's id in the identifying ones. */
export const recordOf = (id: string) => ({
  id,
  key: id,
  name: id,
  displayName: id,
  email: id,
  userId: id,
  isActive: false,
  archivedAt: null,
});

export type Row = ReturnType<typeof recordOf>;

export const noop = () => {};

let setRow: (row: Row) => void;

const RowHost = ({ element }: { element: (row: Row) => ReactElement }) => {
  const [row, set] = useState(() => recordOf("opened"));
  useEffect(() => {
    setRow = set;
  }, []);
  return element(row);
};

/** Opens the row's dialog, then hands the row another record. */
export const openThenShift = async (element: (row: Row) => ReactElement) => {
  const user = userEvent.setup();
  renderWithProviders(<RowHost element={element} />);
  await user.click(screen.getByRole("button"));
  const dialog = await screen.findByRole("dialog");
  act(() => setRow(recordOf("shifted")));
  return { user, dialog };
};

export const requests = () =>
  JSON.stringify(
    [
      authMock.axios.get,
      authMock.axios.post,
      authMock.axios.patch,
      authMock.axios.put,
      authMock.axios.delete,
    ].flatMap((method) => method.mock.calls)
  );

/** An admin, and a core that accepts every request. */
export const allowEverything = () => {
  authMock.permissions = ["tereo.admin"];
  Object.values(authMock.axios).forEach((method) =>
    method.mockReset().mockResolvedValue({
      data: { url: "https://x.test", expiresAt: "2030-01-01T00:00:00.000Z" },
    })
  );
};
