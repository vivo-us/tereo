import { useEffect, useState } from "react";

/**
 * An object URL for `blob`, revoked when the blob changes or the component
 * unmounts. The Blob is what gets cached (react-query), never the URL: a
 * cached URL outlives every component that could revoke it.
 */
const useObjectUrl = (blob: Blob | null | undefined): string | null => {
  const [made, setMade] = useState<{ blob: Blob; url: string } | null>(null);
  useEffect(() => {
    if (!blob) return;
    const created = URL.createObjectURL(blob);
    // The URL is a handle on an external resource this effect owns.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMade({ blob, url: created });
    return () => URL.revokeObjectURL(created);
  }, [blob]);
  return made && made.blob === blob ? made.url : null;
};

export default useObjectUrl;
