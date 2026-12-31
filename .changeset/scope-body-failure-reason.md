---
'@better-effect/kernel': patch
'@better-effect/core': patch
---

When the body of a `scope` fails with `ctx.fail` or through `ctx.use`, its children get that failure as `signal.reason`. The same holds when the failure comes through a nested scope, `all` or `allSettled`. Before, they got an internal object, and a child that threw its abort reason again ended the run as a defect in place of the failure. A child that throws its abort reason again now ends `aborted` for every reason, also for `NaN`, a `SuppressedError` and a proxy that throws. After a failure of `undefined`, `all` no longer counts the abort of another child as a defect, and no longer loses a thrown `undefined`. When an abort listener of a child aborts the caller, `all` and `allSettled` still end with the first failure, and every child sees that failure. `scope`, `timeout` and `wire` now follow a caller abort also when another listener stopped its event, and ignore an `abort` event that is sent by hand. A `timeout` that has ended leaves no listener for its caller while the op still runs.
