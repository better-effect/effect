import type { MessageTable } from './catalogue-constants.ts';

export const MESSAGE_CONTRACTS_C: MessageTable = {
  'no-hand-rolled-cache': {
    handRolledCache: [
      '`{{entry}}` is returned only while its stored time `{{time}}` is younger than the clock, so this op holds a hand-written time-to-live cache, which only a cache that other processes share (a file store) may keep, with an inline disable that gives the reason (DL-368)',
      'move the load into an op factory and wrap it in `memo` from `@better-effect/cache`: `const loadUser = memo((id: string) => fetchUser(id), { key: (id) => id, ttl: 60_000 })`, where `fetchUser` returns an op',
    ],
  },
  'fallible-returns-result': {
    fallibleNotResult: [
      'The exported function `{{fn}}` can fail ({{reason}}), but its return type is not a `Result` or an op, so a caller cannot see the failure in the signature',
      'declare `Result<T, E>` as the return type of `{{fn}}`, return `ok(...)` for a value and `err(...)` for a failure, and keep `panic` for a defect',
    ],
    airlockNotResult: [
      'The function `{{fn}}` is in an airlock file, but its return type is not a `Result` or an op, so a failure can leave the border as a throw',
      'declare `Result<T, E>` as the return type of `{{fn}}`',
    ],
    airlockWrapper: [
      'The function `{{fn}}` only passes its parameters on to `{{callee}}`, so it adds a name and no behaviour',
      'call `{{callee}}` directly and delete `{{fn}}`',
    ],
  },
  'no-io-outside-op': {
    ioOutsideOp: [
      'The function `{{fn}}` does I/O outside an op, so no cancellation, timeout or retry can reach `{{call}}`',
      "make `{{fn}}` an op: `op('<name>')(async ({ signal }) => { … {{call}} … })`, and start it with `run(<op>)` at the edge (`runMain` at program start)",
    ],
  },
  'no-generic-airlock': {
    genericAirlock: [
      'The exported function `{{fn}}` runs its parameter `{{callback}}` through an airlock, so the library call stays in the caller and the border checks nothing',
      'wrap the library call itself in the airlock; use `settleSync` / `settle` in a caller that must run any callback',
    ],
  },
  'no-unwrap-as-throw': {
    unwrapAsThrow: [
      '`unwrap` is called on a failed `Result` built in place, which is a throw that `no-raw-throw` cannot see',
      'call `panic(<error>)` with the value itself',
    ],
    callPanic: [
      '`unwrap` wraps a failure that is not an `Error` in `UnwrapError`, and `panic` throws it as it is',
      'replace the call with `panic(<value>)`',
    ],
  },
  'no-ok-flag-union': {
    okFlagUnion: [
      'The type `{{name}}` is a local result type on an `ok` flag, so a failure, a defect and an abort all read as `ok: false`, and plain data is told apart by `kind`, not `ok`',
      'use `Result` from `@better-effect/core`',
    ],
  },
  'no-unchecked-path': {
    uncheckedPath: [
      '`{{call}}` gets its path from `{{source}}`, which a user supplies, so `..` and a link can reach a file outside the intended folder',
      'Call `resolveWithin(root, input)` from `airlocks/fs.ts` on the value and pass the path it returns to `{{call}}`. Guide: https://github.com/better-effect/effect/blob/main/docs/migration/file-system-airlocks.md#resolvewithin',
    ],
  },
};
