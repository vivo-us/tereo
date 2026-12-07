import { Badge, TableCellButton, TableCellLink } from "@kosmeo-ui/react";
import type { AuditLogEntry } from "@/features/audit-log/types";
import { formatTimestamp } from "@/utils/formatDate";
import type { TableColumn } from "@kosmeo-ui/react";
import type { To } from "react-router";
import type { ReactNode } from "react";
import { Link } from "react-router";
import {
  actionVariant,
  formatEntityType,
  formatOrganization,
  formatUser,
} from "@/features/audit-log/utils/format";

// The timestamp is the cell that opens the entry, so a keyboard reaches it.
const timestamp = (
  opener: (entry: AuditLogEntry, label: ReactNode) => ReactNode
): TableColumn<AuditLogEntry> => ({
  title: "Timestamp",
  dataKey: "createdAt",
  width: "11rem",
  cellElement: (entry) =>
    opener(
      entry,
      <span className="t-nowrap" title={entry.createdAt}>
        {formatTimestamp(entry.createdAt)}
      </span>
    ),
});

const action: TableColumn<AuditLogEntry> = {
  title: "Action",
  dataKey: "action",
  width: "7rem",
  align: "center",
  cellElement: (entry) => (
    <Badge variant={actionVariant(entry.action)}>{entry.action}</Badge>
  ),
};

const user: TableColumn<AuditLogEntry> = {
  title: "User",
  dataKey: "userId",
  width: "16rem",
  cellElement: (entry) => (
    <span
      className="t-truncate"
      title={`${entry.user.email} (${entry.userId})`}
    >
      {formatUser(entry.user)}
    </span>
  ),
};

const organization: TableColumn<AuditLogEntry> = {
  title: "Organization",
  dataKey: "organizationId",
  width: "12rem",
  cellElement: (entry) => (
    <span className="t-truncate" title={entry.organizationId ?? undefined}>
      {formatOrganization(entry)}
    </span>
  ),
};

const source: TableColumn<AuditLogEntry> = {
  title: "Source",
  dataKey: "source",
  width: "10rem",
};

const entityType: TableColumn<AuditLogEntry> = {
  title: "Entity Type",
  dataKey: "entityType",
  width: "11rem",
  cellElement: (entry) => formatEntityType(entry.entityType),
};

const entity: TableColumn<AuditLogEntry> = {
  title: "Entity",
  dataKey: "entityName",
  cellElement: (entry) =>
    entry.entityName ? (
      <span className="t-truncate t-truncate-wide" title={entry.entityId}>
        {entry.entityName}
      </span>
    ) : (
      <span className="t-truncate t-truncate-wide" title={entry.entityId}>
        {entry.entityId}
      </span>
    ),
};

const changedFields: TableColumn<AuditLogEntry> = {
  title: "Changed Fields",
  dataKey: "changes",
  cellElement: (entry) => {
    const fields = Object.keys(entry.changes ?? {});
    return fields.length > 0 ? fields.join(", ") : "-";
  },
};

/** Columns for the full audit log; `entryLink` is where an entry's detail opens. */
export const auditLogColumns = (
  entryLink: (entry: AuditLogEntry) => To
): TableColumn<AuditLogEntry>[] => [
  timestamp((entry, label) => (
    <TableCellLink as={Link} to={entryLink(entry)}>
      {label}
    </TableCellLink>
  )),
  action,
  source,
  entityType,
  entity,
  user,
];

/** The full audit log for tereo.audit.admin, who can read across organizations. */
export const adminAuditLogColumns = (
  entryLink: (entry: AuditLogEntry) => To
): TableColumn<AuditLogEntry>[] => [
  ...auditLogColumns(entryLink),
  organization,
];

/** Columns for one entity's history — the entity itself is fixed. */
export const entityHistoryColumns = (
  onOpen: (entry: AuditLogEntry) => void
): TableColumn<AuditLogEntry>[] => [
  timestamp((entry, label) => (
    <TableCellButton onClick={() => onOpen(entry)}>{label}</TableCellButton>
  )),
  action,
  user,
  source,
  changedFields,
];
