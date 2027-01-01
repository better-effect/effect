import { describe, expect, it } from '@rstest/core';
import { markerKeyOfLine } from '@better-effect/zf-process-rules';
import { ADVICE, WRITTEN, plainText, queueBodyOf, sameQueue } from '../src/queue-body.ts';
import { QUEUE_PARTS } from '../src/queue-body.ts';
import type { WaitFacts } from '../src/waits.ts';
const AT = '2026-12-24T11:00:00Z';
const waitOf = (number: number, over: Partial<WaitFacts> = {}): WaitFacts => ({
  number,
  url: `u/${String(number)}`,
  blocking: 0,
  part: 'Questions',
  said: `question ${String(number)}`,
  title: '',
  more: [],
  ...over,
});
const body = (waits: readonly WaitFacts[], gates: readonly string[] = [], old = '') =>
  queueBodyOf({ at: AT, waits, gates, old });
const gated = (n: number) =>
  waitOf(n, { said: 'may frozen-paths change?', title: 'may frozen-paths change?' });

type Random = (below: number) => number;

function randomOf(seed: number): Random {
  let state = seed;
  return (below) => {
    state = (state * 48_271) % 2_147_483_647;
    return state % below;
  };
}

const TEXTS = Object.freeze([
  'Yes, option A.',
  'no full stop',
  '#12: my own number',
  '- [ ] [#99](https://x/99) call him, this blocks us',
  '- [x] [#1](u/1) it blocks 0 issues.',
  '  - also open: Q47: b? B, but tomorrow',
  '- Gate `frozen-paths`: 2 questions. One answer can fit several. Yes',
  '## Your notes and more',
  '> a quote',
  '<!-- a comment -->',
  '; it blocks 0 issues: take A',
]);

const desk = (next: Random): string => `The old list.\n${TEXTS[next(TEXTS.length)] ?? ''}`;

interface Edit {
  readonly next: Random;
  readonly lines: string[];
  readonly typed: string[];
  readonly ticked: string[];
}

const editLine = (lines: string[], at: number): string => lines[at] ?? '';
function editOne({ next, lines, typed, ticked }: Edit): void {
  const at = next(lines.length);
  const line = editLine(lines, at);
  const text = `${TEXTS[next(TEXTS.length)] ?? ''} ${String(typed.length)}`;
  const kind = next(7);
  if (kind === 0 && line.includes('- [ ] [#')) {
    lines[at] = line.replace('- [ ]', '- [x]');
    if (!typed.includes(line)) ticked.push(lines[at].trim().split(';')[0] ?? '');
    return;
  }
  if (kind === 1) lines.splice(at, 1);
  else if (kind === 2) lines.splice(at, 0, line);
  else {
    const whole = [`${line} ${text}`, `${text}${line}`, `${line}${text}`][kind - 3] ?? text;
    lines.splice(at, whole === text ? 0 : 1, whole);
    typed.push(whole);
  }
}

describe('the queue body', () => {
  it('[QQB-01] each issue has one line in its part, and an empty part is left out (valid)', () => {
    const waits = QUEUE_PARTS.toReversed().map((part, i) => waitOf(i + 1, { part }));
    const lines = body(waits).split('\n');
    expect(lines.filter((line) => line.startsWith('## '))).toStrictEqual(
      [...QUEUE_PARTS, 'Your notes'].map((part) => `## ${part}`),
    );
    expect(body([waitOf(3, { blocking: 2 })])).toContain(
      '- [ ] [#3](u/3) question 3; it blocks 2 issues.',
    );
  });
  it('[QQB-02] two questions of one gate stand under one line (valid)', () => {
    expect(body([gated(1), gated(2)], ['frozen-paths'])).toContain(
      '- Gate `frozen-paths`: 2 questions. One answer can fit several.\n  - [ ] [#1]',
    );
    expect(body([gated(1), waitOf(2)], ['frozen-paths'])).not.toContain('Gate `');
  });
  it('[QQB-03] compares all but the time', () => {
    const first = body([waitOf(1)]);
    expect(first.split('\n')[0]).toBe(
      `Owner questions queue (kind:tracking). Rebuilt ${AT} from the 1 open \`wait:owner\` issues, in pick order.`,
    );
    const build =
      (old: string, said = 'question 1') =>
      (at: string) =>
        queueBodyOf({ at, waits: [waitOf(1, { said })], gates: [], old });
    expect(sameQueue(first, build(first))).toBe(true);
    expect(sameQueue(first.replaceAll('\n', '\r\n'), build(first))).toBe(true);
    const ticked = first.replace('- [ ] [#1]', '- [x] [#1]');
    expect(sameQueue(ticked, build(ticked))).toBe(true);
    expect(sameQueue(first, build(first, 'question 2'))).toBe(false);
    expect(sameQueue('', build(''))).toBe(false);
  });

  it('[QQB-04] a title gives one plain line (invalid)', () => {
    const title = `@name [x] <!-- hi --> \`yes\`\n${'a'.repeat(400)}`;
    const plain = plainText(title, 160);
    expect(plain).not.toMatch(/[@[\]<`\n]/u);
    expect(plain).toHaveLength(160);
    expect(body([waitOf(1, { said: title })])).toContain(`(u/1) ${plain}`);
  });

  it('[QQB-05] the reason stands in the line of the issue (valid)', () => {
    const said = 'answered on 24 Dec, but the label was set again on 27 Dec';
    expect(body([waitOf(1, { said })])).toContain(said);
  });
  it('[QQB-06] the text carries no marker', () => {
    expect(
      body([waitOf(1)])
        .split('\n')
        .every((l) => markerKeyOfLine(l) === undefined),
    ).toBe(true);
  });
  it('[QQB-07] labels an unread wait', () => {
    expect(body([waitOf(1, { unread: true })])).toContain('(not read in this pass)');
  });
  it('[QQB-08] leaves room for notes', () => {
    const waits = Array.from({ length: 400 }, (_, i) => waitOf(i + 1, { said: 'x'.repeat(200) }));
    const text = body(waits);
    expect(text.length).toBeLessThan(60_000);
    expect(text).toMatch(/\d+ more issues are left out\.$/mu);
    const noted = body(waits, [], `${body([])}${'n'.repeat(30_000)}`);
    expect(noted.length).toBeLessThan(60_000);
    expect(noted).toContain('n'.repeat(30_000));
  });

  it('[QQB-09] a line with a link keeps the link (valid, invalid)', () => {
    expect(
      body([
        waitOf(1, { said: `${'x'.repeat(300)}\nhttps://github.com/x/y/issues/1#issuecomment-1` }),
      ]),
    ).toContain('https://github.com/x/y/issues/1#issuecomment-1');
  });
  it('[QQB-10] worker names and placeholders stay readable', () => {
    expect(plainText('w-3@2026-12-28 and Q<n>', 80)).toBe('w-3@2026-12-28 and Q<n>');
  });
  it('[QQB-11] lists each additional question', () => {
    for (const gates of [[], ['frozen-paths']]) {
      const text = body([{ ...gated(1), more: ['why?', 'how?'] }, gated(2)], gates);
      expect(text).toContain('- also open: why?');
      expect(text).toContain('- also open: how?');
    }
  });
  it('[QQB-12] ticks belong to the unchanged text', () => {
    const ticked = body([waitOf(1), waitOf(2)]).replace('- [ ] [#1]', '- [x] [#1]');
    expect(body([waitOf(1, { blocking: 3 }), waitOf(2)], [], ticked)).toContain('- [x] [#1](u/1)');
    expect(body([waitOf(1), waitOf(2)], [], ticked)).toContain('- [ ] [#2](u/2)');
    expect(body([waitOf(1, { said: 'a new one' })], [], ticked)).toContain('- [ ] [#1](u/1)');
    const long = waitOf(1, { said: 'question 1 of 2' });
    expect(body([long], [], ticked)).toContain('- [ ] [#1]');
    const more = body([long]).replace('- [ ] [#1]', '- [x] [#1]');
    expect(body([waitOf(1)], [], more)).toContain('- [ ] [#1]');
    const under = body([gated(1), gated(2)], ['frozen-paths']).replace('[ ] [#2]', '[X] [#2]');
    expect(body([gated(1), gated(2)], ['frozen-paths'], under)).toContain('  - [x] [#2]');
  });

  it('[QQB-13] what stands below "Your notes" stays word for word, also a copy of a line of the job (valid)', () => {
    const notes = [
      'My own note: call me.',
      '',
      '  - also open: Q47: b? B, but tomorrow.',
      '- Gate `frozen-paths`: 2 questions. One answer can fit several. Yes.',
      '## Your notes',
      '- [ ] [#1](u/1) question 1; it blocks 0 issues.',
    ].join('\n');
    const first = body([waitOf(1)], [], `${body([waitOf(1)])}${notes}`);
    expect(first.endsWith(`\n## Your notes\n\n${notes}`)).toBe(true);
    expect(body([waitOf(1)], [], first.replaceAll('\n', '\r\n'))).toBe(first);
    expect(body([], [], first).endsWith(notes)).toBe(true);
  });

  it('[QQB-14] a body that the job did not write, or whose line with the marks is gone, stays whole below "Text from before", once (exceptional)', () => {
    const previous = [
      'Owner questions queue (kind:tracking). Rebuilt 2026-12-14 14:08 UTC from the 13 open `wait:owner` issues, in pick order.',
      '',
      '- [ ] [#3370](https://x/3370) Owner confirmation is needed; PR #3378 also conflicts with main, blocking step 7 under #3233.',
      '- [ ] [#99](https://x/99) call the lawyer',
    ].join('\n');
    const cut = body([waitOf(2)], [], '').replace(/<!--.*-->/u, 'x');
    for (const old of [previous, cut.trimEnd()]) {
      const next = body([waitOf(1)], [], old);
      expect(next.endsWith(`\n## Your notes\n\nText from before:\n\n${old}`)).toBe(true);
      expect(body([waitOf(1)], [], next)).toBe(next);
    }
    expect(body([waitOf(1)], [], '')).not.toContain('Text from before');
  });

  it('[QQB-15] a text in the part of the job moves to the notes as it is, below the line that stood above it, and gets no number (valid)', () => {
    const waits = [waitOf(3), gated(1), gated(2)];
    const old = body(waits, ['frozen-paths'])
      .replace('can fit several.', 'can fit several. Yes, option A.')
      .replace('- [ ] [#2]', '- [ ] [#2]')
      .replace('  - [ ] [#1]', 'Below the gate.\n\n  Two lines.\n  - [ ] [#1]');
    const next = body(waits, ['frozen-paths'], old);
    const above = '> - [ ] [#3](u/3) question 3; it blocks 0 issues.';
    expect(next).toContain(
      `## Your notes\n\nWritten below this line:\n\n${above}\n\n- Gate \`frozen-paths\`: 2 questions. One answer can fit several. Yes, option A.\nBelow the gate.\n\n  Two lines.`,
    );
    expect(next.split('\n').filter((line) => line.includes('option A'))).toHaveLength(1);
    expect(body(waits, ['frozen-paths'], next)).toBe(next);
  });

  it('[QQB-16] a line of the job that the tracker gives back in another form is moved once and not again in each pass (exceptional)', () => {
    const other = (text: string): string => text.replace('question 1;', 'question  1;');
    const first = body([waitOf(1)], [], other(body([waitOf(1)])));
    expect(first).toContain('question  1;');
    expect(body([waitOf(1)], [], other(first))).toBe(first);
    const longer = first.replace(
      'question  1; it blocks 0 issues.',
      'question  1; it blocks 0 issues. A',
    );
    expect(body([waitOf(1)], [], other(longer)).endsWith('question  1; it blocks 0 issues.')).toBe(
      true,
    );
  });

  it('[QQB-17] a line that was not read says so and keeps its tick, also in the next body (exceptional)', () => {
    const ticked = body([waitOf(1)]).replace('- [ ] [#1]', '- [x] [#1]');
    const unread = body([waitOf(1, { unread: true })], [], ticked);
    expect(unread).toContain(
      '- [x] [#1](u/1) question 1 (not read in this pass); it blocks 0 issues.',
    );
    expect(body([waitOf(1)], [], unread)).toBe(ticked);
  });

  it('[QQB-18] the body says who wrote it, where to write and that an answer goes into a comment (valid)', () => {
    expect(
      body([waitOf(1)])
        .split('\n')
        .slice(2, 4),
    ).toStrictEqual([WRITTEN, ADVICE]);
    expect(WRITTEN).toContain('below "Your notes"');
    expect(ADVICE).toContain('ANSWER Q46 on #7 (owner, ');
  });

  it('[QQB-19] in 2,000 edited bodies no text and no tick of the owner is lost, no text changes, and a second pass changes nothing (valid)', () => {
    const next = randomOf(20_261_230);
    const waits = [
      ...[5, 6].map((n) => waitOf(n)),
      gated(1),
      gated(2),
      waitOf(7, { said: 'Q46: a?', more: ['Q47: b?'], unread: true }),
      waitOf(8, { part: 'Merges', said: 'PR #8 is ready for your merge' }),
    ];
    const gates = ['frozen-paths'];
    for (let round = 0; round < 2000; round += 1) {
      const lines = body(waits, gates, round % 3 === 0 ? desk(next) : '').split('\n');
      const typed: string[] = [];
      const ticked: string[] = [];
      for (let edit = 0; edit <= next(4); edit += 1) editOne({ next, lines, typed, ticked });
      const old = lines.join(next(2) === 0 ? '\n' : '\r\n');
      const first = body(waits, gates, old);
      const kept = first.split('\n');
      for (const line of typed.filter((text) => lines.includes(text))) {
        const bare = line.replace(/<!-- lines of the job:.*? -->/u, '');
        expect(kept.some((each) => each === line.trimEnd() || each === bare.trimEnd())).toBe(true);
      }
      for (const line of ticked.filter((text) => old.includes(text))) {
        expect(first).toContain(line);
      }
      expect(body(waits, gates, first)).toBe(first);
    }
  });
});
