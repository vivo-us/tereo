import useDocumentTitle from "@/hooks/useDocumentTitle";
import { formatDateTime } from "@/utils/formatDate";
import { Badge, ListCard } from "@kosmeo-ui/react";
import { useGroupContext } from "./GroupLayout";
import { useAuth } from "@/lib/auth";
import { Link } from "react-router";

export const GroupDetails = () => {
  const group = useGroupContext();
  // An organization's admins reach this page without it.
  const canReadOrgs = useAuth().hasPermission("tereo.organizations.read");
  useDocumentTitle(group.name);

  const archived = !!group.archivedAt;

  return (
    <ListCard
      listTitle="Group Details"
      items={[
        { label: "Name", value: group.name },
        { label: "Slug", value: group.slug },
        {
          label: "Description",
          value: group.description ? (
            <span className="t-clamp" title={group.description}>
              {group.description}
            </span>
          ) : (
            "-"
          ),
        },
        {
          label: "Scope",
          value: !group.organizationId ? (
            "Global"
          ) : canReadOrgs ? (
            <Link
              to={`/auth-admin/organizations/${group.organizationId}`}
              className="k-link"
            >
              Organization
            </Link>
          ) : (
            "Organization"
          ),
        },
        {
          label: "Source",
          value:
            group.definitionSource === "provisioned"
              ? "Provisioned"
              : group.managedBy
                ? "Directory"
                : "Local",
        },
        {
          label: "Status",
          value: (
            <Badge
              size="sm"
              subtle={true}
              variant={archived ? "warning" : "success"}
            >
              {archived ? "Archived" : "Active"}
            </Badge>
          ),
        },
        { label: "Members", value: String(group.memberCount) },
        { label: "Created", value: formatDateTime(group.createdAt) },
        { label: "Updated", value: formatDateTime(group.updatedAt) },
      ]}
    />
  );
};
