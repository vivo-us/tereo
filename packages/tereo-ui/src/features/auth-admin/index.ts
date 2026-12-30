import { lazy } from "react";

export { RequireGroupAccess } from "./components/groups/RequireGroupAccess";
// Public API barrel for the auth-admin feature.

// Page components load as separate chunks, one per route.
export const BrandingList = lazy(() =>
  import("./components/branding/BrandingList").then((m) => ({
    default: m.BrandingList,
  }))
);

export const ClientBrandingPage = lazy(() =>
  import("./components/branding/BrandingPages").then((m) => ({
    default: m.ClientBrandingPage,
  }))
);

export const ClientDetail = lazy(() =>
  import("./components/oauth-clients/ClientDetail").then((m) => ({
    default: m.ClientDetail,
  }))
);

export const ClientList = lazy(() =>
  import("./components/oauth-clients/ClientList").then((m) => ({
    default: m.ClientList,
  }))
);

export const Dashboard = lazy(() =>
  import("./components/dashboard/Dashboard").then((m) => ({
    default: m.Dashboard,
  }))
);

export const DefaultBrandingPage = lazy(() =>
  import("./components/branding/BrandingPages").then((m) => ({
    default: m.DefaultBrandingPage,
  }))
);

export const GroupDetails = lazy(() =>
  import("./components/groups/GroupDetails").then((m) => ({
    default: m.GroupDetails,
  }))
);

export const GroupLayout = lazy(() =>
  import("./components/groups/GroupLayout").then((m) => ({
    default: m.GroupLayout,
  }))
);

export const GroupList = lazy(() =>
  import("./components/groups/GroupList").then((m) => ({
    default: m.GroupList,
  }))
);

export const GroupMembers = lazy(() =>
  import("./components/groups/GroupMembers").then((m) => ({
    default: m.GroupMembers,
  }))
);

export const GroupRoles = lazy(() =>
  import("./components/groups/GroupRoles").then((m) => ({
    default: m.GroupRoles,
  }))
);

export const GuestList = lazy(() =>
  import("./components/guests/GuestList").then((m) => ({
    default: m.GuestList,
  }))
);

export const IdentityProviderDetail = lazy(() =>
  import("./components/identity-providers/IdentityProviderDetail").then(
    (m) => ({ default: m.IdentityProviderDetail })
  )
);

export const IdentityProviderList = lazy(() =>
  import("./components/identity-providers/IdentityProviderList").then((m) => ({
    default: m.IdentityProviderList,
  }))
);

export const MyAccountPage = lazy(() =>
  import("./components/account/MyAccountPage").then((m) => ({
    default: m.MyAccountPage,
  }))
);

export const OrganizationDetails = lazy(() =>
  import("./components/organizations/OrganizationDetails").then((m) => ({
    default: m.OrganizationDetails,
  }))
);

export const OrganizationGroups = lazy(() =>
  import("./components/organizations/OrganizationGroups").then((m) => ({
    default: m.OrganizationGroups,
  }))
);

export const OrganizationLayout = lazy(() =>
  import("./components/organizations/OrganizationLayout").then((m) => ({
    default: m.OrganizationLayout,
  }))
);

export const OrganizationList = lazy(() =>
  import("./components/organizations/OrganizationList").then((m) => ({
    default: m.OrganizationList,
  }))
);

export const OrganizationMembers = lazy(() =>
  import("./components/organizations/OrganizationMembers").then((m) => ({
    default: m.OrganizationMembers,
  }))
);

export const PermissionList = lazy(() =>
  import("./components/permissions/PermissionList").then((m) => ({
    default: m.PermissionList,
  }))
);

export const RoleDetails = lazy(() =>
  import("./components/roles/RoleDetails").then((m) => ({
    default: m.RoleDetails,
  }))
);

export const RoleGroups = lazy(() =>
  import("./components/roles/RoleGroups").then((m) => ({
    default: m.RoleGroups,
  }))
);

export const RoleLayout = lazy(() =>
  import("./components/roles/RoleLayout").then((m) => ({
    default: m.RoleLayout,
  }))
);

export const RoleList = lazy(() =>
  import("./components/roles/RoleList").then((m) => ({ default: m.RoleList }))
);

export const RoleUsers = lazy(() =>
  import("./components/roles/RoleUsers").then((m) => ({ default: m.RoleUsers }))
);

export const SettingsPage = lazy(() =>
  import("./components/settings/SettingsPage").then((m) => ({
    default: m.SettingsPage,
  }))
);

export const UserDetail = lazy(() =>
  import("./components/users/UserDetail").then((m) => ({
    default: m.UserDetail,
  }))
);

export const UserList = lazy(() =>
  import("./components/users/UserList").then((m) => ({ default: m.UserList }))
);
