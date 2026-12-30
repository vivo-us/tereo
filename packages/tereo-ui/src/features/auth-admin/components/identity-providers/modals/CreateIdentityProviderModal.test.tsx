import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import CreateIdentityProviderModal from "./CreateIdentityProviderModal";
import { fireEvent, render, screen } from "@testing-library/react";
import { AxiosError, type AxiosResponse } from "axios";
import { authMock } from "@/testing/authMock";
import { expect, it, vi } from "vitest";

vi.mock("@/lib/auth", async () =>
  (await import("@/testing/authMock")).mockAuthModule()
);

const type = (label: RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

it("says in the dialog why the provider was refused, until it is closed", async () => {
  authMock.axios.post.mockRejectedValue(
    new AxiosError("Bad Request", "ERR_BAD_REQUEST", undefined, undefined, {
      status: 400,
      data: { error: "provider_unreachable" },
    } as AxiosResponse)
  );
  const onClose = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CreateIdentityProviderModal show onCreate={vi.fn()} onClose={onClose} />
    </QueryClientProvider>
  );

  type(/^Name/, "Example");
  type(/^Slug/, "example");
  type(/^Issuer/, "https://idp.example.com");
  type(/^Client ID/, "id");
  type(/^Client Secret/, "secret");
  fireEvent.click(screen.getByRole("button", { name: "Add Provider" }));

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Core could not reach the issuer's discovery document."
  );
  expect(onClose).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

  expect(onClose).toHaveBeenCalled();
  await vi.waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
});
