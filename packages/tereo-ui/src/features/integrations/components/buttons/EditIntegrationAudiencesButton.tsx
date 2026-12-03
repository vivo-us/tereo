import useSetIntegrationAudiences from "@/features/integrations/api/useSetIntegrationAudiences";
import useIntegration from "@/features/integrations/api/useIntegration";
import type { Integration } from "@/features/integrations/api/types";
import { EditFieldset } from "@/components/EditFieldset";
import { useEditVersion } from "@/hooks/useEditVersion";
import { CORE_SERVICE_ID } from "@/lib/coreService";
import useServices from "@/hooks/useServices";
import { isConflict } from "@/lib/etag";
import { useState } from "react";
import {
  Button,
  CheckboxGroup,
  Col,
  EmptyState,
  Modal,
  Spinner,
} from "@kosmeo-ui/react";

/** Audiences are services other than core; an integration cannot be one. */
const EditIntegrationAudiencesButton = ({
  integration,
}: {
  integration: Integration;
}) => {
  const [show, setShow] = useState(false);
  const [selected, setSelected] = useState<string[] | null>(null);
  const { data: services, isLoading } = useServices();
  const { mutate, isPending } = useSetIntegrationAudiences();
  // The audiences as read when the modal opened, until a conflict reloads
  // them and drops the unsaved choice.
  const version = useEditVersion(useIntegration(integration.id, show), show);
  const edited = version.data ?? integration;

  const options = (services ?? []).filter((s) => s.id !== CORE_SERVICE_ID);
  const values = selected ?? edited.audience;

  const handleClose = () => {
    setShow(false);
    setSelected(null);
  };

  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setShow(true)}>
        Edit Audiences
      </Button>
      <Modal
        show={show}
        onClose={handleClose}
        title="Integration Audiences"
        footerButtons={[
          <Button
            key="cancel"
            variant="secondary"
            onClick={handleClose}
            disabled={isPending}
          >
            Cancel
          </Button>,
          <Button
            key="save"
            isLoading={isPending}
            disabled={isPending || isLoading || !version.ready}
            onClick={() =>
              mutate(
                { id: integration.id, etag: version.etag, slugs: values },
                {
                  onSuccess: handleClose,
                  onError: (error) => {
                    if (isConflict(error)) setSelected(null);
                    version.onError(error);
                  },
                }
              )
            }
          >
            Save Audiences
          </Button>,
        ]}
      >
        <Col size="md">
          <p>
            The services <strong>{integration.name}</strong>&apos;s tokens may
            call.
          </p>
          {isLoading ? (
            <Spinner size="md" />
          ) : options.length === 0 ? (
            <EmptyState>No services to choose from</EmptyState>
          ) : (
            <EditFieldset ready={version.ready}>
              <CheckboxGroup
                name={`integration-audiences-${integration.id}`}
                options={options.map((s) => ({
                  value: s.slug,
                  label: `${s.name} (${s.slug})`,
                }))}
                values={values}
                onChange={setSelected}
              />
            </EditFieldset>
          )}
        </Col>
      </Modal>
    </>
  );
};

export default EditIntegrationAudiencesButton;
