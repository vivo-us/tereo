import useUploadBrandingImage from "@/features/auth-admin/api/branding/useUploadBrandingImage";
import { brandingErrorMessage } from "@/features/auth-admin/api/branding/brandingErrors";
import { brandingImageUrl } from "@/components/branding/urls";
import { faUpload } from "@fortawesome/free-solid-svg-icons";
import { useEffect, useId, useRef, useState } from "react";
import { Button, IconButton } from "@kosmeo-ui/react";
import type {
  BrandingImage,
  BrandingImageSlot,
} from "@/features/auth-admin/api/branding/types";

const ACCEPT: Record<BrandingImageSlot, string> = {
  logo: "image/png,image/jpeg,image/webp,image/svg+xml",
  logoDark: "image/png,image/jpeg,image/webp,image/svg+xml",
  favicon: "image/png,image/svg+xml,image/x-icon,image/vnd.microsoft.icon",
  background: "image/png,image/jpeg,image/webp",
};

interface ImageFieldProps {
  slot: BrandingImageSlot;
  label: string;
  value: BrandingImage | null;
  onChange: (value: BrandingImage | null) => void;
  readOnly: boolean;
  /** Reports an upload starting or ending, so the form is not replaced mid-upload. */
  onPendingChange?: (pending: boolean) => void;
}

export const ImageField = ({
  slot,
  label,
  value,
  onChange,
  readOnly,
  onPendingChange,
}: ImageFieldProps) => {
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const upload = useUploadBrandingImage();
  const [error, setError] = useState<string | null>(null);

  const pending = upload.isPending;
  const wasPending = useRef(false);
  useEffect(() => {
    if (pending === wasPending.current) return;
    wasPending.current = pending;
    onPendingChange?.(pending);
  }, [pending, onPendingChange]);

  const src = brandingImageUrl(value?.url);

  const pick = (file: File | undefined) => {
    if (!file) return;
    setError(null);
    upload.mutate(
      { slot, file },
      {
        onSuccess: onChange,
        onError: (e) =>
          setError(brandingErrorMessage(e, "Could not upload the image")),
      }
    );
  };

  return (
    <div className="t-image-field">
      <label htmlFor={id}>{label}</label>
      {src && <img src={src} alt={`${label} preview`} />}
      {!readOnly && (
        // Not kosmeo's FileUpload/FileDropZone: they keep a picked-file list or take
        // no disabled/id, but this uploads at once and is labelled by the field.
        // The input stays for the label and for assistive tech; the button,
        // styled as in the upload dialog, opens it.
        <input
          ref={inputRef}
          id={id}
          type="file"
          className="k-sr-only"
          tabIndex={-1}
          accept={ACCEPT[slot]}
          disabled={upload.isPending}
          onChange={(e) => {
            pick(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      )}
      {!readOnly && (
        <div className="t-image-field-actions">
          <IconButton
            icon={faUpload}
            variant="secondary"
            size="sm"
            isLoading={upload.isPending}
            onClick={() => inputRef.current?.click()}
          >
            {value ? "Replace image" : "Choose image"}
          </IconButton>
          {value && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => onChange(null)}
            >
              Remove
            </Button>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="t-field-error">
          {error}
        </p>
      )}
    </div>
  );
};
