import { panic } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { RARE_LIMIT, RULES_LABEL, leftOutNote, statePackOf } from '../src/state-pack.ts';
import type { PackInput, PackResult } from '../src/state-pack.ts';
import { packBytes, packLines } from '../src/pack-text.ts';
import type { StatePack } from '../src/pack-text.ts';

const ORDER_DOC = 'p/common-knowledge/team-tools/work-order.md';
const ENTRY = 'p/routes/in-red.md';
const FIRST = 'p/responsibilities/red/first.md';
const SECOND = 'p/responsibilities/red/second.md';
const RARE = 'p/responsibilities/red/rare.md';

function docsOf(patch: Readonly<Record<string, string>> = {}): ReadonlyMap<string, string> {
  return new Map(
    Object.entries({
      [ENTRY]: `# Route: in red\n\n<switch>\n\n- When it is rare: read \`${RARE}\`.\n- Otherwise: read \`${FIRST}\`.\n\n</switch>\n`,
      [FIRST]: `# First\n\n<when>\n\n- You start.\n\n</when>\n\n<do>\n\n- Post <fact>tracker.markers:plan-gap</fact> before <fact>limits:beat</fact>.\n  - A detail.\n- Run <action>vcs:log</action> and compare.\n\n</do>\n\n<do-not>\n\n- Do not push.\n\n</do-not>\n\n<then>\n\n- Next: \`${SECOND}\`.\n\n</then>\n\n<knowledge>\n\n- \`p/common-knowledge/a.md\`\n- \`p/common-knowledge/limits.md\`\n\n</knowledge>\n`,
      [SECOND]: `# Second\n\n<do>\n\n- Work.\n\n</do>\n\n<then>\n\n- Next: \`${FIRST}\`.\n- Next state: green. \`p/routes/in-green.md\`.\n\n</then>\n`,
      [RARE]: '# Rare\n\n<do>\n\n- Seldom.\n\n</do>\n',
      [ORDER_DOC]:
        '# The work order\n\n## The blocked cases\n\n- Blocked by an issue.\n\n## The effects\n\n- `file-issue`: files.\n- `queue-pr`, `update-branch`: acts.\n- `comment`: posts.\n- A body file can name an issue: write it.\n\n## The end\n\n- Last.\n',
      'p/common-knowledge/tracker/markers.md': '- `plan-gap`: `PLAN GAP: <files>`. More text.\n',
      'p/common-knowledge/limits.md': '- `beat`: Beat at least every 5 minutes.\n',
      'p/common-knowledge/a.md': '# A thing\n',
      ...patch,
    }),
  );
}

function build(patch: Partial<PackInput> = {}, limit?: number): PackResult {
  return statePackOf(
    {
      folder: 'p',
      docs: docsOf(),
      entry: ENTRY,
      state: 'red',
      marker: undefined,
      effects: ['comment', 'file-issue'],
      ...patch,
    },
    limit,
  );
}

function packed(result: PackResult): StatePack {
  if (result.kind === 'pack') return result.pack;
  return panic(result.problems.join('; '));
}

describe('state-pack: unit tests generated from this BDD description: Given the process files of a route, When the pack of an entry is built, Then the chain stands in order with its codes resolved and its rare branch last (SPK-01), a command gets the fixed note (SPK-02), the manifest holds each file once with its digest (SPK-03), a file of another state ends the run and is not copied (SPK-04), only the rows of the allowed effects are copied (SPK-05), a missing file or key is a named problem (SPK-06), a pack over the limit names the files that it leaves out, the rare branches first (SPK-07), a loop, an empty file and a file with no list are read once (SPK-08), the text is the same for each call (SPK-09), and the rule lines of a contract are copied whole, or a note names the file when the limit leaves no room (SPK-10)', () => {
  it('[SPK-01] the entry, the main chain and then the rare branch, with each fact replaced (valid)', () => {
    const pack = packed(build());
    expect(pack.sections.map((section) => section.path)).toStrictEqual([
      ENTRY,
      FIRST,
      SECOND,
      RARE,
    ]);
    expect(pack.sections[1]?.lines).toStrictEqual([
      'When:',
      '- You start.',
      'Do:',
      '- Post `PLAN GAP: <files>` before `beat`.',
      '  - A detail.',
      '- Run `vcs:log` and compare. (`vcs:log` is a command of the director. Read its report in `inputs/`, or ask with a request.)',
      'Do not:',
      '- Do not push.',
      'Then:',
      `- Next: \`${SECOND}\`.`,
    ]);
    expect(pack.values).toStrictEqual(['- `beat`: Beat at least every 5 minutes.']);
  });

  it('[SPK-02] a line with a command and a fact resolves both and gets one note (exceptional)', () => {
    const docs = docsOf({
      [RARE]:
        '# Rare\n\n<do>\n\n- <action>vcs:log</action> or <action>vcs:diff</action> until <fact>limits:beat</fact>.\n\n</do>\n',
    });
    const line = packed(build({ docs })).sections.at(-1)?.lines[1] ?? '';
    expect(line).toContain('- `vcs:log` or `vcs:diff` until `beat`. (`vcs:log` is a command');
    expect(line.split('is a command')).toHaveLength(2);
  });

  it('[SPK-03] the manifest holds each source once with a sha-256, the files of the codes too (valid)', () => {
    const { sources, knowledge } = packed(build());
    const paths = sources.map((source) => source.path);
    expect(new Set(paths).size).toBe(paths.length);
    expect(paths).toContain('p/common-knowledge/tracker/markers.md');
    expect(paths).toContain(ORDER_DOC);
    expect(sources.every((source) => /^[0-9a-f]{64}$/u.test(source.digest))).toBe(true);
    expect(knowledge).toStrictEqual([{ path: 'p/common-knowledge/a.md', bytes: 10 }]);
  });

  it('[SPK-04] a route of another state and the merge steps are named as the end of the run (valid)', () => {
    const pack = packed(build());
    expect(pack.ends).toStrictEqual(['p/routes/in-green.md']);
    expect(packLines(pack).join('\n')).toContain('## Where your run ends');
    const docs = docsOf({
      [RARE]: '# Rare\n\n<then>\n\n- Next: `p/responsibilities/merge/queue.md`.\n\n</then>\n',
    });
    expect(packed(build({ docs })).ends).toContain('p/responsibilities/merge/queue.md');
  });

  it('[SPK-05] the blocked cases and the rows of the allowed effects are copied, and no row that the order explains itself (valid, invalid)', () => {
    expect(packed(build()).rows).toStrictEqual([
      '- Blocked by an issue.',
      '- `file-issue`: files.',
      '- A body file can name an issue: write it.',
    ]);
    expect(packed(build({ effects: ['update-branch'] })).rows).toStrictEqual([
      '- Blocked by an issue.',
      '- `queue-pr`, `update-branch`: acts.',
    ]);
  });

  it('[SPK-06] a missing next file, a missing key, a missing entry and a missing order file are named and no pack is built (invalid)', () => {
    const missing = docsOf({ [ENTRY]: '# R\n\n<then>\n\n- `p/tasks/none.md`\n\n</then>\n' });
    expect(build({ docs: missing })).toStrictEqual({
      kind: 'problem',
      problems: ['p/tasks/none.md: the file is missing'],
    });
    const key = docsOf({ [RARE]: '# R\n\n<do>\n\n- <fact>limits:none</fact>\n\n</do>\n' });
    expect(build({ docs: key })).toStrictEqual({
      kind: 'problem',
      problems: ['<fact>limits:none</fact>: p/common-knowledge/limits.md has no such key'],
    });
    expect(build({ docs: new Map() })).toStrictEqual({
      kind: 'problem',
      problems: [`${ENTRY}: the file is missing`, `${ORDER_DOC}: the file is missing`],
    });
  });

  it('[SPK-07] over the limit the last files leave the pack and its manifest and are named with their size (exceptional)', () => {
    const whole = packed(build());
    const limit = packBytes(whole) - 1;
    const small = packed(build({}, limit));
    expect(packBytes(small)).toBeLessThanOrEqual(limit);
    expect(small.later.map((pointer) => pointer.path)).toContain(RARE);
    expect(small.sources.map((source) => source.path)).not.toContain(RARE);
    expect(packLines(small).join('\n')).toContain('## The steps that are not copied');
    expect(packed(build({}, 1)).sections).toStrictEqual([]);
    const long = docsOf({ [SECOND]: `# Second\n\n<do>\n\n- ${'x'.repeat(RARE_LIMIT)}\n\n</do>\n` });
    const main = packed(build({ docs: long }));
    expect(main.sections.map((section) => section.path)).toStrictEqual([ENTRY, FIRST, SECOND]);
    expect(main.later.map((pointer) => pointer.path)).toStrictEqual([RARE]);
  });

  it('[SPK-08] a loop ends, a file with no do block and an empty knowledge list add nothing (exceptional)', () => {
    const docs = docsOf({ [RARE]: '# Rare\n\nOnly prose.\n\n<knowledge>\n\n</knowledge>\n' });
    const pack = packed(build({ docs }));
    expect(pack.sections.filter((section) => section.path === FIRST)).toHaveLength(1);
    expect(pack.sections.at(-1)?.lines).toStrictEqual(['Only prose.']);
  });

  it('[SPK-09] two calls give the same text, and a route by the newest marker says how many lines it leaves out (valid)', () => {
    expect(packLines(packed(build()))).toStrictEqual(packLines(packed(build())));
    const docs = docsOf({
      [ENTRY]: `# Route: in red, by the newest marker\n\n<switch>\n\n- When it is "dispute": read \`${RARE}\`.\n- When it is "plan gap": read \`${FIRST}\`.\n\n</switch>\n`,
    });
    const text = packLines(packed(build({ docs, marker: 'plan-gap' }))).join('\n');
    expect(text).toContain('(Lines for another newest marker left out: 1.');
    expect(text).not.toContain('Seldom.');
  });

  it('[SPK-10] the rule lines of a contract follow the steps with their codes resolved, its other fields do not, and over the limit a note names the file (valid, invalid, exceptional)', () => {
    const contract =
      '<contract>\n\n- changes:\n  - push: the work branch.\n- on-failure: post no <fact>tracker.markers:plan-gap</fact> marker.\n  - Not once.\n- retry: read-back: the log.\n- judgment: person: each new name.\n\n</contract>\n';
    const docs = docsOf({ [RARE]: `# Rare\n\n<do>\n\n- Seldom.\n\n</do>\n\n${contract}` });
    const whole = packed(build({ docs }));
    expect(whole.sections.at(-1)?.lines).toStrictEqual([
      'Do:',
      '- Seldom.',
      RULES_LABEL,
      '- on-failure: post no `PLAN GAP: <files>` marker.',
      '  - Not once.',
      '- judgment: person: each new name.',
    ]);
    const small = packed(build({ docs }, packBytes(whole) - 1));
    expect(small.sections.at(-1)).toStrictEqual({
      path: RARE,
      lines: ['Do:', '- Seldom.', leftOutNote(RARE)],
    });
    const none = docsOf({ [RARE]: '# Rare\n\n<contract>\n\n- retry: none.\n\n</contract>\n' });
    expect(packed(build({ docs: none })).sections.at(-1)?.lines).toStrictEqual([]);
  });
});
