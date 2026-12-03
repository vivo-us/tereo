import useVerifyRecoveryCode from "@/features/auth/api/totp/useVerifyRecoveryCode";
import { SessionExpired } from "@/features/auth/components/SessionExpired";
import { Button, Alert, Input, Col } from "@kosmeo-ui/react";
import { flowSearch } from "@/features/auth/api/oauthParams";
import { BrandedAuthPage } from "@/components/branding";
import { useSearchParams, Link } from "react-router";
import { useState, useEffect, useRef } from "react";
import useOnChange from "@/hooks/useOnChange";
import {
  isExpiredFlowError,
  oauthErrorMessage,
} from "@/features/auth/api/oauthErrorMessage";

export const TotpRecoveryPage = () => {
  const [searchParams] = useSearchParams();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [expired, setExpired] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const sessionToken = searchParams.get("session") || "";

  const { mutate, isPending } = useVerifyRecoveryCode();

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useOnChange([searchParams], () => {
    const urlError = searchParams.get("error");
    const errorDescription = searchParams.get("error_description");
    if (urlError) {
      setError(errorDescription || urlError);
    }
  });

  if (!sessionToken) return <SessionExpired />;
  if (expired) return <SessionExpired message={expired} />;

  const handleCodeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value.toUpperCase();
    setCode(value);
    setError(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    const normalizedCode = code.replace(/[-\s]/g, "");
    if (normalizedCode.length !== 12) {
      setError("Please enter a valid recovery code");
      return;
    }

    mutate(
      { sessionToken, recoveryCode: normalizedCode },
      {
        onError: (err) => {
          const message = oauthErrorMessage(err, "Verification failed");
          if (isExpiredFlowError(err)) {
            setExpired(message);
            return;
          }
          setError(message);
          setCode("");
          inputRef.current?.focus();
        },
      }
    );
  };

  return (
    <BrandedAuthPage
      title="Recovery Code"
      subtitle="Enter one of your backup recovery codes"
      footer={
        <Link to={`/login/2fa?${flowSearch(sessionToken, searchParams)}`}>
          Use authenticator app instead
        </Link>
      }
    >
      <Col>
        {error && <Alert variant="danger">{error}</Alert>}
        <Alert variant="warning">
          Each recovery code can only be used once. After using this code, it
          will be invalidated.
        </Alert>
        <form onSubmit={handleSubmit}>
          <Col>
            <Input
              ref={inputRef}
              label="Recovery Code"
              name="recovery_code"
              type="text"
              value={code}
              onChange={handleCodeChange}
              placeholder="XXXX-XXXX-XXXX"
            />

            <Button type="submit" fullWidth disabled={isPending}>
              {isPending ? "Verifying..." : "Use Recovery Code"}
            </Button>
          </Col>
        </form>
      </Col>
    </BrandedAuthPage>
  );
};
