import useUpdateIntegration from "@/features/integrations/api/useUpdateIntegration";
import useIntegration from "@/features/integrations/api/useIntegration";
import type { Integration } from "@/features/integrations/api/types";
import { Button, Form, Input, Modal } from "@kosmeo-ui/react";
import { EditFieldset } from "@/components/EditFieldset";
import { useEditVersion } from "@/hooks/useEditVersion";
import useOnChange from "@/hooks/useOnChange";
import { useState } from "react";
import { toast } from "react-toastify";

const FORM_ID = "rename-integration-form";

/** Only the display name changes; the slug and organization are fixed. */
const RenameIntegrationButton = ({
  integration,
}: {
  integration: Integration;
}) => {
  const [show, setShow] = useState(false);
  const [name, setName] = useState(integration.name);
  const updateMutation = useUpdateIntegration();
  // The name as read when the modal opened, until a conflict reloads it.
  const version = useEditVersion(useIntegration(integration.id, show), show);
  const edited = version.data;
  useOnChange([edited], () => {
    if (edited) setName(edited.name);
  });

  const open = () => {
    setName(integration.name);
    setShow(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!edited) return;
    if (trimmed === edited.name) {
      setShow(false);
      return;
    }
    updateMutation.mutate(
      { id: integration.id, etag: version.etag, data: { name: trimmed } },
      {
        onSuccess: () => {
          toast.success("Integration renamed");
          setShow(false);
        },
        onError: version.onError,
      }
    );
  };

  return (
    <>
      <Button variant="secondary" size="sm" onClick={open}>
        Rename
      </Button>
      <Modal
        show={show}
        onClose={() => setShow(false)}
        title="Rename Integration"
        size="sm"
        footerButtons={[
          <Button
            key="cancel"
            variant="secondary"
            onClick={() => setShow(false)}
          >
            Cancel
          </Button>,
          <Button
            key="submit"
            type="submit"
            form={FORM_ID}
            isLoading={updateMutation.isPending}
            disabled={!version.ready}
          >
            Save
          </Button>,
        ]}
      >
        <Form id={FORM_ID} onSubmit={handleSubmit}>
          <EditFieldset ready={version.ready}>
            <Input
              label="Name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              helperText="The slug stays as it is."
              required
              autoFocus
            />
          </EditFieldset>
        </Form>
      </Modal>
    </>
  );
};

export default RenameIntegrationButton;
