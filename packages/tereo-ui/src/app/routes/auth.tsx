import { BrandingProvider } from "@/components/branding";
import { SharedPage } from "@/features/file-storage";
import type { RouteObject } from "react-router";
import { Outlet } from "react-router";
import { suspended } from "./lazy";
import {
  AuthCallback,
  ChangePasswordPage,
  ConsentPage,
  ForgotPasswordPage,
  InvitePage,
  LinkRequiredPage,
  LoginPage,
  LogoutPage,
  OrgSelectPage,
  SetPasswordPage,
  TotpChallengePage,
  TotpRecoveryPage,
  TotpSetupPage,
  VerifyEmailPage,
} from "@/features/auth";

/**
 * Top-level public/unauthenticated routes outside the main layout.
 * Login, OAuth callback, 2FA, consent, and public share links.
 */
export const authRoutes: RouteObject[] = [
  {
    path: "/callback",
    element: suspended(AuthCallback),
  },
  {
    // One provider for the whole sign-in flow, so branding is read once.
    element: (
      <BrandingProvider>
        <Outlet />
      </BrandingProvider>
    ),
    children: [
      {
        path: "/login",
        element: suspended(LoginPage),
      },
      {
        path: "/login/org-select",
        element: suspended(OrgSelectPage),
      },
      {
        path: "/login/2fa",
        element: suspended(TotpChallengePage),
      },
      {
        path: "/login/2fa/recovery",
        element: suspended(TotpRecoveryPage),
      },
      {
        path: "/login/2fa/setup",
        element: suspended(TotpSetupPage),
      },
      {
        path: "/login/change-password",
        element: suspended(ChangePasswordPage),
      },
      {
        path: "/set-password",
        element: suspended(SetPasswordPage),
      },
      {
        path: "/forgot-password",
        element: suspended(ForgotPasswordPage),
      },
      {
        path: "/verify-email",
        element: suspended(VerifyEmailPage),
      },
      {
        path: "/invite",
        element: suspended(InvitePage),
      },
      {
        path: "/login/link-required",
        element: suspended(LinkRequiredPage),
      },
      {
        path: "/consent",
        element: suspended(ConsentPage),
      },
      {
        path: "/logout",
        element: suspended(LogoutPage),
      },
    ],
  },
  {
    path: "/shared/:token",
    element: suspended(SharedPage),
  },
  {
    // Cosmetic filename suffix forwarded from the file download redirect — the
    // UI ignores the segment but needs it in the route table so react-router
    // doesn't 404. Only the :token is read by SharedPage.
    path: "/shared/:token/:filename",
    element: suspended(SharedPage),
  },
];
