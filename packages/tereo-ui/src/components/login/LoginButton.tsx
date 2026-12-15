import { startLogin } from "@/lib/auth/pkce";
import { Button } from "@kosmeo-ui/react";

/** `returnTo` is the in-app path (and query) to come back to after signing in. */
const LoginButton = ({ returnTo }: { returnTo?: string }) => (
  <Button onClick={() => startLogin({}, returnTo)} fullWidth={true}>
    Sign in to Tereo
  </Button>
);

export default LoginButton;
