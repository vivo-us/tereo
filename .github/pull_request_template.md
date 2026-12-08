## Description

**REQUIRED** | Briefly describe the purpose and goals of this pull request.

## Changes Made

**REQUIRED** | List the main changes or additions made in this pull request.

## Version Plan

A change to `tereo` (the `core` group, which versions the image and chart) or to
`@tereo-io/sdk`, `@tereo-io/mcp` or `@tereo-io/react` needs a version plan: run
`npm run version-plan` and commit the file it writes in `.nx/version-plans/`. A breaking change is
`major`. Other changes need none (CI's version-plan check says which).

<!-- @ui-start -->

`tereo-ui` ships in the image, in the `core` group, so a change to it needs one too.

<!-- @ui-end -->

- [ ] Version plan included, or not needed

## Public contract

The API, events, env vars, Helm values, CLI, provisioning schema and package exports are frozen
except for additions ([docs/stability.md](docs/stability.md)).

- [ ] This change touches a public contract: `npm run contracts:check` passes, or the PR carries a `core` major version plan (and the generated `contracts/v<N>/` files); or it does not

## Testing

**REQUIRED** | Describe how the changes were tested.

- [ ] Existing tests pass
- [ ] New tests added (if applicable)

## Additional Notes

**OPTIONAL** | Provide any additional information or context that might be useful for the reviewer.
