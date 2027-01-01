# Work

The promise of a detached op that a run hands to `waitUntil`.

```dts
export type Work = Promise<Result<unknown, unknown>>;
```

## Examples

`Work` is the promise that the `waitUntil` function of a `RunContext` receives for each detached op. A host sets `waitUntil` to keep the process alive until that work has settled. `run` then returns without waiting for it.

```ts
import { strict as assert } from 'node:assert';
import { op, run } from '@better-effect/core';
import type { Work } from '@better-effect/core';

const sendMail = op('sendMail')(async () => 'sent');
const signUp = op('signUp')(async (ctx) => {
  ctx.waitUntil(sendMail);
  return 'created';
});

const pending: Work[] = [];
const waitUntil = (work: Work): void => {
  pending.push(work);
};

const result = await run(signUp, {}, { waitUntil });

assert.deepEqual(result, { kind: 'ok', value: 'created' });
assert.deepEqual(await Promise.all(pending), [{ kind: 'ok', value: 'sent' }]);
```

A failure of the detached op does not reject the `Work`. The promise resolves to a result of the kind `failure`:

```ts
import { strict as assert } from 'node:assert';
import { NamedError, op, run } from '@better-effect/core';
import type { Work } from '@better-effect/core';

class MailRefused extends NamedError('MailRefused') {}

const sendMail = op<{ errors: MailRefused }>('sendMail')(async ({ fail }) =>
  fail(new MailRefused()),
);
const signUp = op('signUp')(async (ctx) => {
  ctx.waitUntil(sendMail);
  return 'created';
});

const pending: Work[] = [];
const waitUntil = (work: Work): void => {
  pending.push(work);
};

const result = await run(signUp, {}, { waitUntil });
const [mail] = await Promise.all(pending);

assert.equal(result.kind, 'ok');
assert.equal(mail?.kind, 'failure');
```
