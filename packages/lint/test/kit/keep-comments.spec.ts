import assert from 'node:assert';
import { describe, expect, it } from '@rstest/core';
import { defineRule, eslintCompatPlugin } from '@oxlint/plugins';
import type { ESTree, FixFn, Fixer, Rule } from '@oxlint/plugins';
import { Linter } from 'eslint';
import type { ESLint } from 'eslint';
import { RuleTester as OxlintRuleTester } from 'oxlint/plugins-dev';
import tseslint from 'typescript-eslint';
import { keepingComments } from '../../src/kit/keep-comments.ts';

type Fixing = (call: ESTree.CallExpression, source: string) => FixFn;

interface Edit {
  readonly lead?: string;
  readonly target: string;
  readonly write: string;
}

interface Probe {
  readonly fix?: Fixing;
  readonly offers?: readonly Fixing[];
}

interface Settings {
  readonly filename?: string;
  readonly directivesChecked?: boolean;
}

interface Report {
  readonly rule: string | null;
  readonly fixable: boolean;
  readonly offered: number;
}

interface CommentParser {
  parseForESLint(
    code: string,
    options: Readonly<Record<string, unknown>>,
  ): { readonly ast: { readonly comments: ReadonlyArray<{ readonly value: string }> } };
}

const commentParser = tseslint.parser as unknown as CommentParser;
const RULE_ID = 'probe/site';
const WITHHELD: readonly Report[] = [{ rule: RULE_ID, fixable: false, offered: 0 }];
const TSX = 'file.tsx';
const NEXT_LINE = '// eslint-disable-next-line no-undef\n';
const SAME_LINE = '// eslint-disable-line no-undef -- probe';

const replacing =
  (write: string): Fixing =>
  (call) =>
  (fixer) =>
    fixer.replaceText(call, write);

const editing =
  (...edits: readonly Edit[]): Fixing =>
  (_call, source) =>
    function* (fixer: Fixer) {
      for (const { lead = '', target, write } of edits) {
        const found = source.indexOf(`${lead}${target}`);
        assert(found >= 0, `no ${lead}${target} in the probe source`);
        const start = found + lead.length;
        yield fixer.replaceTextRange([start, start + target.length], write);
      }
    };

function probe({ fix, offers = [] }: Probe): Rule {
  return keepingComments(
    defineRule({
      meta: {
        type: 'suggestion',
        fixable: 'code',
        hasSuggestions: true,
        schema: [],
        messages: { site: 'site', offer: 'offer' },
      },
      createOnce(context) {
        return {
          CallExpression(call) {
            if (call.callee.type !== 'Identifier' || call.callee.name !== 'old') return;
            const source = context.sourceCode.text;
            context.report({
              node: call,
              messageId: 'site',
              ...(fix === undefined ? {} : { fix: fix(call, source) }),
              ...(offers.length === 0
                ? {}
                : {
                    suggest: offers.map((offer) => ({
                      messageId: 'offer',
                      fix: offer(call, source),
                    })),
                  }),
            });
          },
        };
      },
    }),
  );
}

const replacingProbe = (write: string): Rule => probe({ fix: replacing(write) });
const editingProbe = (...edits: readonly Edit[]): Rule => probe({ fix: editing(...edits) });

function configOf(rule: Rule, directivesChecked: boolean): Linter.Config[] {
  const plugin = eslintCompatPlugin({ meta: { name: 'probe' }, rules: { site: rule } });
  return [
    {
      files: ['**/*.ts', '**/*.tsx'],
      languageOptions: { parser: tseslint.parser, globals: { old: 'readonly', next: 'readonly' } },
      linterOptions: { reportUnusedDisableDirectives: directivesChecked ? 'error' : 'off' },
      plugins: { probe: plugin as unknown as ESLint.Plugin },
      rules: { [RULE_ID]: 'error', ...(directivesChecked ? { 'no-undef': 'error' } : {}) },
    },
  ];
}

function verified(rule: Rule, code: string, filename = 'file.ts'): Linter.LintMessage[] {
  return new Linter().verify(code, configOf(rule, false), filename);
}

function fixed(rule: Rule, code: string, settings: Settings = {}): Linter.FixReport {
  const { filename = 'file.ts', directivesChecked = false } = settings;
  return new Linter().verifyAndFix(code, configOf(rule, directivesChecked), filename);
}

const reportsOf = (messages: readonly Linter.LintMessage[]): Report[] =>
  messages.map((message) => ({
    rule: message.ruleId,
    fixable: message.fix !== undefined,
    offered: message.suggestions?.length ?? 0,
  }));

function outcome(
  rule: Rule,
  code: string,
  settings: Settings = {},
): { output: string; reports: readonly Report[] } {
  const { output, messages } = fixed(rule, code, settings);
  return { output, reports: reportsOf(messages) };
}

const untouched = (code: string): { output: string; reports: readonly Report[] } => ({
  output: code,
  reports: WITHHELD,
});

function commentValues(code: string, filename = 'file.ts'): string[] {
  const { ast } = commentParser.parseForESLint(code, {
    comment: true,
    filePath: filename,
    ecmaFeatures: { jsx: filename.endsWith('.tsx') },
  });
  return ast.comments.map((comment) => comment.value);
}

function offeredResult(rule: Rule, code: string): string {
  const offer = verified(rule, code)[0]?.suggestions?.[0];
  assert(offer !== undefined, 'the probe offered no suggestion');
  const [start, end] = offer.fix.range;
  return `${code.slice(0, start)}${offer.fix.text}${code.slice(end)}`;
}

describe('keepingComments', () => {
  it('[KM-01] writes a comment of the replaced call before the statement', () => {
    expect(fixed(replacingProbe('next(a)'), 'export const value = old(a /* why */);').output).toBe(
      '/* why */ export const value = next(a);',
    );
  });

  it('[KM-02] writes a line comment on its own line before the statement', () => {
    const { output } = fixed(replacingProbe('next(a)'), 'export const value = old(a // why\n);');
    expect(output).toBe('// why\nexport const value = next(a);');
    expect(commentValues(output)).toEqual([' why']);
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
    expect(probes.map((spec) => outcome(probe(spec), code))).toEqual(
      probes.map(() => untouched(code)),
    );
  });

  it('[KM-10] lets an error of the fix function reach the host', () => {
    const run = (): Linter.LintMessage[] =>
      verified(probe({ fix: () => () => assert.fail('probe fix failed') }), 'old(a /* why */);');
    expect(run).toThrow('probe fix failed');
  });

  it('[KM-11] behaves the same in the oxlint host', () => {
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
      withheld('next(a)', 'old(a /* @ts-ignore */);');
      withheld('next(dividend / divisor /* note */)', 'old(dividend, divisor /* note */);');
    }).not.toThrow();
  });

  it('[KM-12] returns a rule without createOnce as it is', () => {
    const plain: Rule = { create: () => ({}) };
    expect(keepingComments(plain)).toBe(plain);
  });

  it('[KM-13] does not take a string spelled like the comment for the comment', () => {
    const { output } = fixed(
      replacingProbe("next('/* note */', a)"),
      "const selected = old(/* note */ '/* note */', a);",
    );
    expect(output).toBe("/* note */ const selected = next('/* note */', a);");
    expect(commentValues(output)).toEqual([' note ']);
  });

  it('[KM-14] withholds a fix that would drop a same-line directive', () => {
    const code = `old(\n  missing, ${SAME_LINE}\n  1,\n);`;
    expect(outcome(replacingProbe('next(missing, 1)'), code, { directivesChecked: true })).toEqual(
      untouched(code),
    );
  });

  for (const directive of [
    '/* eslint-disable no-undef */',
    '// eslint-disable-next-line no-undef',
    '// oxlint-disable-line no-undef',
    '// rslint-disable-line no-undef',
    '// @ts-expect-error probe',
    '/* @ts-ignore */',
  ]) {
    it(`[KM-15] withholds a fix whose replaced range holds ${directive}`, () => {
      const code = `old(a, ${directive}\n  b);`;
      expect(outcome(replacingProbe('next(a, b)'), code)).toEqual(untouched(code));
    });
  }

  it('[KM-15] leaves out only the suggestion that replaces a range with a directive', () => {
    const rule = probe({
      offers: [replacing('next(a)'), (call) => (fixer) => fixer.insertTextBefore(call, 'void ')],
    });
    const offers = verified(rule, 'old(a /* @ts-ignore */);')[0]?.suggestions ?? [];
    expect(offers.map((offer) => offer.fix.text)).toEqual(['void ']);
  });

  it('[KM-16] never moves or rewrites a directive the replacement carries', () => {
    const code = `old(\n  missing, ${SAME_LINE}\n  1,\n);`;
    const writes = [
      `next(\n  missing,\n  1 ${SAME_LINE}\n)`,
      `next(\n  missing, ${SAME_LINE}\n  1,\n)`,
    ];
    expect(
      writes.map((write) => outcome(replacingProbe(write), code, { directivesChecked: true })),
    ).toEqual(writes.map(() => untouched(code)));
  });

  it('[KM-17] does not take a string with a bracket and the spelling for the comment', () => {
    const { output } = fixed(
      replacingProbe("next('(/* note */', a)"),
      "const selected = old(/* note */ '(/* note */', a);",
    );
    expect(output).toBe("/* note */ const selected = next('(/* note */', a);");
    expect(commentValues(output)).toEqual([' note ']);
  });

  it('[KM-18] tells template text from a comment in a template substitution', () => {
    const outputs = [
      fixed(replacingProbe('next(`/* note */ ${1}`, a)'), 'old(/* note */ `/* note */ ${1}`, a);'),
      fixed(replacingProbe('next(`x ${a /* in */} y`)'), 'old(`x ${a /* in */} y`);'),
    ].map((report) => report.output);
    expect(outputs).toEqual([
      '/* note */ next(`/* note */ ${1}`, a);',
      'next(`x ${a /* in */} y`);',
    ]);
    expect(outputs.map((output) => commentValues(output))).toEqual([[' note '], [' in ']]);
  });

  it('[KM-19] withholds a fix whose only spelling of the comment is in a regular expression', () => {
    const code = 'old(/* note */ a);';
    expect(outcome(replacingProbe('next(/[/* note */]/)'), code)).toEqual(untouched(code));
  });

  it('[KM-20] writes a line comment above a next-line directive so the directive still holds', () => {
    const { output, messages } = fixed(
      replacingProbe('next(missing, 1)'),
      `${NEXT_LINE}old(missing, // why\n  1);`,
      { directivesChecked: true },
    );
    expect(output).toBe(`// why\n${NEXT_LINE}next(missing, 1);`);
    expect(messages).toEqual([]);
  });

  it('[KM-21] withholds a fix that would push the statement off the line a directive covers', () => {
    const code = `${NEXT_LINE}missing(); old(1 // why\n);`;
    expect(outcome(replacingProbe('next(1)'), code, { directivesChecked: true })).toEqual(
      untouched(code),
    );
  });

  it('[KM-22] withholds a fix after a same-line directive earlier on the line', () => {
    const code = 'missing(); /* eslint-disable-line no-undef */ old(1 // why\n);';
    expect(outcome(replacingProbe('next(1)'), code, { directivesChecked: true })).toEqual(
      untouched(code),
    );
  });

  it('[KM-23] withholds a fix whose only spelling of the comment is JSX text', () => {
    const code = 'old(/* note */ a);';
    const writes = ['next(<é>/* note */</é>)', 'next(<p>/* note */</p>)'];
    expect(writes.map((write) => commentValues(write, TSX))).toEqual(writes.map(() => []));
    expect(writes.map((write) => outcome(replacingProbe(write), code, { filename: TSX }))).toEqual(
      writes.map(() => untouched(code)),
    );
  });

  it('[KM-24] withholds fix and suggestion when it cannot read as far as the comment', () => {
    const code = 'old(dividend, divisor /* note */);';
    const write = replacing('next(dividend / divisor /* note */)');
    expect(outcome(probe({ fix: write, offers: [write] }), code)).toEqual(untouched(code));
  });

  it('[KM-25] applies a replacement that carries the comment before a division', () => {
    const { output } = fixed(
      replacingProbe('next(/* note */ a, x / y)'),
      'old(/* note */ a, x, y);',
    );
    expect(output).toBe('next(/* note */ a, x / y);');
    expect(commentValues(output)).toEqual([' note ']);
  });

  it('[KM-26] writes a comment again when the replacement cannot hold it', () => {
    const { output } = fixed(replacingProbe('next(x / y)'), 'old(/* note */ x, y);');
    expect(output).toBe('/* note */ next(x / y);');
    expect(commentValues(output)).toEqual([' note ']);
  });

  it('[KM-27] does not count text written inside a template as a comment', () => {
    const code = 'old(`t`, a /* note */);';
    const rule = editingProbe(
      { target: 't', write: '/* note */' },
      { target: 'a /* note */', write: 'a' },
    );
    expect(outcome(rule, code)).toEqual(untouched(code));
  });

  it('[KM-28] does not count text written into markup as a comment', () => {
    const call = { target: 'old(/* note */ x)', write: 'next(x)' };
    const cases = [
      { code: 'const view = <a>t</a>; old(/* note */ x);', at: { lead: '<a>', target: 't' } },
      { code: 'const view = <a></a>; old(/* note */ x);', at: { lead: '<a>', target: '' } },
    ];
    expect(
      cases.map(({ code, at }) =>
        outcome(editingProbe({ ...at, write: '/* note */' }, call), code, { filename: TSX }),
      ),
    ).toEqual(cases.map(({ code }) => untouched(code)));
  });

  it('[KM-29] applies a fix inside a JSX expression container', () => {
    const { output } = fixed(
      replacingProbe('next(/* note */ x)'),
      'const view = <a b={1}>{old(/* note */ x)}</a>;',
      { filename: TSX },
    );
    expect(output).toBe('const view = <a b={1}>{next(/* note */ x)}</a>;');
    expect(commentValues(output, TSX)).toEqual([' note ']);
  });

  it('[KM-30] does not count text inserted at the end of a line comment as a comment', () => {
    const code = 'const k = 1; // side\nold(/* note */ x);';
    const rule = editingProbe(
      { lead: '// side', target: '', write: '/* note */' },
      { target: 'old(/* note */ x)', write: 'next(x)' },
    );
    expect(outcome(rule, code)).toEqual(untouched(code));
  });

  it('[KM-31] withholds two edits that would turn the comment into string text', () => {
    const code = 'old(/* note */ a);';
    const rule = editingProbe(
      { target: 'old(', write: "next('" },
      { target: '/* note */ a', write: "/* note */ a'" },
    );
    expect(outcome(rule, code)).toEqual(untouched(code));
    expect(commentValues(code)).toEqual([' note ']);
  });

  it('[KM-32] withholds a replacement whose line comment would swallow the next statement', () => {
    const code = 'old(// why\n  a); done();';
    expect(outcome(replacingProbe('next(a) // why'), code)).toEqual(untouched(code));
  });

  it('[KM-33] applies two edits that close what they open', () => {
    const rule = editingProbe(
      { target: 'old(', write: 'next(' },
      { target: '/* note */ a', write: '/* note */ b' },
    );
    const { output } = fixed(rule, 'old(/* note */ a, b);');
    expect(output).toBe('next(/* note */ b, b);');
    expect(commentValues(output)).toEqual([' note ']);
  });

  it('[KM-34] withholds two edits when one of them cannot be read to its end', () => {
    const code = 'old(/* note */ a, x);';
    const rule = editingProbe(
      { target: '/* note */ a', write: '/* note */ b' },
      { target: 'x', write: 'x / y' },
    );
    expect(outcome(rule, code)).toEqual(untouched(code));
  });

  it('[KM-35] withholds two edits that would turn the comment into template text', () => {
    const code = 'const s = `${old(/* note */ x)}`;';
    const rule = editingProbe(
      { target: 'old(', write: 'a}' },
      { target: '/* note */ x)', write: '/* note */ x${b' },
    );
    expect(outcome(rule, code)).toEqual(untouched(code));
  });

  it('[KM-36] withholds a replacement that would open a line comment after a division sign', () => {
    const code = 'const q = total /old(/* note */ x);';
    expect(outcome(replacingProbe('/* note */ next(x)'), code)).toEqual(untouched(code));
  });

  it('[KM-37] withholds edits that would turn an untouched division sign into a regex', () => {
    const code = 'const x = dividend / old(/* note */ divisor) /g;';
    const fix = editing(
      { target: 'dividend ', write: '' },
      { target: 'old(/* note */ divisor)', write: '[/* note */]' },
    );
    expect(outcome(probe({ fix, offers: [fix] }), code)).toEqual(untouched(code));
    expect(commentValues(code)).toEqual([' note ']);
  });

  it('[KM-38] withholds edits that would turn an untouched regex into an open comment', () => {
    const code = 'const s = [/[/*]/, old(/* note */ y)];';
    const rule = editingProbe(
      { target: '[', write: '[n ' },
      { target: 'old(/* note */ y)', write: '[/* note */ y]' },
    );
    expect(outcome(rule, code)).toEqual(untouched(code));
  });

  it('[KM-39] applies two edits with a slash inside a string between them', () => {
    const rule = editingProbe(
      { target: 'old(', write: 'next(' },
      { target: '/* note */ a', write: '/* note */ b' },
    );
    const { output } = fixed(rule, "old(x, '/', /* note */ a);");
    expect(output).toBe("next(x, '/', /* note */ b);");
    expect(commentValues(output)).toEqual([' note ']);
  });
});
