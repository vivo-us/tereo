import { useConsoleBranding } from "@/components/branding/useConsoleBranding";
import { setDocumentAppName } from "@/hooks/useDocumentTitle";
import LoginButton from "@/components/login/LoginButton";
import { Centered, Col } from "@kosmeo-ui/react";
import { RouteTitle } from "./RouteTitle";
import { Outlet } from "react-router";
import { useAuth } from "@/lib/auth";
import { TopBar } from "./TopBar";
import "./RootLayout.css";

export const RootLayout = () => {
  const { user, isLoading } = useAuth();
  // Set during render so RouteTitle's first effect already uses the branded name.
  setDocumentAppName(useConsoleBranding().appName);

  // AppRouter's overlay covers the wait; the sign-in prompt would flash.
  if (!user && isLoading) return null;
  if (!user) {
    return (
      <Centered>
        <div className="t-welcome-container">
          <Col size="lg">
            <h1>Tereo</h1>
            <p>Sign in to get started.</p>
            <LoginButton />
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
