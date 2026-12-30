import useClient from "@/features/auth-admin/api/oauth-clients/useClient";
import { CORE_LOGIN_CLIENT_ID } from "@/features/auth-admin/constants";
import RegenerateSecretButton from "./buttons/RegenerateSecretButton";
import { faLock, faUnlock } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { ProvisionedBadge } from "@/components/ProvisionedBadge";
import DeleteClientButton from "./buttons/DeleteClientButton";
import EditClientButton from "./buttons/EditClientButton";
import useDocumentTitle from "@/hooks/useDocumentTitle";
import { useNavigate, useParams } from "react-router";
import { PageHeader } from "@/components/PageHeader";
import { formatDateTime } from "@/utils/formatDate";
import { useAuth } from "@/lib/auth";
import "./styles.css";
import {
  Button,
  Card,
  Centered,
  Col,
  EmptyState,
  ListCard,
  Page,
  Row,
  Spinner,
  TagCard,
} from "@kosmeo-ui/react";

export const ClientDetail = () => {
  const { clientId } = useParams<{ clientId: string }>();
  const navigate = useNavigate();
  const { data: client, isLoading } = useClient(clientId ?? "");
  const { hasPermission, user } = useAuth();

  useDocumentTitle(client?.name);

  if (isLoading) {
    return (
      <Page padded fillHeight>
        <Centered>
          <Spinner size="lg" />
        </Centered>
      </Page>
    );
  }

  if (!client) {
    return (
      <Page padded fillHeight>
        <EmptyState layout="block">Client not found</EmptyState>
      </Page>
    );
  }

  // Core lets a client's owner, or a tereo.clients.admin holder, change it.
  const canManage =
    client.ownerId === user?.sub || hasPermission("tereo.clients.admin");

  return (
    <Page padded fillHeight>
      <PageHeader
        title={client.name}
        subtitle={`${client.clientType} client`}
        badges={client.provisioned ? <ProvisionedBadge /> : undefined}
        actions={[
          ...(hasPermission("tereo.branding.read")
            ? [
                <Button
                  key="branding"
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    navigate(`/auth-admin/branding/clients/${client.id}`)
                  }
                >
                  Branding
                </Button>,
              ]
            : []),
          ...(client.service || client.provisioned || !canManage
            ? []
            : [
                ...(hasPermission("tereo.clients.write")
                  ? [
                      <EditClientButton key="edit" client={client} />,
                      <RegenerateSecretButton
                        key="regenerate"
                        client={client}
                      />,
                    ]
                  : []),
                ...(hasPermission("tereo.clients.delete")
                  ? [<DeleteClientButton key="delete" client={client} />]
                  : []),
              ]),
        ]}
      />
      <Row>
        <Col>
          <ListCard
            listTitle="Client Details"
            items={[
              {
                label: "Client ID",
                value: <span className="k-mono">{client.clientId}</span>,
              },
              { label: "Name", value: client.name },
              ...(client.service
                ? [
                    {
                      label: "Service",
                      value: `${client.service.name} (managed under Services)`,
                    },
                  ]
                : []),
              {
                label: "Type",
                value: (
                  <span className="t-client-type-header">
                    <FontAwesomeIcon
                      icon={
                        client.clientType === "confidential" ? faLock : faUnlock
                      }
                    />
                    {client.clientType}
                  </span>
                ),
              },
              ...(client.owner
                ? [
                    {
                      label: "Owner",
                      value: (
                        <span>
                          {client.owner.name || client.owner.email}
                          {client.owner.name && (
                            <span className="k-mono k-muted-text t-owner-email">
                              ({client.owner.email})
                            </span>
                          )}
                        </span>
                      ),
                    },
                  ]
                : []),
              ...(client.clientId === CORE_LOGIN_CLIENT_ID
                ? []
                : [
                    {
                      label: "User approval",
                      value: client.consentRequired ? "Asked" : "Not asked",
                    },
                  ]),
              {
                label: "Live updates",
                value: client.liveEvents ? "On" : "Off",
              },
              {
                label: "Wildcard redirect URIs",
                value: client.wildcardRedirectUris ? "Allowed" : "Not allowed",
              },
              {
                label: "Created",
                value: formatDateTime(client.createdAt),
              },
              {
                label: "Updated",
                value: formatDateTime(client.updatedAt),
              },
            ]}
          />
          <TagCard
            title="Grant Types"
            emptyText="No Grant Types"
            tags={client.grantTypes.map((g) => g)}
            color="secondary"
          />
        </Col>
        <Col>
          {client.serviceAccountUser && (
            <ListCard
              listTitle="Service Account"
              items={[
                {
                  label: "Name",
                  value: client.serviceAccountUser.name || "N/A",
                },
                {
                  label: "Email",
                  value: (
                    <span className="k-mono">
                      {client.serviceAccountUser.email}
                    </span>
                  ),
                },
                {
                  label: "User ID",
                  value: client.serviceAccountUser.id,
                },
              ]}
            />
          )}
          <Card>
            <h3>Redirect URIs</h3>
            {client.redirectUris.length ? (
              <ul className="t-uri-list">
                {client.redirectUris.map((uri, i) => (
                  <li key={i} className="k-mono">
                    {uri}
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState>No redirect URIs configured</EmptyState>
            )}
          </Card>
          {client.postLogoutRedirectUris.length > 0 && (
            <Card>
              <h3>Post-Logout Redirect URIs</h3>
              <ul className="t-uri-list">
                {client.postLogoutRedirectUris.map((uri, i) => (
                  <li key={i} className="k-mono">
                    {uri}
                  </li>
                ))}
              </ul>
            </Card>
          )}
          <TagCard
            title="Scopes"
            tags={client.scopes.map((s) => s)}
            emptyText="No scopes configured"
            color="secondary"
          />
          {client.trustedCoreScopes.length > 0 && (
            <TagCard
              title="Trusted core scopes"
              tags={client.trustedCoreScopes}
              emptyText="None"
              color="secondary"
            />
          )}
          {client.audience.length > 0 && (
            <Card>
              <h3>Audience</h3>
              <ul className="t-uri-list">
                {client.audience.map((aud, i) => (
                  <li key={i} className="k-mono">
                    {aud}
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </Col>
      </Row>
    </Page>
  );
};
