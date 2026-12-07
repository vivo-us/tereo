import { useEffect, useState } from "react";
import { usePublicAxios } from "@/lib/auth";
import { useParams } from "react-router";
import type { AxiosError } from "axios";
import "./SharedPage.css";
import {
  AuthPage,
  Button,
  Centered,
  Col,
  Input,
  Spinner,
} from "@kosmeo-ui/react";

type PageState =
  | { kind: "resolving" }
  | { kind: "password-required" }
  | { kind: "downloading" }
  | { kind: "not-found" }
  | { kind: "rate-limited" }
  | { kind: "error"; message: string };

/**
 * Public share-consumption page at `/shared/:token` (and
 * `/shared/:token/:filename`, whose cosmetic suffix core forwards), outside
 * the authenticated layout — recipients are typically external users.
 *
 * Share URLs point at core (`${FILE_SERVICE_PUBLIC_BASE_URL}/shared/:token`,
 * i.e. `/v1/files/shared/...`). Core sends browsers here only for
 * password-protected shares (to `FILE_SERVICE_SHARE_UI_BASE_URL`, default
 * `UI_BASE_URL`); the page also works when opened directly.
 *
 * Flow:
 * 1. On mount, HEAD `/v1/files/shared/:token`: core's status probe, which
 *    counts no download and mints no URL. A password share answers `401`.
 * 2. An open share: navigate to the share URL itself, whose GET counts the
 *    download and 302s the browser to a short-lived signed URL. Following
 *    that redirect with `fetch` first would spend a capped share's signed
 *    URL, which serves one request.
 * 3. Password form → POST `/v1/files/shared/:token/unlock` → `{ url }` → navigate.
 * 4. 404 (core's uniform answer for missing/revoked/expired/exhausted) →
 *    not-found; 429 → rate-limited.
 */
const SharedPage = () => {
  const { token } = useParams<{ token: string }>();
  const axios = usePublicAxios("fileService");
  const [resolved, setState] = useState<PageState>({ kind: "resolving" });
  const state: PageState = token ? resolved : { kind: "not-found" };
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!token) return;
    const baseUrl = (axios.defaults.baseURL ?? window.location.origin).replace(
      /\/+$/,
      ""
    );
    const shareUrl = `${baseUrl}/shared/${encodeURIComponent(token)}`;
    const controller = new AbortController();
    axios
      .head(`/shared/${encodeURIComponent(token)}`, {
        signal: controller.signal,
        validateStatus: () => true,
      })
      .then((res) => {
        if (res.status >= 200 && res.status < 300) {
          setState({ kind: "downloading" });
          window.location.replace(shareUrl);
          return;
        }
        if (res.status === 401) {
          setState({ kind: "password-required" });
          return;
        }
        if (res.status === 404 || res.status === 410) {
          setState({ kind: "not-found" });
          return;
        }
        if (res.status === 429) {
          setState({ kind: "rate-limited" });
          return;
        }
        setState({
          kind: "error",
          message: `Unexpected response (${res.status})`,
        });
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setState({
          kind: "error",
          message: err instanceof Error ? err.message : String(err),
        });
      });
    return () => controller.abort();
  }, [axios, token]);

  const submitPassword = async () => {
    if (!token) return;
    setSubmitting(true);
    try {
      const res = await axios.post<{ url: string }>(
        `/shared/${encodeURIComponent(token)}/unlock`,
        { password }
      );
      setState({ kind: "downloading" });
      window.location.replace(res.data.url);
    } catch (err) {
      const ax = err as AxiosError;
      if (ax.response?.status === 429) {
        setState({ kind: "rate-limited" });
      } else if (ax.response?.status === 404 || ax.response?.status === 410) {
        setState({ kind: "not-found" });
      } else if (ax.response?.status === 401) {
        setState({ kind: "password-required" });
        setPassword("");
      } else {
        setState({ kind: "error", message: ax.message });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const message = (title: string, text: string) => (
    <AuthPage title={title}>
      <p className="t-shared-message">{text}</p>
    </AuthPage>
  );

  if (state.kind === "resolving") {
    return (
      <AuthPage title="Shared file">
        <Centered>
          <Spinner />
        </Centered>
        <p className="t-shared-message">Loading shared file…</p>
      </AuthPage>
    );
  }
  if (state.kind === "password-required") {
    return (
      <AuthPage
        title="Enter password"
        subtitle="This share is password-protected."
      >
        <Col>
          <Input
            label="Password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") submitPassword();
            }}
            autoFocus
          />
          <Button
            onClick={submitPassword}
            isLoading={submitting}
            disabled={submitting || !password}
            fullWidth
          >
            Unlock
          </Button>
        </Col>
      </AuthPage>
    );
  }
  if (state.kind === "downloading") {
    return message("Downloading", "Your download should start shortly.");
  }
  if (state.kind === "not-found") {
    return message(
      "Link unavailable",
      "This share link is invalid, expired, revoked, or has reached its download limit."
    );
  }
  if (state.kind === "rate-limited") {
    return message(
      "Too many attempts",
      "Please wait a few minutes before trying again."
    );
  }
  return message("Something went wrong", state.message);
};

export default SharedPage;
