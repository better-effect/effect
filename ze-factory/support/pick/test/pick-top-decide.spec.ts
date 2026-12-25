import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { op, run as runOp } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { choose, modelsSetupOf, parseOptions, trackerSources } from '../src/index.ts';
import type { Board, Comment, Details, Issue, Worker } from '../src/index.ts';
import { valueOf } from './support/results.ts';

const NOW = Date.parse('2026-12-25T09:00:00Z');
const RULES = [
  { prefix: 'gpt-', vendor: 'OpenAI' },
  { prefix: 'claude-', vendor: 'Anthropic' },
];
const TOP = ['opus', 'astra'];
const OPUS = 'claude-opus-5-6';
const ASTRA = 'gpt-6.3-astra';

function resolved<A>(value: A): Op<A> {
  return op('resolved')(async () => Promise.resolve(value));
}

function decision(number: number, asker: string, labels: readonly string[] = []): Issue {
  return {
    number,
    title: `decision ${String(number)}`,
    labels: ['kind:decision', 'stage:decide', 'priority:P1', ...labels],
    createdAt: `2026-12-0${String(number)}`,
    body: `Asker-vendor: ${asker}\nAsker-worker: octo/mbp/w-1`,
    blockedBy: 0,
    blocking: 0,
  };
}

function comment(second: number, body: string, trusted = true): Comment {
  return { createdAt: `2026-12-25T08:00:0${String(second)}Z`, body, trusted };
}

function pickText(n: number, model: string, vendor: string): string {
  return `PICK option=a vendor=${vendor} model=${model} run=octo/mbp/w-${String(n)}@20261225T080000Z confidence=high: why`;
}

function workerOn(n: number, model: string, vendor: string, topModels = TOP): Worker {
  const base = { id: `octo/mbp/w-${String(n)}`, model, vendor, states: ['decide'] };
  return { ...base, vendorRules: RULES, topModels };
}

async function listed(
  issues: readonly Issue[],
  worker: Worker,
  said: Readonly<Record<number, readonly Comment[]>> = {},
): Promise<{ readonly numbers: readonly number[]; readonly skips: readonly string[] }> {
  const board: Board = { issues, pulls: [], claimRefs: new Set(), now: NOW };
  const details: Details = {
    comments: (issue) => resolved(said[issue] ?? []),
    checksDone: () => resolved(true),
    blockers: () => resolved([]),
  };
  const skips: string[] = [];
  const trace = {
    skip: (_issue: number, reason: string) => void skips.push(reason),
    conflict: () => undefined,
  };
  const picks = valueOf(await runOp(choose(board, worker, details, 9, trace)));
  return { numbers: picks.map((pick) => pick.number), skips };
}

describe('pick of a decision by the top models: unit tests generated from this BDD description: Given decision issues, their pick markers and a worker with the list of the top models, When the pick lists the lines, Then a top model gets each decision that it may pick, also of the vendor of the asker and also with a picked-by label of its vendor, a decision with a pick of another family comes first, and the reason of each skip is named; When the flag of the pick tool or the line of the setup file is missing, Then the vendor rule holds (PTD-01 to PTD-08)', () => {
  it('[PTD-01] a worker of the vendor of the asker gets the line, and the label of its vendor does not bar it (valid)', async () => {
    const issues = [decision(1, 'Anthropic', ['picked-by:Anthropic'])];
    const said = { 1: [comment(1, pickText(2, OPUS, 'Anthropic'))] };
    expect((await listed(issues, workerOn(3, OPUS, 'Anthropic'), said)).numbers).toStrictEqual([1]);
  });

  it('[PTD-02] the worker that picked, the asker, and a decision with two picks give no line and a reason (invalid)', async () => {
    const issues = [decision(1, 'Anthropic', ['picked-by:Anthropic'])];
    const one = { 1: [comment(1, pickText(2, OPUS, 'Anthropic'))] };
    expect(await listed(issues, workerOn(2, OPUS, 'Anthropic'), one)).toStrictEqual({
      numbers: [],
      skips: ['Decision: worker picked already'],
    });
    expect(await listed(issues, workerOn(1, OPUS, 'Anthropic'), one)).toStrictEqual({
      numbers: [],
      skips: ['Decision: worker asked the question'],
    });
    const two = { 1: [...one[1], comment(2, pickText(3, ASTRA, 'OpenAI'))] };
    expect(await listed(issues, workerOn(4, OPUS, 'Anthropic'), two)).toStrictEqual({
      numbers: [],
      skips: ['Decision: two picks stand'],
    });
  });

  it('[PTD-03] a model that is no top model gets no line (invalid)', async () => {
    expect(await listed([decision(1, 'Anthropic')], workerOn(2, 'gpt-6-luna', 'OpenAI'))).toEqual({
      numbers: [],
      skips: ['Decision: not a top model'],
    });
  });

  it('[PTD-04] a decision with a pick of the own family comes last, and one of another vendor than the asker comes first (valid)', async () => {
    const issues = [
      decision(1, 'Anthropic', ['picked-by:Anthropic']),
      decision(2, 'Anthropic'),
      decision(3, 'OpenAI'),
    ];
    const said = { 1: [comment(1, pickText(2, OPUS, 'Anthropic'))] };
    const opus = await listed(issues, workerOn(4, OPUS, 'Anthropic'), said);
    expect(opus.numbers).toStrictEqual([3, 2, 1]);
    const astra = await listed(issues, workerOn(4, ASTRA, 'OpenAI'), said);
    expect(astra.numbers).toStrictEqual([1, 2, 3]);
  });

  it('[PTD-05] the priority still comes before the family (exceptional)', async () => {
    const hot = {
      ...decision(1, 'Anthropic'),
      labels: ['kind:decision', 'stage:decide', 'priority:P0'],
    };
    const issues = [hot, decision(3, 'OpenAI')];
    expect((await listed(issues, workerOn(4, OPUS, 'Anthropic'))).numbers).toStrictEqual([1, 3]);
  });

  it('[PTD-06] a pick marker of an outsider does not count (invalid)', async () => {
    const issues = [decision(1, 'Anthropic', ['picked-by:OpenAI'])];
    const said = {
      1: [
        comment(1, pickText(2, OPUS, 'Anthropic'), false),
        comment(2, pickText(3, ASTRA, 'OpenAI')),
      ],
    };
    expect((await listed(issues, workerOn(4, OPUS, 'Anthropic'), said)).numbers).toStrictEqual([1]);
  });

  it('[PTD-07] the flag of the quorum sets the top models only with a list, and a wrong name is a usage error (valid, invalid)', () => {
    const args = ['--worker', 'w', '--model', OPUS, '--states', 'decide'];
    const top = [...args, '--decide-quorum', 'top-models'];
    expect(parseOptions(top, RULES, [], TOP)?.worker.topModels).toStrictEqual(TOP);
    expect(parseOptions(top, RULES, [], [])?.worker).not.toHaveProperty('topModels');
    expect(parseOptions(args, RULES, [], TOP)?.worker).not.toHaveProperty('topModels');
    expect(parseOptions([...args, '--decide-quorum', 'all'], RULES, [], TOP)).toBeUndefined();
  });

  it('[PTD-08] the setup file gives its top models to the tool and to the board, and a missing file gives none (valid, exceptional)', () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'pick-top-'));
    try {
      const file = path.join(folder, 'models.md');
      writeFileSync(file, '- Top model for decisions: `opus`.\n');
      expect(trackerSources().topModels?.(file)).toStrictEqual(['opus']);
      expect(trackerSources().topModels?.(undefined)).toStrictEqual([]);
      expect(modelsSetupOf(file).topModels).toStrictEqual(['opus']);
      expect(modelsSetupOf(path.join(folder, 'none.md'))).toStrictEqual({
        vendors: [],
        reviewers: [],
      });
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
