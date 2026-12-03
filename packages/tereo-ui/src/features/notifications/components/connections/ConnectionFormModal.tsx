import useCreateConnection from "@/features/notifications/api/connections/useCreateConnection";
import useUpdateConnection from "@/features/notifications/api/connections/useUpdateConnection";
import useConnection from "@/features/notifications/api/connections/useConnection";
import type { NotificationConnection } from "@/features/notifications/api/types";
import useChannels from "@/features/notifications/api/connections/useChannels";
import type { CoreError } from "@/features/notifications/api/errorMessage";
import { issuesOf } from "@/features/notifications/api/errorMessage";
import type { ConnectionFormValues } from "./EmailConnectionForm";
import { Alert, Button, Modal, Spinner } from "@kosmeo-ui/react";
import { EmailConnectionForm } from "./EmailConnectionForm";
import { useEditVersion } from "@/hooks/useEditVersion";
import { errorDescriptionOf } from "@/utils/apiErrors";
import { isConflict } from "@/lib/etag";

interface ConnectionFormModalProps {
  show: boolean;
  /** Absent to create. */
  connection?: NotificationConnection;
  onClose: () => void;
}

const FORM_ID = "notification-connection-form";

const enumOf = (schema: Record<string, unknown> | undefined, key: string) => {
  const props = schema?.properties as
    Record<string, { enum?: unknown }> | undefined;
  const values = props?.[key]?.enum;
  return Array.isArray(values) ? (values as string[]) : undefined;
};

/** Email is the only channel with a form; a new channel adds its own beside it. */
export const ConnectionFormModal = ({
  show,
  connection,
  onClose,
}: ConnectionFormModalProps) => {
  const create = useCreateConnection();
  const update = useUpdateConnection();
  const { data: channels } = useChannels();
  const mutation = connection ? update : create;
  // Editing: the list's row has no ETag, so the form edits the connection as
  // read when the modal opened, until a conflict.
  const editing = !!connection;
  const version = useEditVersion(
    useConnection(connection?.id, show && editing),
    show && editing
  );
  const ready = !editing || !!version.data;

  const settingsSchema = channels?.find(
    (c) => c.channel === "email"
  )?.settingsSchema;

  const close = () => {
    create.reset();
    update.reset();
    onClose();
  };

  const submit = (values: ConnectionFormValues) => {
    const { slug, secrets, ...rest } = values;
    if (connection) {
      update.mutate(
        { id: connection.id, etag: version.etag, data: { ...rest, secrets } },
        { onSuccess: close, onError: version.onError }
      );
    } else {
      create.mutate(
        {
          channel: "email",
          slug: slug ?? "",
          ...rest,
          ...(secrets && { secrets }),
        },
        { onSuccess: close }
      );
    }
  };

  return (
    <Modal
      show={show}
      onClose={close}
      title={
        connection ? `Edit ${connection.displayName}` : "New email connection"
      }
      size="lg"
      footerButtons={[
        <Button key="cancel" variant="secondary" onClick={close}>
          Cancel
        </Button>,
        <Button
          key="save"
          type="submit"
          form={FORM_ID}
          isLoading={mutation.isPending}
          disabled={!ready}
        >
          {connection ? "Save" : "Create connection"}
        </Button>,
      ]}
    >
      {connection && connection.channel !== "email" ? (
        <Alert variant="warning">
          The admin UI has no form for the {connection.channel} channel yet.
        </Alert>
      ) : (
        // Remounts per opening so a cancelled draft doesn't linger, and per
        // reloaded version after a conflict.
        show &&
        (ready ? (
          <>
            {isConflict(update.error) && (
              <Alert variant="warning">
                {errorDescriptionOf(update.error, "")}
              </Alert>
            )}
            <EmailConnectionForm
              key={version.key}
              formId={FORM_ID}
              connection={version.data}
              onSubmit={submit}
              issues={issuesOf(mutation.error as CoreError | null)}
              securityOptions={enumOf(settingsSchema, "security")}
            />
          </>
        ) : (
          <Spinner size="md" />
        ))
      )}
    </Modal>
  );
};
