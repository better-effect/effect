/*
# Feature: lint/recipe-fix-text

Issue #329. The fix texts of `no-raw-throwing-call` and `suggest-extract` send the reader to the recipe in the agent guide, and say where the copy goes (`airlocks/`, or the workspace library of airlocks in a monorepo). `no-raw-throwing-call` also offers the inline airlock for a one-off call. The texts follow lint plan §3.2 rows 46 and 49. Only the text changes: no rule logic, report position, message id or message data.

The catalogue texts themselves (the `what` and `fix` of both rows and the `docRow` citations) are pinned in `packages/lint/test/catalogue.spec.ts` (`MESSAGE_CONTRACTS`, `DOC_ROWS`) and are not repeated here. These scenarios check what ESLint really reports: the final message, the rule id and the span. A scenario passes only when ESLint linted the file with the rule; a source ESLint cannot parse, or a file the config does not match, makes the helper `reportedDiagnostics` throw instead of returning an empty list.

Fixtures (JavaScript, default parser):

`RAW`, file `src/save.js`:
```js
import { airlock, op } from '@better-effect/core';
import { client } from '@aws-sdk/client-dynamodb';
export const save = op()(async () => {
  await client.send(cmd);
});
```

`INLINE`, file `src/save.js`: `RAW` with line 4 replaced by `  await airlock({ classify })((signal) => client.send(cmd, { abortSignal: signal }));`.

`THREE_COPIES`, file `src/pay.js`:
```js
import stripe from 'stripe-client';
export async function pay() {
  await stripe.charges.create({ amount: 1 });
  await stripe.charges.create({ amount: 2 });
  return stripe.charges.create({ amount: 3 });
}
```

`TWO_COPIES`, file `src/pay.js`: `THREE_COPIES` without the `return` line.

```gherkin
@lint @catalogue:49 @DL-05 @DL-29 @DL-43 @DL-49
Scenario: no-raw-throwing-call reports the recipe pointer on a raw SDK call in an op
  Given the file "src/save.js" with the source RAW
  And the rule "no-raw-throwing-call" is enabled at severity warn
  When ESLint runs
  Then it returns exactly one diagnostic
  And its rule id is "h/no-raw-throwing-call", at line 4, column 9, ending at line 4, column 25 (covering `client.send(cmd)`)
  And its message is "A third-party call inside an op does not go through an airlock, so its errors arrive untyped. Fix: Wrap it with the library's airlock (copy the recipe from the agent guide when one exists), or create `airlocks/<lib>.ts`; for a one-off call use an inline `airlock({ classify })((signal) => call(signal))`"
```

```gherkin
@lint @catalogue:46 @DL-05 @DL-43 @DL-49
Scenario: suggest-extract reports the recipe pointer on the third copy of a library call
  Given the file "src/pay.js" with the source THREE_COPIES
  And the rule "suggest-extract" is enabled at severity warn with default options and an empty registry
  When ESLint runs
  Then it returns exactly one diagnostic
  And its rule id is "h/suggest-extract", at line 5, column 10, ending at line 5, column 31 (covering the third callee `stripe.charges.create`)
  And its message is "The library call `stripe.charges.create` appears 3 times outside an airlock. Fix: create an airlock for the library: copy the recipe for that library from the agent guide into `airlocks/` (in a monorepo, into the workspace library of airlocks), and call that airlock"
  And the message holds no "{{" placeholder
```

```gherkin
@lint @catalogue:49 @DL-29
Scenario: the same SDK call inside an inline airlock is not reported
  Given the file "src/save.js" with the source INLINE
  And the rule "no-raw-throwing-call" is enabled at severity warn
  When ESLint runs
  Then it returns no diagnostic at all
```

```gherkin
@lint @catalogue:46
Scenario: two copies of a library call are not reported
  Given the file "src/pay.js" with the source TWO_COPIES
  And the rule "suggest-extract" is enabled at severity warn with default options and an empty registry
  When ESLint runs
  Then it returns no diagnostic at all
```

```gherkin
@lint
Scenario: a source ESLint cannot parse makes the helper throw (exceptional)
  Given the file "src/broken.js" with the source "const = ;"
  When the helper `reportedDiagnostics` runs a rule over it
  Then it throws an Error whose message holds "Parsing error"
```

```gherkin
@lint
Scenario: a file the config does not match makes the helper throw (exceptional)
  Given the file "src/save.md" with the source RAW
  When the helper `reportedDiagnostics` runs a rule over it
  Then it throws an Error whose message holds "No matching configuration"
```

Unit tests are generated from this BDD description.
*/

import { beforeEach, describe, expect, it } from '@rstest/core';
import { resetRegistries } from '../../src/kit/program-registry.ts';
import { noRawThrowingCallRule } from '../../src/rules/no-raw-throwing-call.ts';
import { suggestExtractRule } from '../../src/rules/suggest-extract.ts';
import { reportedDiagnostics } from '../support/options.ts';

const RAW = `import { airlock, op } from '@better-effect/core';
import { client } from '@aws-sdk/client-dynamodb';
export const save = op()(async () => {
  await client.send(cmd);
});
`;

const INLINE = `import { airlock, op } from '@better-effect/core';
import { client } from '@aws-sdk/client-dynamodb';
export const save = op()(async () => {
  await airlock({ classify })((signal) => client.send(cmd, { abortSignal: signal }));
});
`;

const THREE_COPIES = `import stripe from 'stripe-client';
export async function pay() {
  await stripe.charges.create({ amount: 1 });
  await stripe.charges.create({ amount: 2 });
  return stripe.charges.create({ amount: 3 });
}
`;

const TWO_COPIES = `import stripe from 'stripe-client';
export async function pay() {
  await stripe.charges.create({ amount: 1 });
  await stripe.charges.create({ amount: 2 });
}
`;

const RAW_THROWING_FIX =
  "Wrap it with the library's airlock (copy the recipe from the agent guide when one exists), or create `airlocks/<lib>.ts`; for a one-off call use an inline `airlock({ classify })((signal) => call(signal))`";

const REPEATED_RAW_CALL_FIX =
  'create an airlock for the library: copy the recipe for that library from the agent guide into `airlocks/` (in a monorepo, into the workspace library of airlocks), and call that airlock';

describe('lint/recipe-fix-text', () => {
  beforeEach(() => {
    resetRegistries();
  });

  it('[recipe-fix-text:1] no-raw-throwing-call reports the recipe pointer on a raw SDK call in an op', () => {
    expect(
      reportedDiagnostics('no-raw-throwing-call', noRawThrowingCallRule, RAW, 'src/save.js'),
    ).toEqual([
      {
        ruleId: 'h/no-raw-throwing-call',
        message: `A third-party call inside an op does not go through an airlock, so its errors arrive untyped. Fix: ${RAW_THROWING_FIX}`,
        line: 4,
        column: 9,
        endLine: 4,
        endColumn: 25,
      },
    ]);
  });

  it('[recipe-fix-text:2] suggest-extract reports the recipe pointer on the third copy of a library call', () => {
    const found = reportedDiagnostics(
      'suggest-extract',
      suggestExtractRule,
      THREE_COPIES,
      'src/pay.js',
    );
    expect(found).toEqual([
      {
        ruleId: 'h/suggest-extract',
        message: `The library call \`stripe.charges.create\` appears 3 times outside an airlock. Fix: ${REPEATED_RAW_CALL_FIX}`,
        line: 5,
        column: 10,
        endLine: 5,
        endColumn: 31,
      },
    ]);
    expect(found[0]?.message).not.toContain('{{');
  });

  it('[recipe-fix-text:3] the same SDK call inside an inline airlock is not reported', () => {
    expect(
      reportedDiagnostics('no-raw-throwing-call', noRawThrowingCallRule, INLINE, 'src/save.js'),
    ).toEqual([]);
  });

  it('[recipe-fix-text:4] two copies of a library call are not reported', () => {
    expect(
      reportedDiagnostics('suggest-extract', suggestExtractRule, TWO_COPIES, 'src/pay.js'),
    ).toEqual([]);
  });

  it('[recipe-fix-text:5] a source ESLint cannot parse makes the helper throw (exceptional)', () => {
    expect(() =>
      reportedDiagnostics(
        'no-raw-throwing-call',
        noRawThrowingCallRule,
        'const = ;',
        'src/broken.js',
      ),
    ).toThrow(/Parsing error/);
  });

  it('[recipe-fix-text:6] a file the config does not match makes the helper throw (exceptional)', () => {
    expect(() =>
      reportedDiagnostics('no-raw-throwing-call', noRawThrowingCallRule, RAW, 'src/save.md'),
    ).toThrow(/No matching configuration/);
  });
});
