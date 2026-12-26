# @better-effect/tracing-channel

Publishes each named op on a Node `TracingChannel`. It runs where `node:diagnostics_channel` exists: Node, Deno, Bun and Workers with `nodejs_compat`. It does not run in browsers.

## Entry points

| Import path                      | Contents                                                              |
| -------------------------------- | --------------------------------------------------------------------- |
| `@better-effect/tracing-channel` | `tracingChannel`, `TRACING_CHANNEL_NAME` and `TracingChannelContext`. |
