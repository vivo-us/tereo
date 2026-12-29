import useAllOrganizationMembers from "@/hooks/useAllOrganizationMembers";
import type { OrganizationMember } from "@/lib/types/organization";
import { SearchSelect } from "@kosmeo-ui/react";

const labelOf = (member: OrganizationMember) =>
  member.user.name
    ? `${member.user.name} (${member.user.email})`
    : member.user.email;

/** One active person of the organization, found by name or email among all its members. */
export const OrganizationMemberPicker = ({
  organizationId,
  value,
  onChange,
  exclude = [],
  label = "Member",
}: {
  organizationId: string;
  value: string | undefined;
  onChange: (userId: string) => void;
  /** User ids not to offer, such as the current owner. */
  exclude?: string[];
  label?: string;
}) => {
  const { data, isLoading } = useAllOrganizationMembers(organizationId);
  const options = (data ?? []).filter(
    (m) => m.user.isActive && !exclude.includes(m.user.id)
  );

  return (
    <SearchSelect<OrganizationMember>
      label={label}
      placeholder={isLoading ? "Loading members..." : "Search by name or email"}
      value={options.find((m) => m.user.id === value) ?? null}
      options={options}
      getOptionLabel={labelOf}
      getOptionKey={(m) => m.user.id}
      onSelect={(m) => onChange(m.user.id)}
      disabled={isLoading}
      required
    />
  );
};
