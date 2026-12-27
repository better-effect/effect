import { describe, expect, it } from '@rstest/core';
import {
  TSX,
  commentValues,
  editing,
  editingProbe,
  fixed,
  offeredResult,
  outcome,
  probe,
  replacing,
  replacingProbe,
  untouched,
} from './keep-comments-support.ts';

describe('keepingComments', () => {
  it('[KM-13] does not take a string spelled like the comment for the comment', () => {
    const { output } = fixed(
      replacingProbe("next('/* note */', a)"),
      "const selected = old(/* note */ '/* note */', a);",
    );
    expect(output).toBe("/* note */ const selected = next('/* note */', a);");
    expect(commentValues(output)).toStrictEqual([' note ']);
  });

  it('[KM-17] does not take a string with a bracket and the spelling for the comment', () => {
    const { output } = fixed(
      replacingProbe("next('(/* note */', a)"),
      "const selected = old(/* note */ '(/* note */', a);",
    );
    expect(output).toBe("/* note */ const selected = next('(/* note */', a);");
    expect(commentValues(output)).toStrictEqual([' note ']);
  });

  it('[KM-18] tells template text from a comment in a template substitution', () => {
    const outputs = [
      fixed(replacingProbe('next(`/* note */ ${1}`, a)'), 'old(/* note */ `/* note */ ${1}`, a);'),
      fixed(replacingProbe('next(`x ${a /* in */} y`)'), 'old(`x ${a /* in */} y`);'),
    ].map((report) => report.output);
    expect(outputs).toStrictEqual([
      '/* note */ next(`/* note */ ${1}`, a);',
      'next(`x ${a /* in */} y`);',
    ]);
    expect(outputs.map((output) => commentValues(output))).toStrictEqual([[' note '], [' in ']]);
  });

  it('[KM-19] does not take a spelling inside a regular expression for the comment', () => {
    const { output } = fixed(replacingProbe('next(/[/* note */]/)'), 'old(/* note */ a);');
    expect(output).toBe('/* note */ next(/[/* note */]/);');
    expect(commentValues(output)).toStrictEqual([' note ']);
  });

  it('[KM-23] withholds a fix whose only spelling of the comment is JSX text', () => {
    const code = 'old(/* note */ a);';
    const writes = ['next(<é>/* note */</é>)', 'next(<p>/* note */</p>)'];
    expect(writes.map((write) => commentValues(write, TSX))).toStrictEqual(writes.map(() => []));
    expect(
      writes.map((write) => outcome(replacingProbe(write), code, { filename: TSX })),
    ).toStrictEqual(writes.map(() => untouched(code)));
  });

  it('[KM-24] applies fix and suggestion with the comment after a division', () => {
    const code = 'old(dividend, divisor /* note */);';
    const write = replacing('next(dividend / divisor /* note */)');
    const rule = probe({ fix: write, offers: [write] });
    const outputs = [fixed(rule, code).output, offeredResult(rule, code)];
    expect(outputs).toStrictEqual([
      'next(dividend / divisor /* note */);',
      'next(dividend / divisor /* note */);',
    ]);
    expect(outputs.map((output) => commentValues(output))).toStrictEqual([[' note '], [' note ']]);
  });

  it('[KM-25] applies a replacement that carries the comment before a division', () => {
    const { output } = fixed(
      replacingProbe('next(/* note */ a, x / y)'),
      'old(/* note */ a, x, y);',
    );
    expect(output).toBe('next(/* note */ a, x / y);');
    expect(commentValues(output)).toStrictEqual([' note ']);
  });

  it('[KM-26] writes a comment again when the replacement cannot hold it', () => {
    const { output } = fixed(replacingProbe('next(x / y)'), 'old(/* note */ x, y);');
    expect(output).toBe('/* note */ next(x / y);');
    expect(commentValues(output)).toStrictEqual([' note ']);
  });

  it('[KM-27] does not count text written inside a template as a comment', () => {
    const code = 'old(`t`, a /* note */);';
    const rule = editingProbe(
      { target: 't', write: '/* note */' },
      { target: 'a /* note */', write: 'a' },
    );
    expect(outcome(rule, code)).toStrictEqual(untouched(code));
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
    ).toStrictEqual(cases.map(({ code }) => untouched(code)));
  });

  it('[KM-29] applies a fix inside a JSX expression container', () => {
    const { output } = fixed(
      replacingProbe('next(/* note */ x)'),
      'const view = <a b={1}>{old(/* note */ x)}</a>;',
      { filename: TSX },
    );
    expect(output).toBe('const view = <a b={1}>{next(/* note */ x)}</a>;');
    expect(commentValues(output, TSX)).toStrictEqual([' note ']);
  });

  it('[KM-30] does not count text inserted at the end of a line comment as a comment', () => {
    const code = 'const k = 1; // side\nold(/* note */ x);';
    const rule = editingProbe(
      { lead: '// side', target: '', write: '/* note */' },
      { target: 'old(/* note */ x)', write: 'next(x)' },
    );
    expect(outcome(rule, code)).toStrictEqual(untouched(code));
  });

  it('[KM-31] withholds two edits that would turn the comment into string text', () => {
    const code = 'old(/* note */ a);';
    const rule = editingProbe(
      { target: 'old(', write: "next('" },
      { target: '/* note */ a', write: "/* note */ a'" },
    );
    expect(outcome(rule, code)).toStrictEqual(untouched(code));
    expect(commentValues(code)).toStrictEqual([' note ']);
  });

  it('[KM-32] withholds a replacement whose line comment would swallow the next statement', () => {
    const code = 'old(// why\n  a); done();';
    expect(outcome(replacingProbe('next(a) // why'), code)).toStrictEqual(untouched(code));
  });

  it('[KM-33] applies two edits that close what they open', () => {
    const rule = editingProbe(
      { target: 'old(', write: 'next(' },
      { target: '/* note */ a', write: '/* note */ b' },
    );
    const { output } = fixed(rule, 'old(/* note */ a, b);');
    expect(output).toBe('next(/* note */ b, b);');
    expect(commentValues(output)).toStrictEqual([' note ']);
  });

  it('[KM-34] applies several edits when one of them holds a division', () => {
    const rule = editingProbe(
      { target: 'old(', write: 'next(' },
      { target: '/* note */ a', write: '/* note */ b' },
      { target: 'x', write: 'x / y' },
    );
    const { output } = fixed(rule, 'old(/* note */ a, x);');
    expect(output).toBe('next(/* note */ b, x / y);');
    expect(commentValues(output)).toStrictEqual([' note ']);
  });

  it('[KM-35] withholds two edits that would turn the comment into template text', () => {
    const code = 'const s = `${old(/* note */ x)}`;';
    const rule = editingProbe(
      { target: 'old(', write: 'a}' },
      { target: '/* note */ x)', write: '/* note */ x${b' },
    );
    expect(outcome(rule, code)).toStrictEqual(untouched(code));
  });

  it('[KM-36] withholds a replacement that would open a line comment after a division sign', () => {
    const code = 'const q = total /old(/* note */ x);';
    expect(outcome(replacingProbe('/* note */ next(x)'), code)).toStrictEqual(untouched(code));
  });

  it('[KM-37] withholds edits that would turn an untouched division sign into a regex', () => {
    const code = 'const x = dividend / old(/* note */ divisor) /g;';
    const fix = editing(
      { target: 'dividend ', write: '' },
      { target: 'old(/* note */ divisor)', write: '[/* note */]' },
    );
    expect(outcome(probe({ fix, offers: [fix] }), code)).toStrictEqual(untouched(code));
    expect(commentValues(code)).toStrictEqual([' note ']);
  });

  it('[KM-38] withholds edits that would turn an untouched regex into an open comment', () => {
    const code = 'const s = [/[/*]/, old(/* note */ y)];';
    const rule = editingProbe(
      { target: '[', write: '[n ' },
      { target: 'old(/* note */ y)', write: '[/* note */ y]' },
    );
    expect(outcome(rule, code)).toStrictEqual(untouched(code));
  });

  it('[KM-39] applies two edits with a slash inside a string between them', () => {
    const rule = editingProbe(
      { target: 'old(', write: 'next(' },
      { target: '/* note */ a', write: '/* note */ b' },
    );
    const { output } = fixed(rule, "old(x, '/', /* note */ a);");
    expect(output).toBe("next(x, '/', /* note */ b);");
    expect(commentValues(output)).toStrictEqual([' note ']);
  });

  it('[KM-55] [regression] withholds a fix whose text before the comment cannot be read', () => {
    const code = 'old(/* note */ a);';
    const writes = ['next(a++ / b /* note */)', 'next(<p>{a / b}</p> /* note */)'];
    expect(
      writes.map((write) => outcome(replacingProbe(write), code, { filename: TSX })),
    ).toStrictEqual(writes.map(() => untouched(code)));
  });

  it('[KM-56] [regression] withholds two edits when one of them cannot be read to its end', () => {
    const code = 'old(/* note */ a, x);';
    const rule = editingProbe(
      { target: '/* note */ a', write: '/* note */ b' },
      { target: 'x', write: '(x) / y' },
    );
    expect(outcome(rule, code)).toStrictEqual(untouched(code));
  });
});
