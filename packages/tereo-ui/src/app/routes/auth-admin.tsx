import { AuthAdminSidebar } from "@/app/layouts/AuthAdminSidebar";
import { SectionLayout } from "@/app/layouts/SectionLayout";
import { AUTH_ADMIN_PAGES } from "./authAdminPages";
import type { RouteObject } from "react-router";
import { RequireAuth } from "@/features/auth";
import { Navigate } from "react-router";
import type { ReactNode } from "react";
import { useAuth } from "@/lib/auth";
import { suspended } from "./lazy";
import {
  BrandingList,
  ClientBrandingPage,
  ClientDetail,
  ClientList,
  Dashboard,
  DefaultBrandingPage,
  GroupDetails,
  GroupLayout,
  GroupList,
  GroupMembers,
  GroupRoles,
  GuestList,
  IdentityProviderDetail,
  IdentityProviderList,
  OrganizationDetails,
  OrganizationGroups,
  OrganizationLayout,
  OrganizationList,
  OrganizationMembers,
  PermissionList,
  RoleDetails,
  RoleGroups,
  RoleLayout,
  RoleList,
  RoleUsers,
  SettingsPage,
  UserDetail,
  UserList,
  RequireGroupAccess,
} from "@/features/auth-admin";

const pagePermission = (path: string) =>
  AUTH_ADMIN_PAGES.find((p) => p.path === path)!.permission;

const gated = (path: string, element: ReactNode) => (
  <RequireAuth requiredPermission={pagePermission(path)}>{element}</RequireAuth>
);

const FirstAllowedPage = () => {
  const { hasPermission } = useAuth();
  const page = AUTH_ADMIN_PAGES.find((p) => hasPermission(p.permission));
  return (
    <Navigate to={page ? `/auth-admin/${page.path}` : "/account"} replace />
  );
};

export const authAdminRoute: RouteObject = {
  path: "auth-admin",
  element: <SectionLayout title="Auth Admin" sidebar={<AuthAdminSidebar />} />,
  children: [
    {
      index: true,
      element: <FirstAllowedPage />,
    },
    {
      path: "dashboard",
      element: gated("dashboard", suspended(Dashboard)),
    },
    {
      path: "users",
      element: gated("users", suspended(UserList)),
    },
    {
      path: "users/:userId",
      element: gated("users", suspended(UserDetail)),
    },
    {
      path: "groups",
      element: gated("groups", suspended(GroupList)),
    },
    {
      path: "groups/:groupId",
      // Organization admins reach their groups from the organization's page.
      element: (
        <RequireGroupAccess>{suspended(GroupLayout)}</RequireGroupAccess>
      ),
      children: [
        { index: true, element: suspended(GroupDetails) },
        { path: "members", element: suspended(GroupMembers) },
        { path: "roles", element: suspended(GroupRoles) },
      ],
    },
    {
      path: "guests",
      element: gated("guests", suspended(GuestList)),
    },
    {
      path: "roles",
      element: gated("roles", suspended(RoleList)),
    },
    {
      path: "roles/:roleId",
      element: gated("roles", suspended(RoleLayout)),
      children: [
        { index: true, element: suspended(RoleDetails) },
        { path: "users", element: suspended(RoleUsers) },
        { path: "groups", element: suspended(RoleGroups) },
      ],
    },
    {
      path: "permissions",
      element: gated("permissions", suspended(PermissionList)),
    },
    {
      path: "organizations",
      element: gated("organizations", suspended(OrganizationList)),
    },
    {
      path: "organizations/:organizationId",
      element: gated("organizations", suspended(OrganizationLayout)),
      children: [
        { index: true, element: suspended(OrganizationDetails) },
        { path: "members", element: suspended(OrganizationMembers) },
        { path: "groups", element: suspended(OrganizationGroups) },
      ],
    },
    {
      path: "oauth-clients",
      handle: { title: "OAuth Clients" },
      element: gated("oauth-clients", suspended(ClientList)),
    },
    {
      path: "oauth-clients/:clientId",
      element: gated("oauth-clients", suspended(ClientDetail)),
    },
    {
      path: "identity-providers",
      element: gated("identity-providers", suspended(IdentityProviderList)),
    },
    {
      path: "identity-providers/:providerId",
      element: gated("identity-providers", suspended(IdentityProviderDetail)),
    },
    {
      path: "branding",
      element: gated("branding", suspended(BrandingList)),
    },
    {
      path: "branding/default",
      element: gated("branding", suspended(DefaultBrandingPage)),
    },
    {
      path: "branding/clients/:id",
      element: gated("branding", suspended(ClientBrandingPage)),
    },
    {
      path: "settings",
      element: gated("settings", suspended(SettingsPage)),
    },
  ],
};
