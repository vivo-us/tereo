import type { DeviceApproval, OwnerChoice } from "./approval";
import { deviceOwnerLabel } from "@/lib/types/device";
import useLoadMoreList from "@/hooks/useLoadMoreList";
import { PageHeader } from "@/components/PageHeader";
import { formatDateTime } from "@/utils/formatDate";
import type { CoreError } from "@/utils/apiErrors";
import { useSearchParams } from "react-router";
import { useAuth, useAxios } from "@/lib/auth";
import { useState } from "react";
import {
  useDecideDeviceApproval,
  useDeviceApproval,
} from "@/features/auth/api/device/useDeviceApproval";
import {
  Alert,
  Button,
  Card,
  Centered,
  Col,
  Form,
  Input,
  ListCard,
  Page,
  RadioGroup,
  Row,
  Select,
  Spinner,
} from "@kosmeo-ui/react";
import {
  approvalErrorMessage,
  approveBody,
  enrollableOrganizations,
  ownerChoices,
} from "./approval";

const messageOf = (error: unknown): string => {
  const e = error as CoreError;
  return approvalErrorMessage(
    e.response?.status,
    e.response?.data?.error,
    e.response?.data?.error_description
  );
};

const CodeEntry = ({ initial, error }: { initial: string; error?: string }) => {
  const [, setParams] = useSearchParams();
  const [code, setCode] = useState(initial);

  return (
    <Card>
      <Form
        onSubmit={(e) => {
          e.preventDefault();
          setParams({ user_code: code.trim() });
        }}
      >
        <Col>
          {error && <Alert variant="danger">{error}</Alert>}
          <p>Enter the code shown on the device you are connecting.</p>
          <Input
            label="Code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="XXXX-XXXX"
            autoComplete="off"
            autoFocus
            required
          />
          <Button type="submit" disabled={!code.trim()}>
            Continue
          </Button>
        </Col>
      </Form>
    </Card>
  );
};

/** The member picker: the organization's members, a page at a time. */
const useApprovalMembers = (
  organizationId: string | undefined,
  enabled: boolean
) =>
  useLoadMoreList<{ user: { id: string; email: string; name: string | null } }>(
    {
      axios: useAxios("auth"),
      queryKey: ["device-approval", "members", organizationId],
      endpoint: `/v1/admin/organizations/${organizationId}/members`,
      enabled: !!organizationId && enabled,
    }
  );

const ApprovalForm = ({ approval }: { approval: DeviceApproval }) => {
  const { user } = useAuth();
  const selfId = user?.sub;
  const decide = useDecideDeviceApproval(approval.userCode);
  const organizations = enrollableOrganizations(approval);
  const { reenrolment } = approval;

  const [organizationId, setOrganizationId] = useState<string | undefined>(
    organizations.length === 1 ? organizations[0].id : undefined
  );
  const organization = organizations.find((o) => o.id === organizationId);
  const choices = ownerChoices(approval, organization);
  const [picked, setPicked] = useState<OwnerChoice | undefined>();
  const choice = picked && choices.includes(picked) ? picked : choices[0];
  const [memberId, setMemberId] = useState<string | undefined>();
  const members = useApprovalMembers(organizationId, choice === "member");

  const body = approveBody({
    approval,
    organizationId,
    choice,
    memberId,
    selfId,
  });
  const result = decide.data;

  if (result) {
    return (
      <Card>
        <Col>
          <Alert variant={result === "approved" ? "success" : "secondary"}>
            {result === "approved"
              ? "Approved. The device finishes connecting on its own; you can close this page."
              : "Denied. The device was not connected."}
          </Alert>
        </Col>
      </Card>
    );
  }

  const cannotEnrol = !reenrolment && organizations.length === 0;

  return (
    <Col>
      <ListCard
        listTitle={
          reenrolment
            ? `Re-enrol existing device "${reenrolment.name}"`
            : `Connect a device to ${approval.service.name}`
        }
        items={[
          { label: "App", value: approval.service.name },
          {
            label: "Device name (reported by the device)",
            value: approval.deviceName || "-",
          },
          {
            label: "Description (reported by the device)",
            value: approval.deviceDescription || "-",
          },
          {
            label: "Requested from",
            value:
              [approval.ipAddress, approval.location]
                .filter(Boolean)
                .join(" · ") || "Unknown",
          },
          { label: "Requested", value: formatDateTime(approval.requestedAt) },
          { label: "Code expires", value: formatDateTime(approval.expiresAt) },
          ...(reenrolment
            ? [
                { label: "Owner", value: deviceOwnerLabel(reenrolment.owner) },
                {
                  label: "Organization",
                  value: reenrolment.organization.name,
                },
              ]
            : []),
        ]}
      />
      {!reenrolment && (
        <Card>
          <Col>
            {cannotEnrol ? (
              <Alert variant="warning">
                You may not enrol devices for this app in any organization you
                belong to.
              </Alert>
            ) : (
              <>
                <Select
                  label="Organization"
                  placeholder="Choose an organization"
                  value={organizationId}
                  onChange={(id) => {
                    setOrganizationId(id);
                    setMemberId(undefined);
                  }}
                  options={organizations.map((o) => ({
                    value: o.id,
                    label: o.name,
                  }))}
                  required
                />
                {organization && choices.length === 0 && (
                  <Alert variant="warning">
                    This app does not let you own a device in{" "}
                    {organization.name}.
                  </Alert>
                )}
                {choices.length > 0 && (
                  <RadioGroup<OwnerChoice>
                    label="Owner"
                    name="device-owner"
                    value={choice ?? null}
                    onChange={setPicked}
                    options={choices.map((c) => ({
                      value: c,
                      label:
                        c === "self"
                          ? "Me"
                          : c === "member"
                            ? "Another member of the organization"
                            : `The organization (${organization?.name})`,
                    }))}
                  />
                )}
                {choice === "member" && (
                  <Select
                    label="Member"
                    placeholder="Choose a member"
                    value={memberId}
                    onChange={setMemberId}
                    options={members.rows
                      .filter((m) => m.user.id !== selfId)
                      .map((m) => ({
                        value: m.user.id,
                        label: m.user.name
                          ? `${m.user.name} (${m.user.email})`
                          : m.user.email,
                      }))}
                    required
                  />
                )}
              </>
            )}
          </Col>
        </Card>
      )}
      {decide.isError && (
        <Alert variant="danger">{messageOf(decide.error)}</Alert>
      )}
      <Row>
        <Button
          isLoading={decide.isPending}
          disabled={!body || cannotEnrol}
          onClick={() => body && decide.mutate({ approve: body })}
        >
          Approve
        </Button>
        <Button
          variant="secondary"
          disabled={decide.isPending}
          onClick={() => decide.mutate({ deny: true })}
        >
          Deny
        </Button>
      </Row>
      <p className="k-muted-text">
        Only approve a request you started yourself, from a device you
        recognize. The name and description above come from the device.
      </p>
    </Col>
  );
};

/**
 * The device sign-in page (RFC 8628's verification URI): a signed-in user
 * approves or denies a device's request. A code in `?user_code=` fills the
 * request in, but nothing is approved without the click.
 */
export const DevicePage = () => {
  const [params] = useSearchParams();
  const userCode = params.get("user_code");
  const approval = useDeviceApproval(userCode);

  return (
    <Page padded>
      <PageHeader title="Connect a device" />
      {!userCode ? (
        <CodeEntry initial="" />
      ) : approval.isLoading ? (
        <Centered>
          <Spinner size="lg" />
        </Centered>
      ) : approval.isError ? (
        <CodeEntry initial={userCode} error={messageOf(approval.error)} />
      ) : approval.data ? (
        <ApprovalForm key={approval.data.userCode} approval={approval.data} />
      ) : null}
    </Page>
  );
};
