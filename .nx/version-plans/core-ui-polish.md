---
core: patch
---

The admin UI no longer overflows with long names, emails and URLs: organization, user, group, notification, audit log, bucket, webhook and service pages wrap or truncate them, and wide tables fade at the edge where they scroll. Icon-only buttons show their icons and carry labels. Unknown paths show a 404 page instead of redirecting. The first-run setup form says what is wrong beside each field, the branding editor keeps an alert and offers the typed edits back after a concurrent save, and its image inputs match the upload dialog.

An organization invite is no longer marked as emailed when the default email connection is disabled, so the inviter gets the link.

Lists share one centred empty state, with a button to create the first item where the viewer may. The invite page is branded like the other sign-in pages (with the default profile), the setup token hint no longer assumes Docker, the shared-file pages use the sign-in card, and a default notification connection that is disabled says it is not used. Wide tables in Firefox get a static fade at the edge, the narrow-screen section menu takes less height, and the API docs no longer scroll sideways on a phone or log a spec warning. A list that is empty under a filter or search says no results match and offers to clear it, instead of offering to create one, and the Firefox table fade stops tracking tables that left the page.
