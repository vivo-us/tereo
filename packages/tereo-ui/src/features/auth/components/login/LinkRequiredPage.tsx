import { SessionExpired } from "@/features/auth/components/SessionExpired";
import { BackToSignIn } from "@/features/auth/components/BackToSignIn";
import useUpstreamProviders from "@/hooks/useUpstreamProviders";
import { upstreamStartUrl } from "@/lib/upstream/upstreamUrls";
import { Alert, Button, Col, Spinner } from "@kosmeo-ui/react";
import { BrandedAuthPage } from "@/components/branding";
import { useSearchParams } from "react-router";
import { redirectTo } from "@/lib/redirectTo";

/**
 * Reached after a correct password for an SSO-only account that has no link to
 * its provider yet. The grant cookie is already set; connecting finishes the
 * sign-in.
 */
export const LinkRequiredPage = () => {
  const [searchParams] = useSearchParams();
  const grant = searchParams.get("grant") || "";
  const slug = searchParams.get("provider") || "";
  const { data: providers, isLoading } = useUpstreamProviders();

  if (!grant || !slug) return <SessionExpired />;

  if (isLoading) {
    return (
      <BrandedAuthPage title="Connect your account" subtitle="Please wait...">
        <Spinner size="lg" />
      </BrandedAuthPage>
    );
  }

  const provider = providers?.find((p) => p.slug === slug);
  const name = provider?.displayName ?? slug;

  return (
    <BrandedAuthPage
      title="Connect your account"
      subtitle={`Your organization signs in with ${name}`}
    >
      <Col>
        <Alert variant="warning">
          Your password was correct, but this account has to sign in through{" "}
          {name}. Connect it once and use {name} from now on.
        </Alert>
        <Button
          fullWidth
          disabled={!provider}
          onClick={() => redirectTo(upstreamStartUrl(slug, { grant }))}
        >
          Connect {name}
        </Button>
        {!provider && (
          <Alert variant="danger">
            {name} is not available right now. Ask an administrator.
          </Alert>
        )}
        <BackToSignIn />
      </Col>
    </BrandedAuthPage>
  );
};
