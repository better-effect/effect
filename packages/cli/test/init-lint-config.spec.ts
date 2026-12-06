import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { rowOf } from '@better-effect/lint';
import type { CatalogueRow } from '@better-effect/lint';
import { planLintConfig } from '../src/init/lint-config.ts';
import { cleanupProjects, makeProject } from './support/project.ts';

const SOURCE = { 'src/a.ts': 'export const a = 1;\n' };
const TSCONFIG = 'tsconfig.json';
const BASE = 'base.json';
const TYPED_TIER = 'recommended-type-checked';
const PLAIN_TIER = 'recommended';
const NEEDS_NULL_CHECKS = { flag: 'strictNullChecks', value: true };
const GATED = 'no-pipe-chains';
const UNGATED = 'no-throw-in-op';

const config = (compilerOptions: Readonly<Record<string, unknown>>, extra = {}): string =>
  JSON.stringify({ compilerOptions, include: ['src'], ...extra });

const gatedRows = (): readonly CatalogueRow[] => {
  const real = rowOf(GATED);
  return real === undefined ? [] : [Object.assign({}, real, { requires: [NEEDS_NULL_CHECKS] })];
};

afterAll(cleanupProjects);

describe('[init-lint-config] the lint config planned from the tsconfig of a project', () => {
  it('[IL-1] without strictNullChecks the rules that need it are absent from the text and listed with the flag', async () => {
    const dir = await makeProject({ ...SOURCE, [TSCONFIG]: config({ target: 'es2023' }) });
    const plan = planLintConfig(dir, gatedRows());
    expect(plan.text).not.toContain(GATED);
    expect(plan.text).toContain(UNGATED);
    expect(plan.leftOut.map(({ rule, flag }) => ({ rule: rule.split('/').pop(), flag }))).toEqual([
      { rule: GATED, flag: 'strictNullChecks' },
    ]);
    for (const left of plan.leftOut) {
      expect(left.line).toContain('strictNullChecks');
    }
  });

  it('[IL-2] with strictNullChecks on all rules are kept and nothing is listed', async () => {
    const dir = await makeProject({ ...SOURCE, [TSCONFIG]: config({ strict: true }) });
    const plan = planLintConfig(dir, gatedRows());
    expect(plan.text).toContain(GATED);
    expect(plan.text).toContain(UNGATED);
    expect(plan.leftOut).toEqual([]);
  });

  it('[IL-3] a readable tsconfig picks the type-checked tier and none picks the plain tier', async () => {
    const readable = await makeProject({ ...SOURCE, [TSCONFIG]: config({ strict: true }) });
    expect(planLintConfig(readable, []).tier).toBe(TYPED_TIER);
    const none = await makeProject(SOURCE);
    await rm(join(none, TSCONFIG));
    expect(planLintConfig(none, []).tier).toBe(PLAIN_TIER);
  });

  it('[IL-4] the same folder planned twice gives identical text ending in one newline', async () => {
    const dir = await makeProject({ ...SOURCE, [TSCONFIG]: config({ strict: true }) });
    const first = planLintConfig(dir, gatedRows());
    const second = planLintConfig(dir, gatedRows());
    expect(second.text).toBe(first.text);
    expect(first.text.endsWith('\n')).toBe(true);
    expect(first.text.endsWith('\n\n')).toBe(false);
  });

  it('[IL-5] an unreadable tsconfig picks the plain tier, leaves out flag rules and names the problem in the evidence', async () => {
    const dir = await makeProject({ ...SOURCE, [TSCONFIG]: '{ "compilerOptions": ' });
    const plan = planLintConfig(dir, gatedRows());
    expect(plan.tier).toBe(PLAIN_TIER);
    expect(plan.text).not.toContain(GATED);
    const line = plan.evidence.find((entry) => entry.includes('could not be read'));
    expect(line).toContain(TSCONFIG);
    expect(line).toContain('plain tier');
  });

  it('[IL-6] the evidence names the tsconfig file, the tier and each flag as on or off', async () => {
    const dir = await makeProject({ ...SOURCE, [TSCONFIG]: config({ strict: true }) });
    const { evidence } = planLintConfig(dir, []);
    expect(evidence.find((entry) => entry.startsWith('tsconfig:'))).toContain(TSCONFIG);
    expect(evidence).toContain(`tier: ${TYPED_TIER}`);
    expect(evidence).toContain('strictNullChecks: on');
    expect(evidence).toContain('isolatedDeclarations: off');
  });

  it('[IL-7] the flags of an extended base file reach the filter', async () => {
    const dir = await makeProject({
      ...SOURCE,
      [BASE]: config({ strict: true }),
      [TSCONFIG]: config({}, { extends: `./${BASE}` }),
    });
    const plan = planLintConfig(dir, gatedRows());
    expect(plan.text).toContain(GATED);
    expect(plan.leftOut).toEqual([]);
  });

  it('[IL-8] a project whose rows need no flag gets every rule of the tier', async () => {
    const dir = await makeProject({ ...SOURCE, [TSCONFIG]: config({ target: 'es2023' }) });
    const plan = planLintConfig(dir, []);
    expect(plan.leftOut).toEqual([]);
    expect(plan.text).toContain(GATED);
    expect(plan.text).toContain(UNGATED);
  });

  it('[IL-9] a folder with no tsconfig prints the line that says why the plain tier was chosen', async () => {
    const dir = await makeProject(SOURCE);
    await rm(join(dir, TSCONFIG));
    const { evidence } = planLintConfig(dir, []);
    expect(evidence.find((entry) => entry.startsWith('tsconfig:'))).toMatch(
      /none in .* plain tier/,
    );
  });
});
