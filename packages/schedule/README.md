# @better-effect/schedule

Retry, repeat and fallback policies for @better-effect/core ops.

A breaker over a shared store has no compare-and-set: two servers can race, which costs one more trial or one lost count, or drops a newer record at the end of an outage.
A store that fails or takes more than 1000 ms is replaced by memory counters of this server until it takes a write again.

## Entry points

| Import path               | Contents           |
| ------------------------- | ------------------ |
| `@better-effect/schedule` | `retry`, `breaker` |
