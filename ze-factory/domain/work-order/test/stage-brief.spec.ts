import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { unreachable } from '@better-effect/core';
import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { fakeGit, sampleOrder, SAMPLE_RUN_DIR } from '@better-effect/zf-testkit';
import { memoryFolder } from '@better-effect/zf-state/testkit';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { writeOrder } from '../src/order-write.ts';
import {
  BRIEF_FILE,
  BRIEF_MARKERS_FILE,
  BRIEF_MAX,
  BRIEF_PARTS,
  briefOf,
  briefPathsOf,
  briefTextOf,
  markerLinesOf,
} from '../src/stage-brief.ts';
import type { Brief, BriefDoc } from '../src/stage-brief.ts';
import { renderOrder } from '../src/work-order-text.ts';

const ROOT = path.join(import.meta.dirname, '../../../..');
const FOLDER = 'ai-sdlc';
const PLAN_ENTRY = `${FOLDER}/routes/in-plan.md`;
const MARKERS = [
  '# Markers',
  '- `plan-ready`: `PLAN READY round=<r>`.',
  '- `tests-ready`: `RED READY round=<r>`.',
  '- `question`: `QUESTION`.',
  '',
].join('\n');

function planOrder(entry = PLAN_ENTRY): ReturnType<typeof sampleOrder> {
  return sampleOrder({
    state: 'plan',
    worktree: null,
    entry: { kind: 'route', path: entry, line: 'by-state: When the issue is in plan' },
  });
}

function docsOf(texts: Readonly<Record<string, string | undefined>>): readonly BriefDoc[] {
  return Object.entries(texts).map(([file, text]) => ({ path: `${FOLDER}/${file}`, text }));
}

function made(brief: Brief | undefined): Brief {
  return brief ?? unreachable('no brief');
}

function realBrief(entry: string, state: 'plan' | 'plan-review'): Brief {
  const order = sampleOrder({
    state,
    worktree: null,
    entry: { kind: 'route', path: `${FOLDER}/${entry}`, line: 'a line' },
  });
  const docs = (briefPathsOf(order, FOLDER) ?? []).map((file) => ({
    path: file,
    text: readFileSync(path.join(ROOT, file), 'utf8'),
  }));
  const markers = readFileSync(path.join(ROOT, FOLDER, BRIEF_MARKERS_FILE), 'utf8');
  return made(briefTextOf(order, FOLDER, { docs, markers }));
}

describe('the brief of a state: unit tests generated from this BDD description: Given a work order whose entry file has a list of documents of its state, and the process documents of the main clone, When the agent-director writes the order, Then it writes one brief that holds the entry file and each listed document whole, in the listed order, with the marker lines of the keys that the state allows, a document that does not fit or that cannot be read is named and left out, the brief is never larger than its cap, an entry with no list or an entry that cannot be read gets no brief and the order of today, and the order names the brief in place of the entry file', () => {
  it('[SBR-01] the paths of a brief are the entry file and then the listed documents under the process folder; an entry with no list and an entry outside the folder have none (valid, invalid, exceptional)', () => {
    const paths = briefPathsOf(planOrder(), FOLDER) ?? [];
    expect(paths[0]).toBe(PLAN_ENTRY);
    expect(paths).toContain(`${FOLDER}/responsibilities/plan/hand-off-a-plan.md`);
    expect(paths).toHaveLength((BRIEF_PARTS['routes/in-plan.md'] ?? []).length + 1);
    expect(briefPathsOf(planOrder(`${FOLDER}/routes/in-red.md`), FOLDER)).toBeUndefined();
    expect(briefPathsOf(planOrder('process/routes/in-plan.md'), FOLDER)).toBeUndefined();
  });

  it('[SBR-02] a brief holds each document whole under a line with its path, lists the documents, and holds only the marker lines of the keys that the state allows (valid)', () => {
    const order = planOrder();
    const brief = made(
      briefTextOf(order, FOLDER, {
        docs: docsOf({ 'routes/in-plan.md': '# Route\n\nline one\n', 'b.md': '# B\n\nline two\n' }),
        markers: MARKERS,
      }),
    );
    expect(brief.path).toBe(`${order.runDir}/${BRIEF_FILE}`);
    expect(brief.holds).toStrictEqual([PLAN_ENTRY, `${FOLDER}/b.md`]);
    expect(brief.left).toStrictEqual([]);
    expect(brief.text).toContain(`\n===== \`${PLAN_ENTRY}\` =====\n\n# Route\n\nline one\n`);
    expect(brief.text).toContain(`\n===== \`${FOLDER}/b.md\` =====\n\n# B\n\nline two\n`);
    expect(brief.text).toContain(`- \`${FOLDER}/b.md\``);
    expect(brief.text).toContain('- `plan-ready`: `PLAN READY round=<r>`.');
    expect(brief.text).toContain('- `question`: `QUESTION`.');
    expect(brief.text).not.toContain('RED READY');
    expect(brief.text).not.toContain('does not hold');
    expect(brief.text).toContain(`at \`${order.mainSha}\``);
    expect(markerLinesOf(order, undefined)).toStrictEqual([]);
  });

  it('[SBR-03] a document that does not fit under the cap, and a document that cannot be read, are named and left out, a later small document is still held, and the brief is not larger than the cap (exceptional)', () => {
    const big = 'x'.repeat(BRIEF_MAX);
    const brief = made(
      briefTextOf(planOrder(), FOLDER, {
        docs: docsOf({
          'routes/in-plan.md': 'entry',
          'big.md': big,
          'gone.md': undefined,
          'small.md': 'small',
        }),
        markers: undefined,
      }),
    );
    expect(brief.holds).toStrictEqual([PLAN_ENTRY, `${FOLDER}/small.md`]);
    expect(brief.left).toStrictEqual([`${FOLDER}/big.md`, `${FOLDER}/gone.md`]);
    expect(brief.text).toContain('## Documents of this state that this brief does not hold');
    expect(brief.text).not.toContain('The marker lines of this state');
    expect(Buffer.byteLength(brief.text)).toBeLessThanOrEqual(BRIEF_MAX);
  });

  it('[SBR-04] an entry file that cannot be read, an entry file larger than the cap and a first document that is not the entry give no brief (invalid)', () => {
    const order = planOrder();
    const none = { markers: undefined };
    expect(
      briefTextOf(order, FOLDER, { ...none, docs: docsOf({ 'routes/in-plan.md': undefined }) }),
    ).toBeUndefined();
    expect(
      briefTextOf(order, FOLDER, {
        ...none,
        docs: docsOf({ 'routes/in-plan.md': 'x'.repeat(BRIEF_MAX) }),
      }),
    ).toBeUndefined();
    expect(briefTextOf(order, FOLDER, { ...none, docs: docsOf({ 'b.md': 'b' }) })).toBeUndefined();
    expect(briefTextOf(order, FOLDER, { ...none, docs: [] })).toBeUndefined();
  });

  it('[SBR-05] briefOf reads the documents at the sha of main of the order; a missing entry file, a failed read of it and an entry with no list give no brief, and a missing listed document is left out (valid, invalid, exceptional)', async () => {
    const order = planOrder();
    const at = (file: string): string => `${order.mainSha}:${FOLDER}/${file}`;
    const git = fakeGit({
      files: {
        [at('routes/in-plan.md')]: '# Route in plan\n',
        [at('responsibilities/plan/write-a-plan.md')]: '# Write a plan\n',
        [at(BRIEF_MARKERS_FILE)]: MARKERS,
      },
    });
    const brief = made(valueOf(await run(briefOf(git, order, FOLDER))));
    expect(brief.holds).toStrictEqual([
      PLAN_ENTRY,
      `${FOLDER}/responsibilities/plan/write-a-plan.md`,
    ]);
    expect(brief.left).toContain(`${FOLDER}/responsibilities/plan/hand-off-a-plan.md`);
    expect(brief.text).toContain('- `plan-ready`: `PLAN READY round=<r>`.');
    git.failNext('showFile', 'fatal: bad object');
    expect(valueOf(await run(briefOf(git, order, FOLDER)))).toBeUndefined();
    expect(valueOf(await run(briefOf(fakeGit(), order, FOLDER)))).toBeUndefined();
    const red = planOrder(`${FOLDER}/routes/in-red.md`);
    const before = git.calls.length;
    expect(valueOf(await run(briefOf(git, red, FOLDER)))).toBeUndefined();
    expect(git.calls).toHaveLength(before);
  });

  it('[SBR-10] [regression] briefOf reads no document from the working tree of the main clone: a file that only the working tree holds gives no brief, and a document that differs there comes with its text at the sha of main (invalid, valid)', async () => {
    const order = planOrder();
    const tree = fakeGit({
      files: { [`HEAD:${PLAN_ENTRY}`]: '# Edited in the working tree\n' },
    });
    expect(valueOf(await run(briefOf(tree, order, FOLDER)))).toBeUndefined();
    const git = fakeGit({ files: { [`${order.mainSha}:${PLAN_ENTRY}`]: '# At the sha\n' } });
    const brief = made(valueOf(await run(briefOf(git, order, FOLDER))));
    expect(brief.text).toContain('# At the sha');
    expect(git.calls.every((call) => call.method === 'showFile')).toBe(true);
    expect(git.calls[0]?.args).toStrictEqual([order.mainSha, PLAN_ENTRY]);
  });

  it('[SBR-06] an order with a brief names the brief in place of the entry file and says how to list its documents in trace.read, and an order with no brief keeps the entry line (valid, invalid)', () => {
    const order = planOrder();
    const brief = made(
      briefTextOf(order, FOLDER, {
        docs: docsOf({ 'routes/in-plan.md': 'entry', 'b.md': 'b', 'c.md': 'c' }),
        markers: undefined,
      }),
    );
    const text = renderOrder(order, brief);
    expect(text).toContain(
      `Read \`${order.runDir}/brief.md\` first and follow it from there. It holds the entry file \`${PLAN_ENTRY}\` and 2 more process documents of this state, each one whole, as the main clone has it at \`${order.mainSha}\`. Do not open a document that the brief holds. Open another process file in the main clone only when a step sends you to it and your case needs it.`,
    );
    expect(text).not.toContain(`Read \`${order.mainClone}/${PLAN_ENTRY}\` and follow it`);
    expect(text).toContain(
      '- A document of the brief counts as read at its own path. List it in `trace.read` by that path, and do not list the brief.',
    );
    const plain = renderOrder(order);
    expect(plain).toContain(`Read \`${order.mainClone}/${PLAN_ENTRY}\` and follow it from there.`);
    expect(plain).not.toContain('brief');
  });

  it('[SBR-07] writeOrder writes the brief into the run folder before the order text, and writes no brief file when it has none (valid, invalid)', async () => {
    const order = planOrder();
    const brief = made(
      briefTextOf(order, FOLDER, {
        docs: docsOf({ 'routes/in-plan.md': 'entry' }),
        markers: undefined,
      }),
    );
    const files = memoryFolder();
    valueOf(await run(writeOrder(files, order, brief)));
    expect(files.texts.get(`${SAMPLE_RUN_DIR}/brief.md`)).toBe(brief.text);
    expect(files.texts.get(`${SAMPLE_RUN_DIR}/work-order.md`)).toContain('brief.md` first');
    const bare = memoryFolder();
    valueOf(await run(writeOrder(bare, order)));
    expect(bare.texts.has(`${SAMPLE_RUN_DIR}/brief.md`)).toBe(false);
    expect(bare.texts.get(`${SAMPLE_RUN_DIR}/work-order.md`)).not.toContain('brief');
  });

  it('[SBR-08] each listed document exists in the process folder of this repository, and the brief of each entry made from the real documents holds the entry and is not larger than the cap (valid)', () => {
    for (const [entry, parts] of Object.entries(BRIEF_PARTS)) {
      for (const file of [entry, ...parts]) {
        expect([file, existsSync(path.join(ROOT, FOLDER, file))]).toStrictEqual([file, true]);
      }
      const brief = realBrief(entry, entry === 'routes/in-plan.md' ? 'plan' : 'plan-review');
      expect(brief.holds[0]).toBe(`${FOLDER}/${entry}`);
      expect(Buffer.byteLength(brief.text)).toBeLessThanOrEqual(BRIEF_MAX);
    }
  });

  it('[SBR-09] the brief of a plan order made from the real documents holds the route, the steps of a new plan and the hand-off, each with the same text as its file, and the plan-ready marker line (valid)', () => {
    const brief = realBrief('routes/in-plan.md', 'plan');
    for (const file of [
      'routes/in-plan.md',
      'routes/in-plan-by-kind-of-issue.md',
      'responsibilities/plan/write-a-plan.md',
      'responsibilities/plan/list-the-files.md',
      'responsibilities/plan/hand-off-a-plan.md',
    ]) {
      expect(brief.holds).toContain(`${FOLDER}/${file}`);
      expect(brief.text).toContain(readFileSync(path.join(ROOT, FOLDER, file), 'utf8').trim());
    }
    expect(brief.text).toContain('- `plan-ready`: `PLAN READY round=<r> planner=<id>');
    expect(brief.text).not.toContain('- `tests-ready`:');
  });
});
