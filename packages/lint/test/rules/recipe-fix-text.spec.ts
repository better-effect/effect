import { describe, expect, it } from '@rstest/core';
import type { YagniRule } from '../../src/kit/create-rule.ts';
import { rules } from '../../src/rules/index.ts';
import { createSuggestExtractRule } from '../../src/rules/suggest-extract.ts';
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

const RAW_LIBRARY_MESSAGE =
  "Inside an op, a promise from an npm package is awaited directly, so its errors are untyped and the signal is not passed. Fix: Wrap it in the library's airlock so errors are typed and the signal is passed: reuse one from `airlocks/`, copy the recipe from the agent guide when one exists, or create `airlocks/<lib>.ts`; for a one-off call use an inline `airlock({ classify })((signal) => call(signal))`";

const ID = 'no-raw-library-call';

function registered(): YagniRule {
  const rule = rules[ID];
  if (rule === undefined) return expect.unreachable(`the rule ${ID} is not registered`);
  return rule;
}

const REPEATED_RAW_CALL_FIX =
  'create an airlock for the library: copy the recipe for that library from the agent guide into `airlocks/` (in a monorepo, into the workspace library of airlocks), and call that airlock. The rule reads names, not types: a call named `is` plus a capital letter on the `typescript` package, such as `ts.isIdentifier`, and a member listed in the `pureMembers` option are not counted';

describe('lint/recipe-fix-text', () => {
  it('[recipe-fix-text:1] no-raw-library-call reports the recipe pointer on a raw SDK call in an op', () => {
    expect(reportedDiagnostics(ID, registered(), RAW, 'src/save.js')).toStrictEqual([
      {
        ruleId: 'h/no-raw-library-call',
        message: RAW_LIBRARY_MESSAGE,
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
      createSuggestExtractRule(),
      THREE_COPIES,
      'src/pay.js',
    );
    expect(found).toStrictEqual([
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
    expect(reportedDiagnostics(ID, registered(), INLINE, 'src/save.js')).toStrictEqual([]);
  });

  it('[recipe-fix-text:4] two copies of a library call are not reported', () => {
    expect(
      reportedDiagnostics('suggest-extract', createSuggestExtractRule(), TWO_COPIES, 'src/pay.js'),
    ).toStrictEqual([]);
  });

  it('[recipe-fix-text:5] a source ESLint cannot parse makes the helper throw (exceptional)', () => {
    const rule = registered();

    expect(() => reportedDiagnostics(ID, rule, 'const = ;', 'src/broken.js')).toThrow(
      /Parsing error/,
    );
  });

  it('[recipe-fix-text:6] a file the config does not match makes the helper throw (exceptional)', () => {
    const rule = registered();

    expect(() => reportedDiagnostics(ID, rule, RAW, 'src/save.md')).toThrow(
      /No matching configuration/,
    );
  });
});
