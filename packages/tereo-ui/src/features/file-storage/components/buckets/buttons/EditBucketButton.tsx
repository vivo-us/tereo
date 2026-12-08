import { isDeclaredBucket } from "@/features/file-storage/api/buckets/bucketOwnership";
import useUpdateBucket from "@/features/file-storage/api/buckets/useUpdateBucket";
import useBucket from "@/features/file-storage/api/buckets/useBucket";
import "@/features/file-storage/components/buckets/styles.css";
import { faEdit } from "@fortawesome/free-solid-svg-icons";
import { EditFieldset } from "@/components/EditFieldset";
import { useEditVersion } from "@/hooks/useEditVersion";
import useOnChange from "@/hooks/useOnChange";
import { useState } from "react";
import type {
  Bucket,
  RateLimitConfig,
  UpdateBucketInput,
} from "@/features/file-storage/api/buckets/types";
import {
  Button,
  Col,
  IconButton,
  Input,
  Modal,
  Row,
  Select,
  Switch,
  TextArea,
} from "@kosmeo-ui/react";

interface EditBucketButtonProps {
  bucket: Bucket;
  onUpdate: () => void;
}

const DEFAULT_RATE_LIMIT: RateLimitConfig = {
  tokensPerSecond: 100,
  maxTokens: 200,
  requestCost: 1,
};

const EditBucketButton = ({ bucket, onUpdate }: EditBucketButtonProps) => {
  const [show, setShow] = useState(false);
  const { mutate: updateBucket, isPending } = useUpdateBucket();
  // The modal edits the bucket as it was read when it opened, until a conflict.
  const version = useEditVersion(useBucket(bucket.name, show), show);
  const [formData, setFormData] = useState<UpdateBucketInput>({
    description: bucket.description || "",
    policy: bucket.policy,
    versioningEnabled: bucket.versioningEnabled,
    autoThumbnails: bucket.autoThumbnails,
  });
  const [hasRateLimit, setHasRateLimit] = useState(!!bucket.rateLimitConfig);
  const [rateLimit, setRateLimit] = useState<RateLimitConfig>(
    bucket.rateLimitConfig ?? DEFAULT_RATE_LIMIT
  );

  const edited = version.data;
  useOnChange([edited], () => {
    if (edited) {
      setFormData({
        description: edited.description || "",
        policy: edited.policy,
        versioningEnabled: edited.versioningEnabled,
        autoThumbnails: edited.autoThumbnails,
      });
      setHasRateLimit(!!edited.rateLimitConfig);
      setRateLimit(edited.rateLimitConfig ?? DEFAULT_RATE_LIMIT);
    }
  });

  const handleSubmit = () => {
    if (!edited) return;
    // Core refuses any description sent for a declared bucket unless it
    // equals the stored one, and an absent description is stored as null.
    const { description, ...rest } = formData;
    const data: UpdateBucketInput = {
      ...rest,
      rateLimitConfig: hasRateLimit ? rateLimit : null,
    };
    if (description !== (edited.description || "")) {
      data.description = description;
    }
    updateBucket(
      { bucketName: bucket.name, etag: version.etag, data },
      {
        onSuccess: () => {
          setShow(false);
          onUpdate();
        },
        onError: version.onError,
      }
    );
  };

  return (
    <>
      <IconButton
        icon={faEdit}
        title="Edit"
        aria-label="Edit"
        onClick={() => setShow(true)}
        variant="primary"
        size="sm"
      />

      <Modal
        show={show}
        onClose={() => setShow(false)}
        title={`Edit Bucket: ${bucket.name}`}
        footerButtons={[
          <Button
            key="save"
            onClick={handleSubmit}
            isLoading={isPending}
            disabled={isPending || !version.ready}
          >
            Save
          </Button>,
          <Button
            key="cancel"
            variant="secondary"
            onClick={() => setShow(false)}
            disabled={isPending}
          >
            Cancel
          </Button>,
        ]}
      >
        <EditFieldset ready={version.ready}>
          <Col>
            <Input label="Bucket Name" value={bucket.name} disabled />
            <TextArea
              label={
                isDeclaredBucket(bucket)
                  ? "Description (set by the declaring service)"
                  : "Description"
              }
              value={formData.description || ""}
              onChange={(e) =>
                setFormData({ ...formData, description: e.target.value })
              }
              placeholder="Optional description"
              rows={3}
              disabled={isDeclaredBucket(bucket)}
            />
            <Select
              label="Policy"
              value={formData.policy}
              onChange={(value) =>
                setFormData({
                  ...formData,
                  policy: value as "public" | "private",
                })
              }
              options={[
                { value: "private", label: "Private" },
                { value: "public", label: "Public" },
              ]}
            />
            <Switch
              checked={formData.versioningEnabled ?? false}
              onChange={(e) =>
                setFormData({
                  ...formData,
                  versioningEnabled: e.target.checked,
                })
              }
              label="Versioning enabled"
            />
            <Switch
              checked={formData.autoThumbnails ?? false}
              onChange={(e) =>
                setFormData({ ...formData, autoThumbnails: e.target.checked })
              }
              label="Auto-generate image thumbnails"
            />
            <Switch
              checked={hasRateLimit}
              onChange={(e) => setHasRateLimit(e.target.checked)}
              label="Per-bucket rate limit"
            />
            {hasRateLimit && (
              <Row>
                <Input
                  label="Tokens per second"
                  type="number"
                  min={1}
                  value={String(rateLimit.tokensPerSecond)}
                  onChange={(e) =>
                    setRateLimit({
                      ...rateLimit,
                      tokensPerSecond: Number(e.target.value) || 0,
                    })
                  }
                />
                <Input
                  label="Burst (max tokens)"
                  type="number"
                  min={1}
                  value={String(rateLimit.maxTokens)}
                  onChange={(e) =>
                    setRateLimit({
                      ...rateLimit,
                      maxTokens: Number(e.target.value) || 0,
                    })
                  }
                />
                <Input
                  label="Tokens per request"
                  type="number"
                  min={1}
                  value={String(rateLimit.requestCost)}
                  onChange={(e) =>
                    setRateLimit({
                      ...rateLimit,
                      requestCost: Number(e.target.value) || 1,
                    })
                  }
                />
              </Row>
            )}
          </Col>
        </EditFieldset>
      </Modal>
    </>
  );
};

export default EditBucketButton;
