import { op, panic, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { StateError, WORK_STATE_NAMES } from '@better-effect/zf-model';
import type { WorkState } from '@better-effect/zf-model';
import { realText } from '@better-effect/zf-testkit';
import { DOC_CONCURRENCY, docLookup, readPackDocs } from '../src/pack-docs.ts';
import { PACK_LIMIT, RULES_LABEL, leftOutNote, statePackOf } from '../src/state-pack.ts';
import { packBytes, packLines } from '../src/pack-text.ts';
import type { StatePack } from '../src/pack-text.ts';
import { valueOf } from '../src/testkit/route-fixtures.ts';
import { ROUTE_LINES } from '../src/route-lines.ts';
import { allowedEffectsOf } from '../src/transition-rows.ts';

const FOLDER = 'ai-sdlc';
const ROOT = '/main';
const MARKERS: readonly (string | undefined)[] = [
  undefined,
  'answer',
  'conflict',
  'dispute',
  'failed-check',
  'implementation-ready',
  'lint-plan-gap',
  'merge-withdrawn',
  'not-ready',
  'plan-gap',
  'plan-ready',
  'queue-ejected',
  'settled',
  'tests-ready',
  'verdict-approved',
  'verdict-changes-requested',
];
const STATE_OF_FILE: Readonly<Record<string, WorkState>> = {
  'in-plan-review': 'plan-review',
  'in-code-review': 'code-review',
  'in-merge': 'merge',
};
const SWITCHED: readonly string[] = ['in-plan.md', 'in-red.md', 'in-green.md'];

function stateOfTarget(file: string, target: string): WorkState {
  const own = STATE_OF_FILE[file];
  if (own !== undefined) return own;
  const found = WORK_STATE_NAMES.toSorted((a, b) => b.length - a.length).find(
    (state) => target.includes(`/${state}/`) || target.endsWith(`in-${state}.md`),
  );
  return found ?? 'green';
}

const ENTRIES = [
  ...new Map(
    [...ROUTE_LINES, { file: 'by-state', target: 'routes/in-merge.md' }]
      .filter((line) => line.target !== '')
      .map((line) => [
        `${FOLDER}/${line.target}`,
        { entry: `${FOLDER}/${line.target}`, state: stateOfTarget(line.file, line.target) },
      ]),
  ).values(),
];

let running = 0;
let most = 0;

async function docsOf(entry: string): Promise<ReadonlyMap<string, string>> {
  const result = await run(
    readPackDocs(
      {
        folder: FOLDER,
        mainClone: ROOT,
        readText: (path) =>
          op<{ errors: StateError }>('read')(async () => {
            running += 1;
            most = Math.max(most, running);
            await Promise.resolve();
            running -= 1;
            return realText(...path.slice(`${ROOT}/${FOLDER}/`.length).split('/'));
          }),
      },
      entry,
    ),
  );
  return valueOf(result);
}

function packOf(
  docs: ReadonlyMap<string, string>,
  at: { readonly entry: string; readonly state: WorkState },
  marker: string | undefined,
): StatePack {
  const built = statePackOf({
    ...at,
    folder: FOLDER,
    docs,
    marker,
    effects: allowedEffectsOf(at.state),
  });
  if (built.kind === 'pack') return built.pack;
  return panic(`${at.entry}: ${built.problems.join('; ')}`);
}

function shapeOf(line: string): Readonly<RegExp> {
  const parts = line
    .split(/<(?:fact|action)>[^<]+<\/(?:fact|action)>/u)
    .map((part) => part.replaceAll(/[$()*+.?[\\\]^{|}]/gu, String.raw`\$&`));
  return new RegExp(`^${parts.join('.+')}(?: \\(.* is a command of the director\\..*\\))?$`, 'u');
}

function strangeLines(docs: ReadonlyMap<string, string>, pack: StatePack): readonly string[] {
  return pack.sections.flatMap((section) => {
    const source = (docs.get(section.path) ?? '').split('\n');
    const shapes = source.filter((line) => /<(?:fact|action)>/u.test(line)).map(shapeOf);
    return section.lines.filter(
      (line) =>
        !source.includes(line) &&
        !/^(?:When|Do|Do not|Then|Steps, in order|Take the first line that is true):$/u.test(
          line,
        ) &&
        line !== RULES_LABEL &&
        line !== leftOutNote(section.path) &&
        !/^\(Lines for another newest marker left out: \d+\./u.test(line) &&
        !shapes.some((shape) => shape.test(line)),
    );
  });
}

function blockLines(text: string, tag: string): readonly string[] {
  const [, rest = ''] = text.split(`\n<${tag}>\n`);
  return (rest.split(`\n</${tag}>`)[0] ?? '').split('\n').filter((line) => line.trim() !== '');
}

function droppedRules(docs: ReadonlyMap<string, string>, pack: StatePack): readonly string[] {
  return pack.sections.flatMap(({ path, lines }) => {
    const text = docs.get(path) ?? '';
    const rules = blockLines(text, 'contract').filter((line) =>
      /^- (?:invariants|on-failure|done-when|judgment):/u.test(line),
    );
    const setup = blockLines(text, 'setup').filter((line) => !/^- `[\w./-]+\.md`$/u.test(line));
    const lost = rules.filter((line) => !lines.some((shown) => shapeOf(line).test(shown)));
    return lines.includes(leftOutNote(path)) ? setup : [...setup, ...lost];
  });
}

describe('state-pack on the real process files: unit tests generated from this BDD description: Given the process files of this repository, When the pack of each entry that a route can name is built, for each newest marker, Then no pack has a problem, no code is left, each line is a line of its source file and the pack stays under the limit (SPR-01), the main steps of each state are copied (SPR-02), a marker or a label resolves for the other texts of the order (SPR-03), a file that cannot be read is left out (SPR-04), and each rule line of a contract is in the pack or its file is named as left out (SPR-05)', () => {
  it('[SPR-01] each entry and marker gives a pack with no problem, no tag, only source lines, under the limit (valid)', async () => {
    expect(ENTRIES.length).toBeGreaterThan(15);
    for (const at of ENTRIES) {
      const docs = await docsOf(at.entry);
      const switched = SWITCHED.some((name) => at.entry.endsWith(name));
      for (const marker of switched ? MARKERS : [undefined]) {
        const pack = packOf(docs, at, marker);
        const where = `${at.entry} ${marker ?? 'none'}`;
        expect(packLines(pack).join('\n'), where).not.toMatch(/<\/?(?:fact|action)>/u);
        expect(strangeLines(docs, pack), where).toStrictEqual([]);
        expect(packBytes(pack), where).toBeLessThanOrEqual(PACK_LIMIT);
      }
    }
    expect(most).toBeLessThanOrEqual(DOC_CONCURRENCY);
    expect(most).toBeGreaterThan(1);
  });

  it('[SPR-02] the common entry of each state holds the steps to its hand-off (valid)', async () => {
    const wanted: readonly (readonly [WorkState, string, string | undefined, string])[] = [
      ['plan', 'routes/in-plan.md', undefined, 'plan/write-a-plan.md'],
      ['plan', 'routes/in-plan.md', 'verdict-changes-requested', 'plan/hand-off-a-plan.md'],
      [
        'plan-review',
        'routes/in-plan-review-by-conclusion.md',
        'plan-ready',
        'any-stage/request-changes.md',
      ],
      ['red', 'routes/in-red.md', 'verdict-approved', 'red/hand-off-failing-tests.md'],
      [
        'red-review',
        'responsibilities/red-review/review-tests.md',
        'tests-ready',
        'any-stage/request-changes.md',
      ],
      ['green', 'routes/in-green.md', 'verdict-approved', 'green/hand-off-an-implementation.md'],
      [
        'code-review',
        'responsibilities/code-review/review-code.md',
        'implementation-ready',
        'code-review/set-the-verdict-status.md',
      ],
    ];
    for (const [state, entry, marker, step] of wanted) {
      const at = { state, entry: `${FOLDER}/${entry}` };
      const pack = packOf(await docsOf(at.entry), at, marker);
      expect(pack.sections.map((section) => section.path)).toContain(
        `${FOLDER}/responsibilities/${step}`,
      );
    }
  });

  it('[SPR-03] the lookup of the read files resolves a marker and a label, and no unknown key and no command (valid, invalid)', async () => {
    const lookup = docLookup(await docsOf(`${FOLDER}/routes/in-merge.md`), FOLDER);
    expect(lookup({ tag: 'fact', file: 'tracker.markers', key: 'conflict' })).toBe(
      '`MERGE CONFLICT`',
    );
    expect(lookup({ tag: 'fact', file: 'tracker.labels', key: 'system-change' })).toBe(
      '`system-change`',
    );
    expect(lookup({ tag: 'fact', file: 'tracker.labels', key: 'none-such' })).toBeUndefined();
    expect(lookup({ tag: 'action', file: 'tracker.labels', key: 'scope' })).toBeUndefined();
  });

  it('[SPR-04] a file that fails to read or does not exist is not in the docs, and the read goes on (exceptional)', async () => {
    const result = await run(
      readPackDocs(
        {
          folder: 'p',
          mainClone: ROOT,
          readText: (path) =>
            op<{ errors: StateError }>('read')(async (ctx) => {
              await Promise.resolve();
              if (path.endsWith('bad.md')) {
                return ctx.fail(new StateError({ message: 'x', file: path, problems: [] }));
              }
              return path.endsWith('e.md')
                ? '# E\n\n<then>\n\n- `p/tasks/bad.md` or `p/tasks/no.md`\n\n</then>\n'
                : undefined;
            }),
        },
        'p/routes/e.md',
      ),
    );
    expect([...valueOf(result).keys()]).toStrictEqual(['p/routes/e.md']);
  });

  it('[SPR-05] no rule line of a contract and no other line than a path in a setup block is dropped with no word (valid)', async () => {
    let copied = 0;
    for (const at of ENTRIES) {
      const docs = await docsOf(at.entry);
      const switched = SWITCHED.some((name) => at.entry.endsWith(name));
      for (const marker of switched ? MARKERS : [undefined]) {
        const pack = packOf(docs, at, marker);
        expect(droppedRules(docs, pack), `${at.entry} ${marker ?? 'none'}`).toStrictEqual([]);
        copied += pack.sections.filter((section) => section.lines.includes(RULES_LABEL)).length;
      }
    }
    expect(copied).toBeGreaterThan(0);
  });
});
