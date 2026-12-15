import { useConsoleBranding } from "@/components/branding/useConsoleBranding";
import { useScrollFadeFallback } from "@/hooks/useScrollFadeFallback";
import { Outlet, useLocation, useMatches } from "react-router";
import { setDocumentAppName } from "@/hooks/useDocumentTitle";
import LoginButton from "@/components/login/LoginButton";
import { NotFoundPage } from "@/app/NotFoundPage";
import { Centered, Col } from "@kosmeo-ui/react";
import { RouteTitle } from "./RouteTitle";
import { useAuth } from "@/lib/auth";
import { TopBar } from "./TopBar";
import "./RootLayout.css";

export const RootLayout = () => {
  const { user, isLoading } = useAuth();
  const { pathname, search } = useLocation();
  const isNotFound = useMatches().some(
    (m) => (m.handle as { notFound?: boolean } | undefined)?.notFound
  );
  // Set during render so RouteTitle's first effect already uses the branded name.
  setDocumentAppName(useConsoleBranding().appName);
  useScrollFadeFallback();

  // AppRouter's overlay covers the wait; the sign-in prompt would flash.
  if (!user && isLoading) return null;
  // An unknown path says so, signed in or not, rather than asking to sign in.
  if (!user && isNotFound) return <NotFoundPage />;
  if (!user) {
    return (
      <Centered>
        <div className="t-welcome-container">
          <Col size="lg">
            <h1>Tereo</h1>
            <p>Sign in to get started.</p>
            <LoginButton
              returnTo={pathname === "/" ? undefined : pathname + search}
            />
          </Col>
        </div>
      </Centered>
    );
  }

  return (
    <div className="t-root">
      <RouteTitle />
      <TopBar />
      <div className="t-body">
        <Outlet />
      </div>
    </div>
  );
};
