import useUpdateService from "@/features/services/api/useUpdateService";
import { Button, Form, Input, Modal } from "@kosmeo-ui/react";
import type { Service } from "@/features/services/api/types";
import useService from "@/features/services/api/useService";
import { EditFieldset } from "@/components/EditFieldset";
import { useEditVersion } from "@/hooks/useEditVersion";
import useOnChange from "@/hooks/useOnChange";
import { toast } from "react-toastify";
import { useState } from "react";

const FORM_ID = "rename-service-form";

/** Only the display name changes; slug and namespace are fixed. */
const RenameServiceButton = ({ service }: { service: Service }) => {
  const [show, setShow] = useState(false);
  const [name, setName] = useState(service.name);
  const updateMutation = useUpdateService();
  // The name as read when the modal opened, until a conflict reloads it.
  const version = useEditVersion(useService(service.id, show), show);
  const edited = version.data;
  useOnChange([edited], () => {
    if (edited) setName(edited.name);
  });

  const open = () => {
    setName(service.name);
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
      { id: service.id, etag: version.etag, data: { name: trimmed } },
      {
        onSuccess: () => {
          toast.success("Service renamed");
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
        title="Rename Service"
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
              helperText="The slug and namespace stay as they are."
              required
              autoFocus
            />
          </EditFieldset>
        </Form>
      </Modal>
    </>
  );
};

export default RenameServiceButton;
