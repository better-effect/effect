import assert from 'node:assert';
import { describe, expect, it } from '@rstest/core';
import { defineRule, eslintCompatPlugin } from '@oxlint/plugins';
import type { Rule } from '@oxlint/plugins';
import type { Linter } from 'eslint';
import { RuleTester as OxlintRuleTester } from 'oxlint/plugins-dev';
import { keepingComments } from '../../src/kit/keep-comments.ts';
import {
  IGNORE_COMMENT,
  NEXT_LINE,
  RANGE_DIRECTIVES,
  SAME_LINE,
  SAME_LINE_BLOCK,
  commentValues,
  editingProbe,
  fixed,
  offeredResult,
  outcome,
  probe,
  replacing,
  replacingProbe,
  untouched,
  verified,
} from './keep-comments-support.ts';
import type { Probe } from './keep-comments-support.ts';

describe('keepingComments', () => {
  it('[KM-01] writes a comment of the replaced call before the statement', () => {
    expect(fixed(replacingProbe('next(a)'), 'export const value = old(a /* why */);').output).toBe(
      '/* why */ export const value = next(a);',
    );
  });

  it('[KM-02] writes a line comment on its own line before the statement', () => {
    const { output } = fixed(replacingProbe('next(a)'), 'export const value = old(a // why\n);');
    expect(output).toBe('// why\nexport const value = next(a);');
    expect(commentValues(output)).toStrictEqual([' why']);
  });

  it('[KM-03] does not write a comment again when the replacement already holds it', () => {
    expect(fixed(replacingProbe('next(a /* why */)'), 'old(a /* why */);').output).toBe(
      'next(a /* why */);',
    );
  });

  it('[KM-04] leaves a comment outside every replaced range where it was', () => {
    expect(fixed(replacingProbe('next(a)'), '/* kept */ old(a);').output).toBe(
      '/* kept */ next(a);',
    );
  });

  it('[KM-05] writes each comment of a two-statement fix before its own statement', () => {
    const rule = editingProbe(
      { target: 'old(a /* one */)', write: 'next(a)' },
      { target: 'second(b /* two */)', write: 'other(b)' },
    );
    expect(fixed(rule, 'old(a /* one */);\nsecond(b /* two */);').output).toBe(
      '/* one */ next(a);\n/* two */ other(b);',
    );
  });

  it('[KM-06] keeps two equal comments when the replacement holds the text once', () => {
    expect(fixed(replacingProbe('next(/* n */ a, b)'), 'old(/* n */ a, /* n */ b);').output).toBe(
      '/* n */ next(/* n */ a, b);',
    );
  });

  it('[KM-07] writes a comment of a returned value before the return statement', () => {
    const code = 'function f() {\n  return old(a /* first\n  second */);\n}';
    expect(fixed(replacingProbe('next(a)'), code).output).toBe(
      'function f() {\n  /* first\n  second */ return next(a);\n}',
    );
  });

  it('[KM-08] keeps the comment in the result of an applied suggestion', () => {
    const rule = probe({ offers: [replacing('next(a)')] });
    expect(offeredResult(rule, 'export const value = old(a /* why */);')).toBe(
      '/* why */ export const value = next(a);',
    );
  });

  it('[KM-09] still reports and changes nothing without a fix or with an empty one', () => {
    const code = 'old(a /* why */);';
    const probes: readonly Probe[] = [{}, { fix: () => () => null }, { fix: () => () => [] }];
    expect(probes.map((spec) => outcome(probe(spec), code))).toStrictEqual(
      probes.map(() => untouched(code)),
    );
  });

  it('[KM-10] lets an error of the fix function reach the host', () => {
    const run = (): Linter.LintMessage[] =>
      verified(probe({ fix: () => () => assert.fail('probe fix failed') }), 'old(a /* why */);');
    expect(run).toThrow('probe fix failed');
  });

  it('[KM-11] [regression] behaves the same in the oxlint host', () => {
    OxlintRuleTester.describe = (_title, run) => {
      run();
    };
    OxlintRuleTester.it = (_title, run) => {
      run();
    };
    const tester = new OxlintRuleTester({
      eslintCompat: true,
      languageOptions: { parserOptions: { lang: 'ts' } },
    });
    const withheld = (write: string, code: string): void => {
      tester.run('withheld', probe({ fix: replacing(write), offers: [replacing(write)] }), {
        valid: [],
        invalid: [{ code, output: null, errors: [{ messageId: 'site', suggestions: null }] }],
      });
    };
    expect(() => {
      tester.run('kept', replacingProbe('next(a)'), {
        valid: [],
        invalid: [
          {
            code: 'export const value = old(a /* why */);',
            output: '/* why */ export const value = next(a);',
            errors: [{ messageId: 'site' }],
          },
        ],
      });
      withheld('next(a)', `old(a ${IGNORE_COMMENT});`);
      withheld('next(a++ / divisor /* note */)', 'old(dividend, divisor /* note */);');
    }).not.toThrow();
  });

  it('[KM-12] returns a rule without createOnce as it is', () => {
    const plain: Rule = { create: () => ({}) };
    expect(keepingComments(plain)).toBe(plain);
  });

  it('[KM-14] withholds a fix that would drop a same-line directive', () => {
    const code = `old(\n  missing, ${SAME_LINE}\n  1,\n);`;
    expect(
      outcome(replacingProbe('next(missing, 1)'), code, { directivesChecked: true }),
    ).toStrictEqual(untouched(code));
  });

  for (const directive of RANGE_DIRECTIVES) {
    it(`[KM-15] withholds a fix whose replaced range holds ${directive}`, () => {
      const code = `old(a, ${directive}\n  b);`;
      expect(outcome(replacingProbe('next(a, b)'), code)).toStrictEqual(untouched(code));
    });
  }

  it('[KM-15] leaves out only the suggestion that replaces a range with a directive', () => {
    const rule = probe({
      offers: [replacing('next(a)'), (call) => (fixer) => fixer.insertTextBefore(call, 'void ')],
    });
    const offers = verified(rule, `old(a ${IGNORE_COMMENT});`)[0]?.suggestions ?? [];
    expect(offers.map((offer) => offer.fix.text)).toStrictEqual(['void ']);
  });

  it('[KM-16] never moves or rewrites a directive the replacement carries', () => {
    const code = `old(\n  missing, ${SAME_LINE}\n  1,\n);`;
    const writes = [
      `next(\n  missing,\n  1 ${SAME_LINE}\n)`,
      `next(\n  missing, ${SAME_LINE}\n  1,\n)`,
    ];
    expect(
      writes.map((write) => outcome(replacingProbe(write), code, { directivesChecked: true })),
    ).toStrictEqual(writes.map(() => untouched(code)));
  });

  it('[KM-20] writes a line comment above a next-line directive so the directive still holds', () => {
    const { output, messages } = fixed(
      replacingProbe('next(missing, 1)'),
      `${NEXT_LINE}old(missing, // why\n  1);`,
      { directivesChecked: true },
    );
    expect(output).toBe(`// why\n${NEXT_LINE}next(missing, 1);`);
    expect(messages).toStrictEqual([]);
  });

  it('[KM-21] withholds a fix that would push the statement off the line a directive covers', () => {
    const code = `${NEXT_LINE}missing(); old(1 // why\n);`;
    expect(outcome(replacingProbe('next(1)'), code, { directivesChecked: true })).toStrictEqual(
      untouched(code),
    );
  });

  it('[KM-22] withholds a fix after a same-line directive earlier on the line', () => {
    const code = `missing(); ${SAME_LINE_BLOCK} old(1 // why\n);`;
    expect(outcome(replacingProbe('next(1)'), code, { directivesChecked: true })).toStrictEqual(
      untouched(code),
    );
  });

  it('[KM-40] keeps a comment for a rule object that already carries create', () => {
    const loaded = defineRule({
      meta: { type: 'suggestion', fixable: 'code', schema: [], messages: { site: 'site' } },
      createOnce(context) {
        return {
          CallExpression(call) {
            if (call.callee.type !== 'Identifier' || call.callee.name !== 'old') return;
            context.report({ node: call, messageId: 'site', fix: replacing('next(a)')(call, '') });
          },
        };
      },
    });
    eslintCompatPlugin({ meta: { name: 'loaded' }, rules: { site: loaded } });
    expect(loaded).toHaveProperty('create');
    expect(fixed(keepingComments(loaded), 'export const value = old(a /* why */);').output).toBe(
      '/* why */ export const value = next(a);',
    );
  });
});
