import useCreateOrganizationInvite from "@/features/auth-admin/api/organization-invites/useCreateOrganizationInvite";
import type { CreatedOrganizationInvite } from "@/features/auth-admin/api/organization-invites/types";
import { errorCodeOf, errorDescriptionOf } from "@/utils/apiErrors";
import type { MemberRole } from "@/lib/types/organization";
import { formatDateTime } from "@/utils/formatDate";
import { useState } from "react";
import {
  Button,
  Col,
  FormError,
  Input,
  Modal,
  SecretDisplay,
  Select,
} from "@kosmeo-ui/react";

const ROLE_LABELS: Record<MemberRole, string> = {
  owner: "Owner",
  admin: "Admin",
  member: "Member",
};

interface InviteMemberModalProps {
  orgId: string;
  /** The roles the caller may invite at, in the order shown. */
  roles: MemberRole[];
  show: boolean;
  onClose: () => void;
}

const errorMessage = (error: unknown): string =>
  errorCodeOf(error) === "already_member"
    ? "That person is already a member."
    : errorDescriptionOf(error, "Failed to send the invite");

const InviteMemberModal = ({
  orgId,
  roles,
  show,
  onClose,
}: InviteMemberModalProps) => {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<MemberRole | null>(null);
  const [result, setResult] = useState<CreatedOrganizationInvite | null>(null);
  const create = useCreateOrganizationInvite(orgId);

  // The lowest role offered until one is picked.
  const chosen = role && roles.includes(role) ? role : roles[roles.length - 1];

  const close = () => {
    setEmail("");
    setRole(null);
    setResult(null);
    create.reset();
    onClose();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    create.mutate(
      { email: email.trim(), role: chosen },
      { onSuccess: setResult }
    );
  };

  if (result) {
    return (
      <Modal
        show={show}
        onClose={close}
        dismissible={!result.link}
        title={result.link ? "Invite created" : "Invite sent"}
        footerButtons={[
          <Button key="done" onClick={close}>
            Done
          </Button>,
        ]}
      >
        <Col>
          {result.link ? (
            <>
              <p>
                Email is not set up, so the invite was not sent. Give{" "}
                {result.email} this link yourself; it is shown only now and
                works until {formatDateTime(result.expiresAt)}.
              </p>
              <SecretDisplay value={result.link} />
            </>
          ) : (
            <p>
              An invite was sent to {result.email}. It works until{" "}
              {formatDateTime(result.expiresAt)}.
            </p>
          )}
        </Col>
      </Modal>
    );
  }

  return (
    <Modal
      show={show}
      onClose={close}
      // Closing mid-request would drop its result, and with it the link.
      dismissible={!create.isPending}
      title="Invite"
      footerButtons={[
        <Button
          key="send"
          type="submit"
          form="invite-member-form"
          isLoading={create.isPending}
        >
          Send invite
        </Button>,
        <Button
          key="cancel"
          variant="secondary"
          onClick={close}
          disabled={create.isPending}
        >
          Cancel
        </Button>,
      ]}
    >
      <form id="invite-member-form" onSubmit={handleSubmit}>
        <Col size="md">
          {create.isError && (
            <FormError>{errorMessage(create.error)}</FormError>
          )}
          <Input
            label="Email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          <Select
            label="Role"
            value={chosen}
            options={roles.map((r) => ({ value: r, label: ROLE_LABELS[r] }))}
            onChange={(value) => setRole(value as MemberRole)}
          />
        </Col>
      </form>
    </Modal>
  );
};

export default InviteMemberModal;
