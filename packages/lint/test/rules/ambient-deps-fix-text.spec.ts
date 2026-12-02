/*
# Feature: lint/ambient-deps-fix-text

Issue #641. The fix text of `no-ambient-deps` sends the reader to the app's `deps.ts`, where the shared instance lives, and then to the op's declared deps, from which the op reads it. This is the decided app layout (DL-124) and follows lint plan §3.2 row 32. Only the text changes: no rule logic, report position, message id or message data.

The catalogue text itself (the `what` and `fix` of the row and its `docRow` citation) is pinned in `packages/lint/test/catalogue.spec.ts` (`MESSAGE_CONTRACTS`, `DOC_ROWS`) and is not repeated here. These scenarios check what ESLint really reports: the final message, the rule id and the span. An empty result means "linted and not reported", because the helper `reportedDiagnostics` throws on a diagnostic without a rule id (a parse error, or a file the config does not match).

Scenario 3 runs with the default options. There `process` is an unbound global from the default `globals` list, so the report comes from the list and not from the `process.env` fallback. The scenario proves the text of a read of an unbound global under the default configuration, and nothing about `globals`. That `process.env` stays reported when `process` is missing from a replaced `globals` list is proven by the existing option scenario in `packages/lint/test/rules/no-ambient-deps.spec.ts` (`globals: ['window']`).

Fixtures (JavaScript, default parser):

`AMBIENT`, file `src/load.js`:
```js
import { op } from '@better-effect/core';
import { createClient } from 'http-kit';
const client = createClient();
export const load = op()(async () => {
  return client.get('/users');
});
```

`VIA_DEPS`, file `src/load.js` (the same imports and the same module-level client as `AMBIENT`; only the place the op reads the client from differs):
```js
import { op } from '@better-effect/core';
import { createClient } from 'http-kit';
const client = createClient();
export const load = op()(async ({ deps }) => {
  return deps.client.get('/users');
});
```

`ENV`, file `src/db-url.js`:
```js
import { op } from '@better-effect/core';
export const dbUrl = op()(async () => {
  return process.env['DB_URL'];
});
```

```gherkin
@lint @catalogue:32 @DL-124 @DL-49 @QG-10
Scenario: a module-level client read in an op is reported with the deps.ts fix
  Given the file "src/load.js" with the source AMBIENT
  And the rule "no-ambient-deps" is enabled at severity warn with default options
  When ESLint runs
  Then it returns exactly one diagnostic
  And its rule id is "h/no-ambient-deps", at line 5, column 10, ending at line 5, column 16 (covering `client`)
  And its message is "An op reads `client`, a global or module-level singleton, instead of its deps, so the compiler cannot see the dependency. Fix: add it to the app's `deps.ts` and to the op's declared deps and read it from `deps`"
  And the message holds no "{{" placeholder
```

```gherkin
@lint @catalogue:32 @DL-124
Scenario: the same client read through deps is not reported
  Given the file "src/load.js" with the source VIA_DEPS
  And the rule "no-ambient-deps" is enabled at severity warn with default options
  When ESLint runs
  Then it returns no diagnostic at all
```

```gherkin
@lint @catalogue:32 @DL-124 @DL-49
Scenario: a process.env read in an op under the default globals gets the same deps.ts fix
  Given the file "src/db-url.js" with the source ENV
  And the rule "no-ambient-deps" is enabled at severity warn with default options
  When ESLint runs
  Then it returns exactly one diagnostic
  And its rule id is "h/no-ambient-deps", at line 3, column 10, ending at line 3, column 17 (covering `process`)
  And its message is "An op reads `process`, a global or module-level singleton, instead of its deps, so the compiler cannot see the dependency. Fix: add it to the app's `deps.ts` and to the op's declared deps and read it from `deps`"
```

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { noAmbientDepsRule } from '../../src/rules/no-ambient-deps.ts';
import { reportedDiagnostics } from '../support/options.ts';

const AMBIENT = `import { op } from '@better-effect/core';
import { createClient } from 'http-kit';
const client = createClient();
export const load = op()(async () => {
  return client.get('/users');
});
`;

const VIA_DEPS = `import { op } from '@better-effect/core';
import { createClient } from 'http-kit';
const client = createClient();
export const load = op()(async ({ deps }) => {
  return deps.client.get('/users');
});
`;

const ENV = `import { op } from '@better-effect/core';
export const dbUrl = op()(async () => {
  return process.env['DB_URL'];
});
`;

const AMBIENT_DEP_FIX =
  "add it to the app's `deps.ts` and to the op's declared deps and read it from `deps`";

/** The full message ESLint shows for a read of `name`. */
function messageFor(name: string): string {
  return `An op reads \`${name}\`, a global or module-level singleton, instead of its deps, so the compiler cannot see the dependency. Fix: ${AMBIENT_DEP_FIX}`;
}

describe('lint/ambient-deps-fix-text', () => {
  it('[ambient-deps-fix-text:1] a module-level client read in an op is reported with the deps.ts fix', () => {
    const found = reportedDiagnostics('no-ambient-deps', noAmbientDepsRule, AMBIENT, 'src/load.js');
    expect(found).toEqual([
      {
        ruleId: 'h/no-ambient-deps',
        message: messageFor('client'),
        line: 5,
        column: 10,
        endLine: 5,
        endColumn: 16,
      },
    ]);
    expect(found[0]?.message).not.toContain('{{');
  });

  it('[ambient-deps-fix-text:2] the same client read through deps is not reported', () => {
    expect(
      reportedDiagnostics('no-ambient-deps', noAmbientDepsRule, VIA_DEPS, 'src/load.js'),
    ).toEqual([]);
  });

  it('[ambient-deps-fix-text:3] a process.env read in an op under the default globals gets the same deps.ts fix', () => {
    expect(reportedDiagnostics('no-ambient-deps', noAmbientDepsRule, ENV, 'src/db-url.js')).toEqual(
      [
        {
          ruleId: 'h/no-ambient-deps',
          message: messageFor('process'),
          line: 3,
          column: 10,
          endLine: 3,
          endColumn: 17,
        },
      ],
    );
  });
});
