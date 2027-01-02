import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { isRecord } from '@better-effect/kernel/guards';
import type { JSONValue } from '@better-effect/zf-model';
import { mainCareJob } from '../src/job.ts';
import { DEFAULT_PERSON_MERGES, optionProblems, optionsOf } from '../src/options.ts';

const repositoryBlock = (): JSONValue => {
  const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
  const config: unknown = JSON.parse(readFileSync(file, 'utf8'));
  const section = isRecord(config) && isRecord(config['jobOptions']) ? config['jobOptions'] : {};
  const block = section['main-care'];
  const merges = isRecord(block) ? block['personMerges'] : undefined;
  return Array.isArray(merges) ? { personMerges: merges.map(String) } : {};
};

describe('the options of the main-care job: unit tests generated from this BDD description: Given the block jobOptions.main-care, When the job reads it, Then only a list of patterns names the paths of a person', () => {
  it('[RQO-01] an absent block gives the defaults and no problem, and the job checks its block (valid)', () => {
    expect(DEFAULT_PERSON_MERGES).toStrictEqual([]);
    expect(optionsOf(undefined)).toStrictEqual({ personMerges: [] });
    expect(optionsOf({})).toStrictEqual({ personMerges: [] });
    expect(optionProblems({})).toStrictEqual([]);
    expect(mainCareJob.optionProblems?.({ other: 1 })).toStrictEqual(['other']);
  });

  it('[RQO-02] a list of patterns is kept, also an empty list (valid)', () => {
    const block = { personMerges: ['^ai-sdlc/', '^AGENTS\\.md$'] };
    expect(optionProblems(block)).toStrictEqual([]);
    expect(optionsOf(block)).toStrictEqual(block);
    expect(optionProblems({ personMerges: [] })).toStrictEqual([]);
  });

  it('[RQO-03] a text for the list, a number in it, a pattern that does not compile, a block that is no object and an unknown key each name their problem and give no pattern (invalid)', () => {
    const wrong: readonly JSONValue[] = [
      { personMerges: '^ai-sdlc/' },
      { personMerges: ['^ai-sdlc/', 7] },
      { personMerges: ['^ai-sdlc/', '('] },
      { personMerges: ['a\\-b'] },
    ];
    for (const block of wrong) {
      expect(optionProblems(block)).toStrictEqual(['personMerges']);
      expect(optionsOf(block)).toStrictEqual({ personMerges: [] });
    }
    for (const block of [['^ai-sdlc/'], 'x', 3, null]) {
      expect(optionProblems(block)).toStrictEqual(['personMerges']);
    }
    expect(optionProblems({ personMerges: [], other: true })).toStrictEqual(['other']);
    expect(optionProblems({ personMerges: 1, other: true })).toStrictEqual([
      'personMerges',
      'other',
    ]);
  });

  it('[RQO-04] the block of the repository file has no problem, each kind of path that a person merges matches, each near miss does not, and no pattern is without a path (valid, invalid)', () => {
    const block = repositoryBlock();
    expect(optionProblems(block)).toStrictEqual([]);
    const patterns = optionsOf(block).personMerges.map((pattern) => new RegExp(pattern, 'u'));
    const forPerson = (file: string): boolean => patterns.some((pattern) => pattern.test(file));
    const mine = [
      'AGENTS.md',
      'CLAUDE.md',
      'ai-sdlc/tasks/a.md',
      '.claude/settings.json',
      '.gemini/settings.json',
      'ze-factory/jobs/polish/docs/a.md',
      '.github/workflows/publish-benchmarks.yml',
      '.github/settings.yml',
      'apps/website/wrangler.toml',
      'apps/website/astro.config.ts',
      'apps/website/deploy/a.sh',
      'packages/core/src/internal/operation-registry.ts',
      '.env',
      'apps/demo/.env.local',
    ];
    expect(mine.filter((file) => !forPerson(file))).toStrictEqual([]);
    expect(patterns.filter((pattern) => !mine.some((file) => pattern.test(file)))).toStrictEqual(
      [],
    );
    const others = [
      'docs/AGENTS.md',
      'AGENTSxmd',
      'CLAUDE.md.bak',
      'docs/ai-sdlc/x.md',
      'x.claude/a',
      'docs/.gemini/a',
      'ze-factory/jobs/polish/src/docs/a.ts',
      'ze-factory/docs/runner/jobs.md',
      '.github/actions/setup/action.yml',
      'docs/.github/workflows/a.yml',
      'apps/website/src/pages/a.json',
      'apps/website/README.md',
      'packages/core/src/internal/fiber.ts',
      'packages/core/src/registry.ts',
      'src/.envoy.ts',
      'docs/env.md',
    ];
    expect(others.filter((file) => forPerson(file))).toStrictEqual([]);
  });
});
