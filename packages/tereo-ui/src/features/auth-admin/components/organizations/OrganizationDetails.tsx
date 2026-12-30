import { useOrganizationContext } from "./OrganizationLayout";
import useDocumentTitle from "@/hooks/useDocumentTitle";
import { formatDateTime } from "@/utils/formatDate";
import { Badge, ListCard } from "@kosmeo-ui/react";

export const OrganizationDetails = () => {
  const organization = useOrganizationContext();
  useDocumentTitle(organization.name);

  return (
    <ListCard
      listTitle="Organization Details"
      items={[
        { label: "ID", value: organization.id },
        { label: "Name", value: organization.name },
        { label: "Slug", value: organization.slug },
        { label: "Code", value: organization.code },
        {
          label: "Default",
          value: organization.isDefault ? "Yes" : "No",
        },
        {
          label: "Status",
          value: (
            <Badge
              size="sm"
              subtle={true}
              variant={organization.isActive ? "success" : "danger"}
            >
              {organization.isActive ? "Active" : "Inactive"}
            </Badge>
          ),
        },
        { label: "Members", value: String(organization.memberCount) },
        {
          label: "Created",
          value: formatDateTime(organization.createdAt),
        },
        {
          label: "Updated",
          value: formatDateTime(organization.updatedAt),
        },
      ]}
    />
  );
};
