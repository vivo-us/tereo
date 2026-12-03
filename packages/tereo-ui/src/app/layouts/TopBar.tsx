import { useConsoleBranding } from "@/components/branding/useConsoleBranding";
import { AppTopBar, AppTopBarLink } from "@kosmeo-ui/react";
import { ThemeToggleButton } from "./ThemeToggleButton";
import { docsNav } from "@/app/routes/docs";
import { SECTIONS } from "@/app/sections";
import { NavLink } from "react-router";
import { UserMenu } from "./UserMenu";
import { useAuth } from "@/lib/auth";

export const TopBar = () => {
  const { hasPermission } = useAuth();
  const { appName } = useConsoleBranding();
  const sectionsToShow = SECTIONS.filter((s) =>
    hasPermission(s.nav.permission)
  );
  const links = [...sectionsToShow.map((s) => s.nav), docsNav];

  return (
    <AppTopBar
      navLabel="Sections"
      brand={
        <>
          <img src="/favicon.svg" alt="" />
          <span>{appName ?? "Tereo"}</span>
        </>
      }
      actions={
        <>
          <ThemeToggleButton />
          <UserMenu />
        </>
      }
    >
      {links.map((link) => (
        <AppTopBarLink key={link.to} as={NavLink} to={link.to} icon={link.icon}>
          {link.label}
        </AppTopBarLink>
      ))}
    </AppTopBar>
  );
};
