---
core: patch
---

Admin UI: muted text, help text, links, monospace values, success and danger text, the fill-height tab and the bordered session and alert rules used class names from the old component library (`v-…`) that no stylesheet defines any more, so they rendered unstyled. They now use kosmeo-ui's classes. The notification log's code blocks no longer use an undefined colour variable.
