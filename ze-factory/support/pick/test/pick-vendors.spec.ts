import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { op, run as runOp } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { pick } from '../src/pick.ts';
import type { Sources } from '../src/model.ts';
import { vendorNamed, vendorOf, vendorRulesFromFile, vendorRulesOf } from '../src/index.ts';
import type { Board, Details } from '../src/index.ts';
import { valueOf } from './support/results.ts';

const TEXT = [
  '# Models',
  '- Find the vendor by the start of the model id: `gpt-` is OpenAI, `claude-` is Anthropic, `deepseek-` is DeepSeek, `glm-` is Z.ai. A model id with another start has no vendor here.',
  '- Same-vendor reviewer: Anthropic.',
].join('\n');

function resolved<A>(value: A): Op<A> {
  return op('resolved')(async () => Promise.resolve(value));
}

describe('pick vendors: unit tests generated from this BDD description: Given the vendor line of the models file, When the pick reads the rules and names the vendor of a model, Then each start of a model id gives its vendor, a model with another start is its own vendor, a harness prefix before a slash is ignored, and the tool reads the rules from the file of the --models flag only', () => {
  it('[PK-98] vendorRulesOf reads each pair of the vendor line, and a text with no such line gives no rule (valid, invalid)', () => {
    expect(vendorRulesOf(TEXT)).toStrictEqual([
      { prefix: 'gpt-', vendor: 'OpenAI' },
      { prefix: 'claude-', vendor: 'Anthropic', reviewsOwn: true },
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
});
