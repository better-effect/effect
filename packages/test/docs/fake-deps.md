# fakeDeps

Builds the deps of a test from its scripted members; a call of any other throws `Unimplemented`.

```dts
export declare function fakeDeps<D extends object>(scripted?: FakeDepsInput<NoInfer<D>>): D;
```

## Examples

Script only the members that the test needs:

```ts
import { strict as assert } from 'node:assert';
import { op, run } from '@better-effect/core';
import { Unimplemented, assertOk, fakeDeps } from '@better-effect/test';

interface ShopDeps {
  readonly users: { readonly emailOf: (id: string) => Promise<string> };
  readonly mail: { readonly send: (to: string) => Promise<void> };
}

const emailOf = op<{ deps: ShopDeps }>('emailOf')(async ({ deps }) => deps.users.emailOf('1'));
const greet = op<{ deps: ShopDeps }>('greet')(async ({ deps }) =>
  deps.mail.send(await deps.users.emailOf('1')),
);

const deps = fakeDeps<ShopDeps>({
  users: { emailOf: async () => Promise.resolve('ada@example.com') },
});

assert.equal(assertOk(await run(emailOf, deps)), 'ada@example.com');

const outcome = await run(greet, deps);
assert.ok(outcome.kind === 'defect' && outcome.defect instanceof Unimplemented);
assert.equal(outcome.defect.path, 'mail.send');
```

- Reading a member that is not scripted does not throw. Calling it throws, and `for await` over it rejects on the first item.
- Only the deps and the members of a plain object port are checked. A scripted value, such as a class instance or a nested object, is the one that the test gave.
- A copy such as `{ ...deps }` holds only the scripted deps. `provide` makes such a copy.
- `then`, `toJSON`, `asymmetricMatch`, a symbol key and a name of `Object.prototype` such as `toString` never name a missing member, so a fake can be awaited and printed.
