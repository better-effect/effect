import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { op, run as runOp } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { pick } from '../src/pick.ts';
import type { Sources } from '../src/model.ts';
import {
  chooseWhole,
  modelsSetupOf,
  sameVendorReviewersFromFile,
  sameVendorReviewersOf,
  vendorNamed,
  vendorOf,
  vendorRulesFromFile,
  vendorRulesOf,
} from '../src/index.ts';
import type { Board, Details, Worker } from '../src/index.ts';
import { valueOf } from './support/results.ts';

const TEXT = [
  '# Models',
  '- Find the vendor by the start of the model id: `gpt-` is OpenAI, `claude-` is Anthropic, `deepseek-` is DeepSeek, `glm-` is Z.ai. A model id with another start has no vendor here.',
  '- Same-vendor reviewer: Anthropic.',
].join('\n');

function resolved<A>(value: A): Op<A> {
  return op('resolved')(async () => Promise.resolve(value));
}

const OPUS: Worker = {
  id: 'worker-1',
  model: 'claude-opus-5-5',
  vendor: 'Anthropic',
  states: ['plan-review', 'red-review', 'code-review', 'merge'],
  vendorRules: vendorRulesOf(TEXT),
};

const AUTHOR_LINES: ReadonlyMap<number, string> = new Map([
  [1, 'PLAN READY round=1 planner=worker-2 model=claude-sonnet-5-5'],
  [2, 'RED READY round=1 worker=worker-2 model=claude-sonnet-5-5 sha=a'],
  [3, 'GREEN READY round=1 worker=worker-2 model=claude-sonnet-5-5 sha=a'],
  [4, 'GREEN READY round=1 worker=worker-2 model=claude-sonnet-5-5 sha=a'],
  [5, 'PLAN READY round=1 planner=worker-1 model=claude-opus-5-5'],
]);

const REVIEW_BOARD: Board = {
  issues: ['plan-review', 'red-review', 'code-review', 'merge', 'plan-review'].map(
    (state, index) => ({
      number: index + 1,
      title: 'item',
      labels: [`stage:${state}`],
      createdAt: '2026-12-01T00:00:00Z',
      body: '',
      blockedBy: 0,
      blocking: 0,
    }),
  ),
  pulls: [3, 4].map((issue) => ({
    number: issue + 20,
    draft: false,
    branch: `issue-${String(issue)}`,
    headSha: 'a',
    body: `Closes #${String(issue)}`,
    trusted: true,
    sameRepository: true,
  })),
  claimRefs: new Set(),
  now: Date.parse('2026-12-12T20:00:00Z'),
};

const REVIEW_DETAILS: Details = {
  comments: (issue) =>
    resolved([
      {
        createdAt: '2026-12-12T19:00:00Z',
        body: AUTHOR_LINES.get(issue) ?? '',
        trusted: true,
      },
    ]),
  checksDone: () => resolved(true),
  blockers: () => resolved([]),
};

async function offered(worker: Worker): Promise<readonly number[]> {
  const picks = valueOf(await runOp(chooseWhole(REVIEW_BOARD, worker, REVIEW_DETAILS, 20)));
  return picks.map((each) => each.number).toSorted((a, b) => a - b);
}

describe('pick vendors: unit tests generated from this BDD description: Given the vendor line of the models file, When the pick reads the rules and names the vendor of a model, Then each start of a model id gives its vendor, a model with another start is its own vendor, a harness prefix before a slash is ignored, the tool reads the rules from the file of the --models flag only, and a worker of a vendor that the file names as a same-vendor reviewer gets the reviews and the merges of its vendor but never the review of its own work', () => {
  it('[PK-98] vendorRulesOf reads each pair of the vendor line, and a text with no such line gives no rule (valid, invalid)', () => {
    expect(vendorRulesOf(TEXT)).toStrictEqual([
      { prefix: 'gpt-', vendor: 'OpenAI' },
      { prefix: 'claude-', vendor: 'Anthropic' },
      { prefix: 'deepseek-', vendor: 'DeepSeek' },
      { prefix: 'glm-', vendor: 'Z.ai' },
    ]);
    expect(vendorRulesOf('- Same-vendor reviewer: Anthropic.')).toStrictEqual([]);
  });

  it('[PK-99] vendorOf names the vendor by the start of the model id, ignores a harness prefix, and gives the model itself when no rule fits (valid, exceptional)', () => {
    const rules = vendorRulesOf(TEXT);
    expect(vendorOf('claude-opus-5-5', rules)).toBe('Anthropic');
    expect(vendorOf('opencode-go/deepseek-v4', rules)).toBe('DeepSeek');
    expect(vendorOf('gemini-3', rules)).toBe('gemini-3');
    expect(vendorNamed('anthropic', rules)).toBe('Anthropic');
    expect(vendorNamed('Gemini', rules)).toBeUndefined();
  });

  it('[PK-3423-1] [regression] vendorOf names Z.ai for a model id that starts with glm- (valid) @DL-491', () => {
    expect(vendorOf('glm-5', vendorRulesOf(TEXT))).toBe('Z.ai');
  });

  it('[PK-100] vendorRulesFromFile reads a models file and gives no rule for a file that is missing (valid, exceptional)', () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'pick-vendors-'));
    try {
      const file = path.join(folder, 'models.md');
      writeFileSync(file, TEXT);
      expect(vendorRulesFromFile(file)).toHaveLength(4);
      expect(vendorRulesFromFile(path.join(folder, 'missing.md'))).toStrictEqual([]);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it('[PK-101] the pick tool passes the file of --models to the sources and takes the vendor of the worker from the rules (valid)', async () => {
    const seen: (string | undefined)[] = [];
    const board: Board = { issues: [], pulls: [], claimRefs: new Set(), now: 0 };
    const details: Details = {
      comments: () => resolved([]),
      checksDone: () => resolved(true),
      blockers: () => resolved([]),
    };
    const sources: Sources = {
      board: () => resolved(board),
      details: () => details,
      vendorRules: (file) => {
        seen.push(file);
        return vendorRulesOf(TEXT);
      },
    };
    const args = ['--worker', 'w', '--model', 'gpt-6-luna'];
    valueOf(await runOp(pick([...args, '--models', 'models.md'], sources)));
    valueOf(await runOp(pick(args, sources)));
    expect(seen).toStrictEqual(['models.md', undefined]);
  });

  it('[PK-141] a same-vendor reviewer gets the reviews and the merge of another worker of its vendor and never the review of its own work, and another worker gets none of them (valid, invalid)', async () => {
    expect(await offered({ ...OPUS, sameVendorReviewer: true })).toStrictEqual([1, 2, 3, 4]);
    expect(await offered({ ...OPUS, sameVendorReviewer: false })).toStrictEqual([]);
    expect(await offered(OPUS)).toStrictEqual([]);
  });

  it('[PK-142] sameVendorReviewersOf names each vendor once, and a text or a file with no such line names none (valid, invalid, exceptional)', () => {
    expect(sameVendorReviewersOf(`${TEXT}\n${TEXT}`)).toStrictEqual(['Anthropic']);
    expect(sameVendorReviewersOf('- The fallback reviewers are Grok.')).toStrictEqual([]);
    const folder = mkdtempSync(path.join(tmpdir(), 'pick-reviewers-'));
    try {
      const file = path.join(folder, 'models.md');
      writeFileSync(file, TEXT);
      expect(sameVendorReviewersFromFile(file)).toStrictEqual(['Anthropic']);
      expect(sameVendorReviewersFromFile(path.join(folder, 'missing.md'))).toStrictEqual([]);
      expect(modelsSetupOf(file)).toStrictEqual({
        vendors: vendorRulesOf(TEXT),
        reviewers: ['Anthropic'],
      });
      expect(modelsSetupOf(undefined)).toStrictEqual({ vendors: [], reviewers: [] });
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it('[PK-143] the pick tool gives the reviews of its vendor to a worker whose vendor the models file names, and not to a worker of another vendor (valid, invalid)', async () => {
    const authored: Details = {
      ...REVIEW_DETAILS,
      comments: () =>
        resolved([
          {
            createdAt: '2026-12-12T19:00:00Z',
            body: 'PLAN READY round=1 planner=worker-2 model=gpt-6-luna',
            trusted: true,
          },
        ]),
    };
    const sources = (details: Details): Sources => ({
      board: () => resolved(REVIEW_BOARD),
      details: () => details,
      vendorRules: () => vendorRulesOf(TEXT),
      sameVendorReviewers: () => sameVendorReviewersOf(TEXT),
    });
    const args = (model: string) => ['--worker', 'w', '--states', 'plan-review', '--model', model];
    const claude = valueOf(await runOp(pick(args('claude-opus-5-5'), sources(REVIEW_DETAILS))));
    expect(claude.lines.join('\n')).toContain('#1 plan-review');
    const luna = valueOf(await runOp(pick(args('gpt-6-luna'), sources(authored))));
    expect(luna.lines.join('\n')).not.toContain('plan-review');
  });
});
