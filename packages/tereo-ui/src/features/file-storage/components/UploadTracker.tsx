import type { TrackedUpload } from "@/features/file-storage/hooks/useUploadTracker";
import { useUploadTracker } from "@/features/file-storage/hooks/useUploadTracker";
import { Button, IconButton, RowActions, Spinner } from "@kosmeo-ui/react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import formatBytes from "@/utils/formatBytes";
import { useState } from "react";
import "./styles.css";
import {
  faCheck,
  faChevronDown,
  faChevronUp,
  faFile,
  faTimes,
  faTriangleExclamation,
} from "@fortawesome/free-solid-svg-icons";

const StatusIndicator = ({
  status,
  onDismiss,
}: {
  status: TrackedUpload["status"];
  onDismiss: () => void;
}) => {
  if (status === "exists") {
    return (
      <FontAwesomeIcon
        icon={faTriangleExclamation}
        className="t-upload-tracker-exists-icon"
      />
    );
  }
  if (status === "pending" || status === "uploading") {
    return <Spinner size="sm" />;
  }
  const isDone = status === "completed";
  return (
    <IconButton
      icon={isDone ? faCheck : faTriangleExclamation}
      variant={isDone ? "success" : "danger"}
      size="sm"
      shadow={false}
      fullWidth={false}
      onClick={onDismiss}
      aria-label="Dismiss"
    />
  );
};

export const UploadTracker = () => {
  const { uploads, replaceExisting, dismiss, clearFinished, clearAll } =
    useUploadTracker();
  const [collapsed, setCollapsed] = useState(false);

  if (uploads.length === 0) return null;

  const inFlightCount = uploads.filter(
    (u) => u.status === "pending" || u.status === "uploading"
  ).length;
  const failedCount = uploads.filter((u) => u.status === "failed").length;
  const existing = uploads.filter((u) => u.status === "exists");
  const allDone = inFlightCount === 0;

  const headerLabel = !allDone
    ? `Uploading ${inFlightCount} of ${uploads.length}`
    : existing.length > 0
      ? `${existing.length + failedCount} not uploaded`
      : failedCount > 0
        ? `${failedCount} failed · ${uploads.length - failedCount} done`
        : `Uploaded ${uploads.length} file${uploads.length === 1 ? "" : "s"}`;

  return (
    <aside className="t-upload-tracker" role="status" aria-live="polite">
      <header className="t-upload-tracker-header">
        <span className="t-upload-tracker-title">{headerLabel}</span>
        <div className="t-upload-tracker-header-actions">
          {existing.length > 1 && (
            <Button
              variant="link"
              size="sm"
              shadow={false}
              fullWidth={false}
              onClick={() => replaceExisting(existing.map((u) => u.id))}
            >
              Replace all
            </Button>
          )}
          {allDone && existing.length === 0 && (
            <Button
              variant="link"
              size="sm"
              shadow={false}
              fullWidth={false}
              onClick={clearFinished}
            >
              Clear
            </Button>
          )}
          <IconButton
            icon={collapsed ? faChevronUp : faChevronDown}
            variant="light"
            size="sm"
            onClick={() => setCollapsed((v) => !v)}
            aria-label={collapsed ? "Expand" : "Collapse"}
          />
          <IconButton
            icon={faTimes}
            variant="light"
            size="sm"
            onClick={clearAll}
            aria-label="Dismiss"
          />
        </div>
      </header>
      {!collapsed && (
        <ul className="t-upload-tracker-list">
          {uploads.map((u) => (
            <li key={u.id} className="t-upload-tracker-row">
              <FontAwesomeIcon
                icon={faFile}
                className="t-upload-tracker-file-icon"
              />
              <div className="t-upload-tracker-body">
                <div className="t-upload-tracker-name" title={u.objectKey}>
                  {u.displayName}
                </div>
                <div className="t-upload-tracker-meta">
                  {formatBytes(String(u.sizeBytes))} · {u.bucketName}/
                  {u.objectKey}
                </div>
                {u.status === "failed" && u.errorMessage && (
                  <div
                    className="t-upload-tracker-error"
                    title={u.errorMessage}
                  >
                    {u.errorMessage}
                  </div>
                )}
                {u.status === "exists" && (
                  <div className="t-upload-tracker-exists">
                    <span>A file with this name already exists.</span>
                    <RowActions align="start">
                      <Button
                        variant="danger"
                        size="sm"
                        onClick={() => replaceExisting([u.id])}
                        aria-label={`Replace ${u.displayName}`}
                      >
                        Replace
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => dismiss(u.id)}
                        aria-label={`Skip ${u.displayName}`}
                      >
                        Skip
                      </Button>
                    </RowActions>
                  </div>
                )}
              </div>
              <div className="t-upload-tracker-status">
                <StatusIndicator
                  status={u.status}
                  onDismiss={() => dismiss(u.id)}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
};
