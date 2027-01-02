import { describe, expect, it } from '@rstest/core';
import {
  DISABLE_RANGE,
  ENABLE_RANGE,
  EXPECT_ERROR_LINE,
  NEXT_LINE,
  NUMBERS_NEXT_LINE,
  SAME_LINE,
  editingProbe,
  outcome,
  probe,
  replacing,
  replacingProbe,
  untouched,
} from './keep-comments-support.ts';
import type { Edit, Report } from './keep-comments-support.ts';

const CHECKED = { directivesChecked: true } as const;
const SPREAD = 'next(\n  missing,\n  1,\n)';
const EMOJI_COUNT = 20;
const EMOJI = '😀'.repeat(EMOJI_COUNT);

const appliedAs = (output: string): { output: string; reports: readonly Report[] } => ({
  output,
  reports: [],
});

const replaced = (code: string, write: string): { output: string; reports: readonly Report[] } =>
  outcome(replacingProbe(write), code, CHECKED);

const edited = (
  code: string,
  ...edits: readonly Edit[]
): { output: string; reports: readonly Report[] } => outcome(editingProbe(...edits), code, CHECKED);

const insertedBelow = (
  directive: string,
  write: string,
): { output: string; reports: readonly Report[] } =>
  outcome(
    editingProbe(
      { lead: directive.trimEnd(), target: '', write },
      { target: 'old(a)', write: 'next(a)' },
    ),
    `${directive}old(a);`,
  );

describe('keepingComments directives', () => {
  it('[KM-58] applies a replacement that holds a same-line directive and its line unchanged', () => {
    const code = `old(\n  missing, ${SAME_LINE}\n  1,\n);`;
    const write = `next(\n  missing, ${SAME_LINE}\n  1,\n)`;
    expect(replaced(code, write)).toStrictEqual(appliedAs(`${write};`));
  });

  it('[KM-59] applies a replacement that holds a next-line directive and the line below it unchanged', () => {
    const code = `old(\n  ${NEXT_LINE}  missing,\n  1,\n);`;
    const write = `next(\n  ${NEXT_LINE}  missing,\n  1,\n)`;
    expect(replaced(code, write)).toStrictEqual(appliedAs(`${write};`));
  });

  it('[KM-60] [regression] withholds when the line below a held next-line directive gains or loses code', () => {
    const code = `old(\n  ${NEXT_LINE}  missing,\n  1,\n);`;
    const writes = [`next(\n  ${NEXT_LINE}  missing, 1,\n)`, `next(\n  ${NEXT_LINE}  1,\n)`];
    expect(writes.map((write) => replaced(code, write))).toStrictEqual(
      writes.map(() => untouched(code)),
    );
  });

  it('[KM-61] applies a replacement whose text from a disable on is unchanged', () => {
    const alone = {
      code: `old(1,\n  ${DISABLE_RANGE}\n  missing);`,
      write: `next(1,\n  ${DISABLE_RANGE}\n  missing)`,
    };
    const paired = {
      code: `old(\n  ${DISABLE_RANGE}\n  missing,\n  ${ENABLE_RANGE}\n  1,\n);`,
      write: `next(\n  ${DISABLE_RANGE}\n  missing,\n  ${ENABLE_RANGE}\n  1,\n)`,
    };
    const cases = [alone, paired];
    expect(cases.map(({ code, write }) => replaced(code, write))).toStrictEqual(
      cases.map(({ write }) => appliedAs(`${write};`)),
    );
  });

  it('[KM-62] [regression] withholds a held disable with changed text after it, and a held enable without its disable', () => {
    const disabled = {
      code: `old(1,\n  ${DISABLE_RANGE}\n  missing);`,
      write: `next(1,\n  ${DISABLE_RANGE}\n  missing,\n  2)`,
    };
    const enabled = {
      code: `${DISABLE_RANGE}\nold(\n  missing,\n  ${ENABLE_RANGE}\n  1,\n);`,
      write: `next(\n  missing,\n  ${ENABLE_RANGE}\n  1,\n)`,
    };
    const cases = [disabled, enabled];
    expect(cases.map(({ code, write }) => replaced(code, write))).toStrictEqual(
      cases.map(({ code }) => untouched(code)),
    );
  });

  it('[KM-63] withholds fix and suggestion when a governed call is spread over several lines', () => {
    const code = `${NEXT_LINE}old(missing, 1);`;
    const rule = probe({ fix: replacing(SPREAD), offers: [replacing(SPREAD)] });
    expect(outcome(rule, code, CHECKED)).toStrictEqual(untouched(code));
  });

  it('[KM-64] [regression] applies a call that opens an object while the governed argument stays', () => {
    const code = `${NEXT_LINE}old(missing);`;
    const write = 'next(missing, {\n  retries: 1,\n})';
    expect(replaced(code, write)).toStrictEqual(appliedAs(`${NEXT_LINE}${write};`));
  });

  it('[KM-65] withholds two edits that write a new statement between a directive and its statement', () => {
    const code = `${NEXT_LINE}old(missing);`;
    expect(
      edited(
        code,
        { lead: NEXT_LINE, target: '', write: 'const value = 1;\n' },
        { target: 'old(missing)', write: 'next(missing)' },
      ),
    ).toStrictEqual(untouched(code));
  });

  it('[KM-66] withholds when a call before a same-line directive becomes several lines', () => {
    const code = `old(missing, 1); ${SAME_LINE}`;
    expect(replaced(code, SPREAD)).toStrictEqual(untouched(code));
  });

  it('[KM-67] withholds when no governed word is left below a next-line directive', () => {
    const code = `${NEXT_LINE}old(missing);`;
    expect(replaced(code, 'next(1)')).toStrictEqual(untouched(code));
  });

  it('[KM-68] withholds when an argument of the second line would move onto the governed line', () => {
    const code = `${NEXT_LINE}old(missing,\n  other);`;
    expect(replaced(code, 'next(missing, other)').output).toBe(code);
  });

  it('[KM-69] reads a line comment below a directive as each tool does', () => {
    const typed = `${EXPECT_ERROR_LINE}// note\nold(missing, 1);`;
    const linted = `${NEXT_LINE}// note\nold(missing, 1);`;
    expect(replaced(typed, SPREAD).output).toBe(typed);
    expect(replaced(linted, SPREAD).output).toContain(`// note\n${SPREAD};`);
  });

  it('[KM-70] withholds two edits that move code from after a range directive to before it', () => {
    const code = `old(1);\n${DISABLE_RANGE}\nmissing;`;
    expect(
      edited(
        code,
        { target: 'old(1)', write: 'next(missing)' },
        { target: 'missing;', write: 'next;' },
      ),
    ).toStrictEqual(untouched(code));
  });

  it('[KM-71] [regression] applies two edits when an import names a word the governed line loses', () => {
    const code = `import { a } from 'x';\n${NEXT_LINE}old(missing, a);`;
    expect(
      edited(
        code,
        { target: 'import { a }', write: 'import { a, b }' },
        { target: 'old(missing, a)', write: 'next(missing)' },
      ),
    ).toStrictEqual(appliedAs(`import { a, b } from 'x';\n${NEXT_LINE}next(missing);`));
  });

  it('[KM-72] withholds when a governed number would leave its line', () => {
    const code = `${NUMBERS_NEXT_LINE}const value = old(42);`;
    expect(outcome(replacingProbe('next(\n  42,\n)'), code)).toStrictEqual(untouched(code));
  });

  it('[KM-73] [regression] withholds two edits that move code to before a held disable', () => {
    const code = `old(1,\n  ${DISABLE_RANGE}\n  2);\nmissing;`;
    expect(
      edited(
        code,
        {
          target: `old(1,\n  ${DISABLE_RANGE}\n  2)`,
          write: `next(missing,\n  ${DISABLE_RANGE}\n  2)`,
        },
        { target: 'missing;', write: 'next;' },
      ),
    ).toStrictEqual(untouched(code));
  });

  it('[KM-57] withholds two edits that move a number out of the governed side of a range', () => {
    const disabled = {
      code: `old(1);\n${DISABLE_RANGE}\nnext(42);`,
      edits: [
        { target: 'old(1)', write: 'next(42)' },
        { target: 'next(42)', write: 'next()' },
      ],
    };
    const enabled = {
      code: `${DISABLE_RANGE}\nnext(42);\n${ENABLE_RANGE}\nold(1);`,
      edits: [
        { target: 'next(42)', write: 'next()' },
        { target: 'old(1)', write: 'next(42)' },
      ],
    };
    const cases = [disabled, enabled];
    expect(cases.map(({ code, edits }) => outcome(editingProbe(...edits), code))).toStrictEqual(
      cases.map(({ code }) => untouched(code)),
    );
  });

  it('[KM-74] [regression] applies an insertion of blank or comment lines below a TypeScript directive', () => {
    const writes = ['\n// note', '\n', '\n \t\n\t// note'];
    expect(writes.map((write) => insertedBelow(EXPECT_ERROR_LINE, write))).toStrictEqual(
      writes.map((write) => appliedAs(`${EXPECT_ERROR_LINE.trimEnd()}${write}\nnext(a);`)),
    );
  });

  it('[KM-75] [regression] withholds an insertion of code, of a block comment, or below a lint directive', () => {
    const cases = [
      { directive: EXPECT_ERROR_LINE, write: '\nconst value = 1;' },
      { directive: EXPECT_ERROR_LINE, write: '\n/* note */' },
      { directive: NEXT_LINE, write: '\n// note' },
    ];
    expect(cases.map(({ directive, write }) => insertedBelow(directive, write))).toStrictEqual(
      cases.map(({ directive }) => untouched(`${directive}old(a);`)),
    );
  });

  it('[KM-76] withholds an insertion of a second TypeScript directive', () => {
    const second = EXPECT_ERROR_LINE.trimEnd();
    const writes = [`\n${second}`, `\n// note\n${second}`];
    expect(writes.map((write) => insertedBelow(EXPECT_ERROR_LINE, write))).toStrictEqual(
      writes.map(() => untouched(`${EXPECT_ERROR_LINE}old(a);`)),
    );
  });

  it('[KM-77] withholds a line break inside a line comment below a TypeScript directive', () => {
    const code = `${EXPECT_ERROR_LINE}// note te\n[\n  old(a)\n];`;
    const rule = editingProbe(
      { lead: `${EXPECT_ERROR_LINE}// note `, target: '', write: '\n' },
      { target: 'old(a)', write: 'next(a)' },
    );
    expect(outcome(rule, code)).toStrictEqual(untouched(code));
  });

  it('[KM-78] withholds an inserted line with a space that not every TypeScript version skips', () => {
    const writes = ['\n\u00A0// note', '\n\uFEFF// note', '\n\v// note'];
    expect(writes.map((write) => insertedBelow(EXPECT_ERROR_LINE, write))).toStrictEqual(
      writes.map(() => untouched(`${EXPECT_ERROR_LINE}old(a);`)),
    );
  });

  it('[KM-96] [regression] withholds two edits after an emoji line comment', () => {
    const target = `old(1,\n  ${DISABLE_RANGE}\n  2)`;
    const code = `// 😀\n${target};\nmissing;`;
    const rule = editingProbe(
      { target, write: `next(missing,\n  ${DISABLE_RANGE}\n  2)` },
      { target: 'missing;', write: 'next;' },
    );
    expect(outcome(rule, code, CHECKED)).toStrictEqual(untouched(code));
  });

  it('[KM-97] [regression] withholds a split call after twenty emoji in a line comment', () => {
    const code = `// ${EMOJI}\n${NEXT_LINE}old(missing, 1);`;
    expect(replaced(code, SPREAD)).toStrictEqual(untouched(code));
  });

  it('[KM-98] [regression] withholds a split call with twenty emoji in its replacement comment', () => {
    const code = `${NEXT_LINE}old(missing);`;
    const write = `next(/* ${EMOJI} */\n  missing,\n)`;
    expect(replaced(code, write)).toStrictEqual(untouched(code));
  });
});
