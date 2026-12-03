---
"@tereo-io/react": patch
core: patch
---

Signing out navigates once. Clearing the tokens made the provider redirect a now session-less page to the signed-out path while the sign-out was navigating too; the two navigations raced and could leave a blank page, or replace core's sign-out confirmation page. The provider and `endLocalSession` now stand down while a sign-out in the page is under way.
