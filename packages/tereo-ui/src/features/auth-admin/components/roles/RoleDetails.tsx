import { Badge, Col, ListCard, Row, TagCard } from "@kosmeo-ui/react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faLock } from "@fortawesome/free-solid-svg-icons";
import useDocumentTitle from "@/hooks/useDocumentTitle";
import { formatDateTime } from "@/utils/formatDate";
import { useRoleContext } from "./RoleLayout";
import { Link } from "react-router";

export const RoleDetails = () => {
  const role = useRoleContext();
  useDocumentTitle(role.displayName || role.name);

  return (
    <Row>
      <Col>
        <ListCard
          listTitle="Role Details"
          items={[
            { label: "Name", value: role.name },
            { label: "Display Name", value: role.displayName },
            { label: "Description", value: role.description || "-" },
            {
              label: "Type",
              value: role.isSystem ? (
                <span>
                  <FontAwesomeIcon icon={faLock} /> System — declared by{" "}
                  {role.service ? (
                    <Link
                      to={`/services/${role.service.id}`}
                      className="k-link"
                    >
                      {role.service.name}
                    </Link>
                  ) : (
                    role.serviceId
                  )}
                </span>
              ) : (
                "Custom"
              ),
            },
            ...(role.retiredAt
              ? [
                  {
                    label: "Retired",
                    value: formatDateTime(role.retiredAt),
                  },
                ]
              : []),
            {
              label: "Status",
              value: (
                <Badge
                  size="sm"
                  subtle={true}
                  variant={role.isActive ? "success" : "danger"}
                >
                  {role.isActive ? "Active" : "Inactive"}
                </Badge>
              ),
            },
            {
              label: "Requires 2FA",
              value: role.requires2fa ? (
                <Badge variant="primary" pill>
                  Yes
                </Badge>
              ) : (
                "No"
              ),
            },
            ...(role.isSystem
              ? []
              : [
                  {
                    label: "Guest-assignable",
                    value: role.guestAssignable ? "Yes" : "No",
                  },
                ]),
            {
              label: "Created",
              value: formatDateTime(role.createdAt),
            },
            {
              label: "Updated",
              value: formatDateTime(role.updatedAt),
            },
          ]}
        />
      </Col>
      <Col>
        <TagCard
          title={`Permissions (${role.permissions?.length || 0})`}
          emptyText="No permissions assigned"
          tags={
            role.permissions?.map((p) =>
              p.retired ? `${p.displayName} (retired)` : p.displayName
            ) || []
          }
          color="secondary"
        />
      </Col>
    </Row>
  );
};
