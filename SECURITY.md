# Security Policy

## Reporting a vulnerability

Please report vulnerabilities privately, through GitHub's
[private vulnerability reporting](https://github.com/vivo-us/tereo/security/advisories/new)
(**Report a vulnerability** on the repository's Security tab). Never report one in a public issue,
pull request or discussion.

Include what you can of:

- the affected package (`tereo`, the container image or Helm chart, `@tereo-io/sdk`,
  `@tereo-io/mcp` or `@tereo-io/react`) and version
- what an attacker can do, and what they need first (a signed-in user, an app service's
  credentials, network access to core)
- the steps or a proof of concept that shows it

You will get an acknowledgement within a week. Once the issue is confirmed, a fix is prepared in
a private advisory, released, and then the advisory is published with credit to you, unless you
would rather not be named.

## Supported versions

Only the latest minor release of 1.x gets security fixes, and while a deprecated item still exists
the fix covers it ([stability](docs/stability.md)):

| Package                                                                  | Supported                |
| ------------------------------------------------------------------------ | ------------------------ |
| `tereo` (`ghcr.io/vivo-us/tereo`, with the admin UI, and the Helm chart) | The latest `1.x` release |
| `@tereo-io/sdk`                                                          | The latest `1.x` release |
| `@tereo-io/mcp`                                                          | The latest `1.x` release |
| `@tereo-io/react`                                                        | The latest `1.x` release |

## Not vulnerabilities

- **The development key-encryption key.** Outside production, core without a `CORE_KEK` encrypts
  its stored keys with a built-in key that is public by design, and logs a warning saying so.
  Production refuses to start without `CORE_KEK`.
- **Settings refused in production.** `NODE_ENV=development` disables the production checks on
  `PUBLIC_URL`, `TRUST_PROXY`, `CORS_ALLOWED_ORIGINS` and secure cookies
  ([configuration](packages/tereo/docs/configuration.md)). A finding that needs those checks
  turned off is out of scope.
- **The setup token.** Until the first admin exists, core logs a one-time setup token. Anyone who
  can read core's logs before setup can complete it.
