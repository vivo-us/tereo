import { lazy } from "react";

// Public API barrel for the auth feature.

export { OrgSwitcher } from "./components/org-select/OrgSwitcher";
export { RequireAuth } from "./components/RequireAuth";

// Page components load as separate chunks, one per route.
export const AuthCallback = lazy(() =>
  import("./components/AuthCallback").then((m) => ({ default: m.AuthCallback }))
);

export const ChangePasswordPage = lazy(() =>
  import("./components/password/ChangePasswordPage").then((m) => ({
    default: m.ChangePasswordPage,
  }))
);

export const ConsentPage = lazy(() =>
  import("./components/consent/ConsentPage").then((m) => ({
    default: m.ConsentPage,
  }))
);

export const DevicePage = lazy(() =>
  import("./components/device/DevicePage").then((m) => ({
    default: m.DevicePage,
  }))
);

export const ForgotPasswordPage = lazy(() =>
  import("./components/password/ForgotPasswordPage").then((m) => ({
    default: m.ForgotPasswordPage,
  }))
);

export const InvitePage = lazy(() =>
  import("./components/invite/InvitePage").then((m) => ({
    default: m.InvitePage,
  }))
);

export const LinkRequiredPage = lazy(() =>
  import("./components/login/LinkRequiredPage").then((m) => ({
    default: m.LinkRequiredPage,
  }))
);

export const LoginPage = lazy(() =>
  import("./components/login/LoginPage").then((m) => ({ default: m.LoginPage }))
);

export const LogoutPage = lazy(() =>
  import("./components/logout/LogoutPage").then((m) => ({
    default: m.LogoutPage,
  }))
);

export const OrgSelectPage = lazy(() =>
  import("./components/org-select/OrgSelectPage").then((m) => ({
    default: m.OrgSelectPage,
  }))
);

export const SetPasswordPage = lazy(() =>
  import("./components/password/SetPasswordPage").then((m) => ({
    default: m.SetPasswordPage,
  }))
);

export const TotpChallengePage = lazy(() =>
  import("./components/totp/TotpChallengePage").then((m) => ({
    default: m.TotpChallengePage,
  }))
);

export const TotpRecoveryPage = lazy(() =>
  import("./components/totp/TotpRecoveryPage").then((m) => ({
    default: m.TotpRecoveryPage,
  }))
);

export const TotpSetupPage = lazy(() =>
  import("./components/totp/TotpSetupPage").then((m) => ({
    default: m.TotpSetupPage,
  }))
);

export const VerifyEmailPage = lazy(() =>
  import("./components/email/VerifyEmailPage").then((m) => ({
    default: m.VerifyEmailPage,
  }))
);
