# airlockSync

Runs a synchronous call and returns its value as `ok`, a throw that `toFailure` maps as `failure`, and a throw that it does not map as `defect`.

```dts
export declare function airlockSync<A, E>(call: () => A, toFailure: (thrown: unknown) => E | undefined): SyncResult<A, E>;
```

## Examples

Use `airlockSync` for a synchronous call, and use [`airlock`](./airlock.md) inside an op when the call can reject or needs retries. The result is a [`SyncResult`](./sync-result.md).

Put this module in `src/airlocks/json.ts` of your project. It maps only a `SyntaxError` to a failure, so every other throw stays a defect. The parsed value stays `unknown`, because parsing does not validate a schema.

```ts
import { strict as assert } from 'node:assert';
import { airlockSync, NamedError, panic } from '@better-effect/core';
import type { SyncResult } from '@better-effect/core';

class InvalidJSON extends NamedError('InvalidJSON') {}

function parseJSON(
  text: string,
  reviver?: (key: string, value: unknown) => unknown,
): SyncResult<unknown, InvalidJSON> {
  return airlockSync(
    (): unknown => JSON.parse(text, reviver),
    (thrown) => (thrown instanceof SyntaxError ? new InvalidJSON() : undefined),
  );
}

const invalid = parseJSON('{');
assert.ok(invalid.kind === 'failure');
assert.ok(invalid.error instanceof InvalidJSON);
assert.equal(invalid.error.name, 'InvalidJSON');

assert.deepEqual(parseJSON('{}'), { kind: 'ok', value: {} });

const bug = new TypeError('the reviver has a bug');
const broken = parseJSON('{}', () => panic(bug));
assert.ok(broken.kind === 'defect');
assert.equal(broken.defect, bug);
```
