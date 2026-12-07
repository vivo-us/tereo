# Live updates (`/ws`)

Core pushes changes to signed-in users over socket.io at `/ws` on its own origin. Every message is
a hint to refetch: the API stays the source of truth, and a client that missed messages (it was
offline, or reconnected) refetches what it shows.

The events, payloads, room names and refusal codes are exported from `@tereo-io/sdk/realtime`,
which imports nothing, so a browser bundle can take it alone. `@tereo-io/react` connects for you.

## Connecting

- Path `/ws` (`SOCKET_PATH`), WebSocket transport only (`transports: ["websocket"]`). Core refuses
  long polling, so a socket stays on the pod that accepted it and no sticky sessions are needed.
- Authenticate with the user's access token as the handshake's `auth.token` (or an
  `Authorization: Bearer` header). The token must be one core admits to live events: issued to
  core's login client, or to a client whose consented scopes include `core:events`.
- A socket lives as long as its token: core closes it when the token expires or its session is
  revoked. Reconnect with a fresh token.
- Every core process also checks the tokens of its sockets again every
  `WEBSOCKET_REVALIDATE_INTERVAL_SECONDS` (60 s by default; `0` turns it off) and closes those no
  longer active: revoked, their session rotated away, or their user deactivated.
- Connections are capped in the handshake, per core process: `WEBSOCKET_MAX_CONNECTIONS_PER_USER`
  (20) for one user and `WEBSOCKET_MAX_CONNECTIONS` (10000) for all users together. A handshake
  past either is refused with `too_many_connections`; the slot is freed when the socket closes.

### When the database is down

Closing a revoked token's sockets is a message written in the database like any other (below), and
API processes never send to sockets themselves. When a user is deactivated, or removed from an
organization, core closes their sockets even if signing them out fails; but when it fails because
the database is unreachable, the close can't be written either, and the sockets stay open:

- A deactivated user's sockets close at the first re-check after the database answers again, at
  most `WEBSOCKET_REVALIDATE_INTERVAL_SECONDS` later.
- A removed member's sockets in that organization close when their token expires
  (`JWT_ACCESS_TOKEN_TTL_SECONDS`, an hour by default): their tokens were not revoked, so the re-check
  still finds them active. The `auth:organization:changed` message was written with the removal
  itself, so a client that acts on it refetches and finds its access gone.

## Events

| Event                         | Payload                                 | Sent to                                                                                      |
| ----------------------------- | --------------------------------------- | -------------------------------------------------------------------------------------------- |
| `auth:permissions:changed`    | `{ reason, timestamp }`                 | Every socket of a user whose effective permissions changed                                   |
| `auth:organization:changed`   | `{ reason, organizationId, timestamp }` | The user's sockets whose token reaches their account, and their sockets in that organization |
| `auth:session:revoked`        | `{ sessionId, timestamp }`              | The user's account sockets, and the sockets of that session                                  |
| `files:bucket-access:changed` | `{ bucketName, timestamp }`             | The user's sockets whose token reaches core's files                                          |
| `auth:pong`                   | `{ timestamp }`                         | The socket that sent `auth:ping`                                                             |

`auth:permissions:changed` `reason` is one of `user_roles_changed`, `role_permissions_changed`,
`role_status_changed`, `role_deleted`, `org_roles_changed`, `org_membership_changed`.
`auth:organization:changed` `reason` is one of `membership_changed`, `roles_changed`,
`org_deactivated`.

A change's messages are written with it, in its transaction (a `socket` row in `core.outbox`), so
none go out for a change that rolled back and none are lost to a crash after it commits. Only the
worker sends them, once the change commits: at once when the change was made in its own process
(`ROLE=all`), otherwise at its next look for new rows, every 250 ms. A message may arrive twice (a
send retried); closing a revoked token's sockets is a message too.

## Rooms

`userRoom`, `userAccountRoom`, `userFilesRoom`, `orgRoom`, `userOrgRoom`, `sessionRoom` and
`tokenRoom` name the rooms core joins each socket to, from its token's user, organization, session
and scopes.

Clients do not subscribe or unsubscribe: core joins each socket only to these server-assigned rooms
when it connects, and there are no resource rooms.

## Refused handshakes

A refused handshake's `connect_error` carries a code as its `message`:

| Code                    | Meaning                                                   | Client should                        |
| ----------------------- | --------------------------------------------------------- | ------------------------------------ |
| `unauthorized`          | No access token                                           | Sign in                              |
| `invalid_token`         | Malformed, expired or badly signed                        | Refresh the token once, then sign in |
| `token_revoked`         | The token, its session or its client was revoked          | Refresh the token once, then sign in |
| `authentication_failed` | The check itself failed                                   | Refresh the token once, then sign in |
| `invalid_subject`       | The token is a client's own, not a user's                 | Stop                                 |
| `not_core_token`        | The token's client is not admitted to live events         | Stop                                 |
| `too_many_connections`  | The user, or this core process, has too many sockets open | Retry later, with backoff            |
| `shutting_down`         | This core is stopping                                     | Retry later, with backoff            |
| `connection_closed`     | The connection closed during the handshake                | Reconnect                            |

`TRANSIENT_CONNECT_REFUSALS` and `FINAL_CONNECT_REFUSALS` list the "retry later" and "stop" codes.
