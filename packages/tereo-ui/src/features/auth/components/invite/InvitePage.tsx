import useInspectOrganizationInvite from "@/features/auth/api/invite/useInspectOrganizationInvite";
import { BackToSignIn } from "@/features/auth/components/BackToSignIn";
import { Alert, Button, Col, Input, Spinner } from "@kosmeo-ui/react";
import { errorCodeOf, errorDescriptionOf } from "@/utils/apiErrors";
import { useNavigate, useSearchParams } from "react-router";
import { BrandedAuthPage } from "@/components/branding";
import { startLogin } from "@/lib/auth/pkce";
import { useAuth } from "@/lib/auth";
import { isAxiosError } from "axios";
import { useState } from "react";
import {
  useAcceptOrganizationInvite,
  useDeclineOrganizationInvite,
} from "@/features/auth/api/invite/useAnswerOrganizationInvite";

const TITLE = "Organization invite";
const INVALID = "This invite is no longer valid or has expired.";
const TRY_AGAIN =
  "Too many attempts or the service is busy. Try again shortly.";

const isTransient = (err: unknown): boolean =>
  isAxiosError(err) &&
  (err.response?.status === 429 || err.response?.status === 503);

/** What a refused accept means for the person, by core's error code. */
const acceptFailure = (err: unknown): string => {
  if (isTransient(err)) return TRY_AGAIN;
  switch (errorCodeOf(err)) {
    case "invite_not_pending":
    case "invite_not_found":
      return INVALID;
    case "invite_requires_account":
      return "This invite can only be accepted by signing in to an existing account.";
    case "invite_for_other_account":
      return "This invite is for a different account. Sign out and open the link again.";
    default:
      return errorDescriptionOf(err, "Could not accept the invite.");
  }
};

/** Opened from an invite link by someone who may or may not have an account. */
export const InvitePage = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const token = searchParams.get("token") ?? "";
  const { user, isSignedIn, isLoading: authLoading, signOut } = useAuth();

  const {
    data: details,
    isLoading,
    isError,
    error: inspectError,
    refetch,
  } = useInspectOrganizationInvite(token);
  const accept = useAcceptOrganizationInvite(isSignedIn);
  const decline = useDeclineOrganizationInvite();

  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  // A refusal that turns the form into a sign-in prompt.
  const [refusal, setRefusal] = useState<string | null>(null);

  const returnTo = `/invite?token=${encodeURIComponent(token)}`;
  const signInToAccept = () => void startLogin({}, returnTo);

  if (token && isError && isTransient(inspectError)) {
    return (
      <BrandedAuthPage title={TITLE}>
        <Col>
          <Alert variant="warning">{TRY_AGAIN}</Alert>
          <Button fullWidth onClick={() => void refetch()}>
            Try again
          </Button>
        </Col>
      </BrandedAuthPage>
    );
  }

  if (!token || isError) {
    return (
      <BrandedAuthPage title={TITLE}>
        <Col>
          <Alert variant="warning">{INVALID}</Alert>
          <BackToSignIn />
        </Col>
      </BrandedAuthPage>
    );
  }

  if (isLoading || authLoading || !details) {
    return (
      <BrandedAuthPage title={TITLE} subtitle="Please wait...">
        <Spinner size="lg" />
      </BrandedAuthPage>
    );
  }

  if (decline.isSuccess) {
    return (
      <BrandedAuthPage title={TITLE}>
        <Alert variant="success">You declined the invite.</Alert>
      </BrandedAuthPage>
    );
  }

  if (accept.isSuccess) {
    const joined = accept.data;
    return (
      <BrandedAuthPage title={TITLE}>
        <Col>
          <Alert variant="success">
            You joined {joined.organization.name} as {joined.role}.
          </Alert>
          {isSignedIn ? (
            <Button fullWidth onClick={() => void navigate("/")}>
              Continue
            </Button>
          ) : (
            <Button fullWidth onClick={() => void startLogin()}>
              Sign in
            </Button>
          )}
        </Col>
      </BrandedAuthPage>
    );
  }

  const subtitle = `${details.inviter.name} invited you to join ${details.organization.name} as ${details.role}.`;

  if (isSignedIn && user?.email.toLowerCase() !== details.email.toLowerCase()) {
    return (
      <BrandedAuthPage title={TITLE} subtitle={subtitle}>
        <Col>
          <Alert variant="warning">
            This invite is for {details.email}, but you are signed in as{" "}
            {user?.email}. Sign out, then open the link again.
          </Alert>
          <Button fullWidth onClick={() => void signOut()}>
            Sign out
          </Button>
        </Col>
      </BrandedAuthPage>
    );
  }

  if (isSignedIn) {
    return (
      <BrandedAuthPage title={TITLE} subtitle={subtitle}>
        <Col>
          {accept.isError && (
            <Alert variant="danger">{acceptFailure(accept.error)}</Alert>
          )}
          <Button
            fullWidth
            disabled={accept.isPending || decline.isPending}
            onClick={() => accept.mutate({ token })}
          >
            {accept.isPending ? "Accepting..." : "Accept"}
          </Button>
          <Button
            fullWidth
            variant="secondary"
            disabled={accept.isPending || decline.isPending}
            onClick={() => decline.mutate(token)}
          >
            Decline
          </Button>
        </Col>
      </BrandedAuthPage>
    );
  }

  // Signed out, and no email carried this link: only an existing account may
  // accept it. This says nothing about whether the address has one.
  if (!details.emailed && !details.ssoOnly) {
    return (
      <BrandedAuthPage title={TITLE} subtitle={subtitle}>
        <Col>
          <Alert variant="warning">
            Sign in as {details.email} to accept this invite.
          </Alert>
          <Button fullWidth onClick={signInToAccept}>
            Sign in to accept
          </Button>
        </Col>
      </BrandedAuthPage>
    );
  }

  // Signed out. Core does not say whether the address has an account.
  if (details.ssoOnly || refusal) {
    return (
      <BrandedAuthPage title={TITLE} subtitle={subtitle}>
        <Col>
          <Alert variant="warning">
            {details.ssoOnly
              ? `${details.email} signs in through single sign-on. Sign in with your provider, then accept the invite.`
              : refusal === "sso_only_domain"
                ? `${details.email} must sign in through its organization's sign-in provider, then accept the invite.`
                : `${details.email} already has an account. Sign in to accept the invite.`}
          </Alert>
          <Button fullWidth onClick={signInToAccept}>
            Sign in to accept
          </Button>
        </Col>
      </BrandedAuthPage>
    );
  }

  if (!creating) {
    return (
      <BrandedAuthPage title={TITLE} subtitle={subtitle}>
        <Col>
          <Button fullWidth onClick={signInToAccept}>
            Sign in to accept
          </Button>
          <Button
            fullWidth
            variant="secondary"
            onClick={() => setCreating(true)}
          >
            Create an account
          </Button>
        </Col>
      </BrandedAuthPage>
    );
  }

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    accept.mutate(
      { token, name: name.trim(), password },
      {
        onError: (err) => {
          const code = errorCodeOf(err);
          if (code === "user_exists" || code === "sso_only_domain") {
            setRefusal(code);
          }
        },
      }
    );
  };

  return (
    <BrandedAuthPage
      title={TITLE}
      subtitle={`${subtitle} Create an account for ${details.email}.`}
    >
      <form onSubmit={handleCreate}>
        <Col>
          {accept.isError && (
            <Alert variant="danger">{acceptFailure(accept.error)}</Alert>
          )}
          <Input
            label="Name"
            name="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            autoFocus
            autoComplete="name"
          />
          <Input
            label="Password"
            name="password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={12}
            autoComplete="new-password"
          />
          <Button type="submit" fullWidth disabled={accept.isPending}>
            {accept.isPending ? "Creating..." : "Create account and join"}
          </Button>
          <Button
            fullWidth
            variant="secondary"
            onClick={() => setCreating(false)}
          >
            Back
          </Button>
        </Col>
      </form>
    </BrandedAuthPage>
  );
};
