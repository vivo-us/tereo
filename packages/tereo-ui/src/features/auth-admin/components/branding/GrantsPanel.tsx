import useRevokeBrandingGrant from "@/features/auth-admin/api/branding/useRevokeBrandingGrant";
import useAddBrandingGrant from "@/features/auth-admin/api/branding/useAddBrandingGrant";
import useBrandingGrants from "@/features/auth-admin/api/branding/useBrandingGrants";
import UserTypeahead from "@/features/auth-admin/components/users/UserTypeahead";
import { Button, EmptyState, Input, Spinner } from "@kosmeo-ui/react";
import type { UserListItem } from "@/features/auth-admin/types/user";
import { useAuth } from "@/lib/auth";
import { useState } from "react";

interface GrantsPanelProps {
  clientId: string;
  /** Lists the grants without Grant and Revoke. */
  readOnly?: boolean;
}

/** Who may edit this client's branding besides its owner and branding admins. */
export const GrantsPanel = ({
  clientId,
  readOnly = false,
}: GrantsPanelProps) => {
  const { hasPermission } = useAuth();
  const {
    rows: grants,
    data,
    isLoading,
    isError,
    refetch,
    isRefetching,
    hasNextPage,
    isFetchingNextPage,
    fetchNextPage,
  } = useBrandingGrants(clientId);
  const add = useAddBrandingGrant(clientId);
  const revoke = useRevokeBrandingGrant(clientId);
  // Searching users needs tereo.users.read; without it the id is entered directly.
  const canSearchUsers = hasPermission("tereo.users.read");
  const [selected, setSelected] = useState<UserListItem | null>(null);
  const [manualId, setManualId] = useState("");

  const userId = canSearchUsers ? selected?.id : manualId.trim();

  const grant = async () => {
    if (!userId) return;
    try {
      await add.mutateAsync(userId);
    } catch {
      return;
    }
    setSelected(null);
    setManualId("");
  };

  return (
    <section className="t-grants" aria-label="Who can edit">
      <h2>Who can edit</h2>
      {!readOnly && (
        <div className="t-grants-add">
          {canSearchUsers ? (
            <UserTypeahead value={selected} onSelect={setSelected} />
          ) : (
            <Input
              label="User ID"
              value={manualId}
              placeholder="User UUID"
              onChange={(e) => setManualId(e.target.value)}
            />
          )}
          <Button
            isLoading={add.isPending}
            disabled={!userId || add.isPending}
            onClick={grant}
          >
            Grant
          </Button>
        </div>
      )}
      {isLoading ? (
        <Spinner />
      ) : isError && !data ? (
        <EmptyState
          layout="block"
          action={
            <Button isLoading={isRefetching} onClick={() => refetch()}>
              Retry
            </Button>
          }
        >
          Could not load who can edit this branding
        </EmptyState>
      ) : !grants.length ? (
        <EmptyState layout="block">
          No one else can edit this branding
        </EmptyState>
      ) : (
        <ul>
          {grants.map((g) => (
            <li key={g.id} className="t-grants-row">
              <span>
                {g.name ? `${g.name} ` : ""}
                <small>{g.email}</small>
              </span>
              {!readOnly && (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={revoke.isPending}
                  aria-label={`Revoke ${g.email}`}
                  onClick={() => revoke.mutate(g.userId)}
                >
                  Revoke
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {hasNextPage && (
        <Button
          variant="secondary"
          size="sm"
          isLoading={isFetchingNextPage}
          onClick={() => fetchNextPage()}
        >
          Load more
        </Button>
      )}
    </section>
  );
};
