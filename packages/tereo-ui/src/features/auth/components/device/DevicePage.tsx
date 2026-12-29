import { OrganizationMemberPicker } from "@/components/OrganizationMemberPicker";
import type { DeviceApproval, OwnerChoice } from "./approval";
import { deviceOwnerLabel } from "@/lib/types/device";
import { PageHeader } from "@/components/PageHeader";
import { useEffect, useRef, useState } from "react";
import { formatDateTime } from "@/utils/formatDate";
import type { CoreError } from "@/utils/apiErrors";
import { useSearchParams } from "react-router";
import { useAuth } from "@/lib/auth";
import "./styles.css";
import {
  normalizeUserCode,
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
  useDebouncedValue,
} from "@kosmeo-ui/react";
import {
  approvalErrorMessage,
  approveBody,
  enrollableOrganizations,
  formatUserCodeInput,
  isCompleteUserCode,
  ownerChoices,
} from "./approval";

type Decision = "approved" | "denied";

const messageOf = (error: unknown): string => {
  const response = (error as CoreError).response;
  const retryAfter = Number(response?.headers?.["retry-after"]);
  return approvalErrorMessage({
    status: response?.status,
    code: response?.data?.error,
    description: response?.data?.error_description,
    retryAfterSeconds: Number.isFinite(retryAfter) ? retryAfter : undefined,
  });
};

const useSecondsLeft = (until: string): number => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return Math.max(0, Math.floor((Date.parse(until) - now) / 1000));
};

const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

const CodeEntry = ({
  initial,
  error,
  onTryAnother,
}: {
  initial: string;
  error?: string;
  onTryAnother?: () => void;
}) => {
  const [, setParams] = useSearchParams();
  const [code, setCode] = useState(() => formatUserCodeInput(initial));
  const input = useRef<HTMLInputElement>(null);

  // Input has no props for these; phones would otherwise lower-case and autocorrect the code.
  useEffect(() => {
    input.current?.setAttribute("autocapitalize", "characters");
    input.current?.setAttribute("spellcheck", "false");
  }, []);

  return (
    <Card>
      <Form
        onSubmit={(e) => {
          e.preventDefault();
          if (isCompleteUserCode(code)) setParams({ user_code: code });
        }}
      >
        <Col>
          {error && <Alert variant="danger">{error}</Alert>}
          <p>Enter the code shown on the device you are connecting.</p>
          <Input
            ref={input}
            label="Code"
            value={code}
            onChange={(e) => setCode(formatUserCodeInput(e.target.value))}
            placeholder="XXXX-XXXX"
            maxLength={9}
            autoComplete="off"
            autoFocus
            required
          />
          <Row>
            <Button type="submit" disabled={!isCompleteUserCode(code)}>
              Continue
            </Button>
            {error && onTryAnother && (
              <Button variant="secondary" onClick={onTryAnother}>
                Try another code
              </Button>
            )}
          </Row>
        </Col>
      </Form>
    </Card>
  );
};

const ownerLabel = (choice: OwnerChoice, organizationName = "") =>
  choice === "self"
    ? "Me"
    : choice === "member"
      ? "Another member of the organization"
      : `The organization (${organizationName})`;

const ApprovalForm = ({
  approval,
  onDecided,
  onTryAnother,
  search,
  onSearch,
}: {
  approval: DeviceApproval;
  onDecided: (decision: Decision) => void;
  onTryAnother: () => void;
  search: string;
  onSearch: (search: string) => void;
}) => {
  const { user } = useAuth();
  const selfId = user?.sub;
  const decide = useDecideDeviceApproval(approval.userCode);
  const organizations = enrollableOrganizations(approval);
  const { reenrolment, service } = approval;
  const secondsLeft = useSecondsLeft(approval.expiresAt);
  const expired = secondsLeft === 0;
  const others = approval.otherPendingRequests;

  const [organizationId, setOrganizationId] = useState<string | undefined>(
    organizations.length === 1 ? organizations[0].id : undefined
  );
  const organization = organizations.find((o) => o.id === organizationId);
  const choices = ownerChoices(approval, organization);
  const [picked, setPicked] = useState<OwnerChoice | undefined>();
  const choice = picked && choices.includes(picked) ? picked : choices[0];
  const [memberId, setMemberId] = useState<string | undefined>();

  const body = approveBody({
    approval,
    organizationId,
    choice,
    memberId,
    selfId,
  });
  const cannotEnroll = !reenrolment && organizations.length === 0;
  const where = reenrolment
    ? reenrolment.organization.name
    : (organization?.name ?? "the organization you choose below");

  const submit = (
    decision: { approve: NonNullable<typeof body> } | { deny: true }
  ) => decide.mutate(decision, { onSuccess: onDecided });

  return (
    <Col>
      {others > 0 && (
        <Alert
          variant="danger"
          heading="Other requests are waiting for this device"
        >
          {others === 1
            ? "Another request to enroll this device again is waiting right now."
            : `${others} other requests to enroll this device again are waiting right now.`}{" "}
          If you did not start them, someone may be trying to get you to approve
          their device. Approve only if your device shows the code{" "}
          <strong>{approval.userCode}</strong>.
        </Alert>
      )}
      <ListCard
        listTitle={
          reenrolment
            ? `Re-enroll existing device "${reenrolment.name}"`
            : `Connect a device to ${service.name}`
        }
        items={[
          { label: "Code", value: <strong>{approval.userCode}</strong> },
          { label: "App", value: service.name },
          {
            label: "Device name (reported by the device)",
            value: approval.deviceName || "-",
          },
          {
            label: "Description (reported by the device)",
            value: approval.deviceDescription || "-",
          },
          ...(approval.softwareId || approval.softwareVersion
            ? [
                {
                  label: "Software (reported by the device)",
                  value: [approval.softwareId, approval.softwareVersion]
                    .filter(Boolean)
                    .join(" "),
                },
              ]
            : []),
          {
            label: "Requested from",
            value:
              [approval.ipAddress, approval.location]
                .filter(Boolean)
                .join(" · ") || "Unknown",
          },
          { label: "Requested", value: formatDateTime(approval.requestedAt) },
          {
            label: "Code expires",
            value: expired
              ? "Expired"
              : `${formatDateTime(approval.expiresAt)} (in ${clock(secondsLeft)})`,
          },
          {
            label: `What it will be able to do in ${where}`,
            value: approval.roles.length ? (
              <ul className="t-device-roles">
                {approval.roles.map((role) => (
                  <li key={role.name}>
                    <strong>{role.displayName}</strong>
                    {role.permissions.length > 0 &&
                      `: ${role.permissions
                        .map((p) => p.displayName || p.name)
                        .join(", ")}`}
                  </li>
                ))}
              </ul>
            ) : (
              "Nothing yet: it holds no roles there"
            ),
          },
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
            {cannotEnroll ? (
              <Alert variant="warning">
                You may not enroll devices for this app in any organization you
                belong to.
              </Alert>
            ) : (
              <>
                {approval.organizationsHasMore || search ? (
                  <Input
                    label="Find an organization"
                    value={search}
                    onChange={(e) => onSearch(e.target.value)}
                    placeholder="Search by name"
                  />
                ) : null}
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
                      label: ownerLabel(c, organization?.name),
                    }))}
                  />
                )}
                {choice === "member" && organizationId && (
                  <OrganizationMemberPicker
                    organizationId={organizationId}
                    value={memberId}
                    onChange={setMemberId}
                    exclude={selfId ? [selfId] : []}
                  />
                )}
              </>
            )}
          </Col>
        </Card>
      )}
      {expired ? (
        <Alert variant="warning">
          This code has expired. Start again on the device for a new one.
        </Alert>
      ) : (
        <Alert variant="warning" heading="Only approve a request you started">
          Approve only from a device you recognize, right after you asked it to
          connect. Its name and description come from the device itself and are
          not checked.
        </Alert>
      )}
      {decide.isError && (
        <Alert variant="danger">{messageOf(decide.error)}</Alert>
      )}
      <Row>
        <Button
          isLoading={decide.isPending}
          disabled={!body || cannotEnroll || expired}
          onClick={() => body && submit({ approve: body })}
        >
          {`Approve for ${service.name}`}
        </Button>
        <Button
          variant="secondary"
          disabled={decide.isPending || expired}
          onClick={() => submit({ deny: true })}
        >
          Deny
        </Button>
        {expired && (
          <Button variant="secondary" onClick={onTryAnother}>
            Try another code
          </Button>
        )}
      </Row>
    </Col>
  );
};

const DecisionCard = ({
  decision,
  onAnother,
}: {
  decision: Decision;
  onAnother: () => void;
}) => (
  <Card>
    <Col>
      <Alert variant={decision === "approved" ? "success" : "secondary"}>
        {decision === "approved"
          ? "Approved. The device finishes connecting on its own; you can close this page."
          : "Denied. The device was not connected."}
      </Alert>
      <Row>
        <Button variant="secondary" onClick={onAnother}>
          Connect another device
        </Button>
      </Row>
    </Col>
  </Card>
);

/**
 * The device sign-in page (RFC 8628's verification URI): a signed-in user
 * approves or denies a device's request. A code in `?user_code=` fills the
 * request in, but nothing is approved without the click.
 */
export const DevicePage = () => {
  const [params, setParams] = useSearchParams();
  const userCode = params.get("user_code");
  const [search, setSearch] = useState("");
  const approval = useDeviceApproval(userCode, useDebouncedValue(search, 300));
  const [decision, setDecision] = useState<Decision | null>(null);

  // The code the way the device shows it, without adding a history entry.
  useEffect(() => {
    if (!userCode) return;
    const canonical = formatUserCodeInput(userCode);
    if (
      canonical !== userCode &&
      normalizeUserCode(canonical) === normalizeUserCode(userCode)
    ) {
      setParams({ user_code: canonical }, { replace: true });
    }
  }, [userCode, setParams]);

  const clearCode = () => setParams({}, { replace: true });

  return (
    <Page padded>
      <PageHeader title="Connect a device" />
      {decision ? (
        <DecisionCard decision={decision} onAnother={() => setDecision(null)} />
      ) : !userCode ? (
        <CodeEntry initial="" />
      ) : approval.isLoading ? (
        <Centered>
          <Spinner size="lg" />
        </Centered>
      ) : approval.isError ? (
        <CodeEntry
          key={userCode}
          initial={userCode}
          error={messageOf(approval.error)}
          onTryAnother={clearCode}
        />
      ) : approval.data ? (
        <ApprovalForm
          key={approval.data.userCode}
          approval={approval.data}
          search={search}
          onSearch={setSearch}
          onTryAnother={clearCode}
          onDecided={(result) => {
            setDecision(result);
            // A decided code is spent: keep it out of the address bar and history.
            clearCode();
          }}
        />
      ) : null}
    </Page>
  );
};
