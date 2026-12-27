import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import plugin, { filterByCompilerFlags } from '@better-effect/lint';
import { planStrictLintConfig } from '../src/init/lint-config.ts';
import { cleanupProjects, makeProject } from './support/project.ts';

const SOURCE = { 'src/a.ts': 'export const a = 1;\n' };
const TSCONFIG = 'tsconfig.json';
const BASE = 'base.json';
const STRICT_TIER = 'strict';
const GATED = 'explicit-return-type';
const UNGATED = 'no-throw-in-op';

const config = (compilerOptions: Readonly<Record<string, unknown>>, extra = {}): string =>
  JSON.stringify({ compilerOptions, include: ['src'], ...extra });

const lineOfLeftOut = (rule: string): string => {
  const { leftOut } = filterByCompilerFlags(plugin.configs.strict, { isolatedDeclarations: true });
  return leftOut.find((entry) => entry.rule.endsWith(`/${rule}`))?.line ?? '';
};

afterAll(cleanupProjects);

describe('[init-lint-config] the strict lint config planned from the tsconfig of a project', () => {
  it('[IL-1] a readable tsconfig selects strict and reports the flags it read', async () => {
    const dir = await makeProject({ ...SOURCE, [TSCONFIG]: config({ strict: true }) });
    const plan = planStrictLintConfig(dir);
    expect(plan.tier).toBe(STRICT_TIER);
    expect(plan.evidence.find((entry) => entry.startsWith('tsconfig:'))).toContain(TSCONFIG);
    expect(plan.evidence).toContain(`tier: ${STRICT_TIER}`);
    expect(plan.evidence).toContain('strictNullChecks: on');
    expect(plan.evidence).toContain('isolatedDeclarations: off');
  });

  it('[IL-2] a missing tsconfig selects strict and says that none was found', async () => {
    const dir = await makeProject(SOURCE);
    await rm(join(dir, TSCONFIG));
    const plan = planStrictLintConfig(dir);
    expect(plan.tier).toBe(STRICT_TIER);
    expect(plan.evidence.find((entry) => entry.startsWith('tsconfig:'))).toMatch(/none/);
    expect(plan.text).toContain(UNGATED);
  });

  it('[IL-3] an unreadable tsconfig selects strict and names the problem in the evidence', async () => {
    const dir = await makeProject({ ...SOURCE, [TSCONFIG]: '{ "compilerOptions": ' });
    const plan = planStrictLintConfig(dir);
    expect(plan.tier).toBe(STRICT_TIER);
    const line = plan.evidence.find((entry) => entry.includes('could not be read'));
    expect(line).toContain(TSCONFIG);
    expect(plan.text).toContain(UNGATED);
  });

  it('[IL-4] isolatedDeclarations on leaves explicit-return-type out and lists it with its line', async () => {
    const dir = await makeProject({
      ...SOURCE,
      [TSCONFIG]: config({ strict: true, isolatedDeclarations: true, declaration: true }),
    });
    const plan = planStrictLintConfig(dir);
    expect(plan.text).not.toContain(GATED);
    expect(plan.text).toContain(UNGATED);
    expect(
      plan.leftOut.map(({ rule, flag }) => ({ rule: rule.split('/').pop(), flag })),
    ).toStrictEqual([{ rule: GATED, flag: 'isolatedDeclarations' }]);
    expect(plan.leftOut[0]?.line).toBe(lineOfLeftOut(GATED));
    expect(plan.leftOut[0]?.line).not.toBe('');
  });

  it('[IL-5] a tsconfig with only strict true keeps the rules that need strict-family flags', async () => {
    const dir = await makeProject({ ...SOURCE, [TSCONFIG]: config({ strict: true }) });
    const plan = planStrictLintConfig(dir);
    expect(plan.leftOut).toStrictEqual([]);
    expect(plan.text).toContain(GATED);
    expect(plan.text).toContain(UNGATED);
    expect(plan.evidence).toContain('strictNullChecks: on');
  });

  it('[IL-6] a kept rule prints no left-out line but its evidence lines stay', async () => {
    const dir = await makeProject({ ...SOURCE, [TSCONFIG]: config({ strict: true }) });
    const { evidence, leftOut } = planStrictLintConfig(dir);
    expect(leftOut).toStrictEqual([]);
    expect(evidence.some((entry) => entry.includes('left out'))).toBe(false);
    expect(evidence.some((entry) => entry.startsWith('tsconfig:'))).toBe(true);
    expect(evidence).toContain(`tier: ${STRICT_TIER}`);
  });

  it('[IL-7] a flag set only in the extended base file reaches the filter', async () => {
    const dir = await makeProject({
      ...SOURCE,
      [BASE]: config({ strict: true, isolatedDeclarations: true, declaration: true }),
      [TSCONFIG]: config({}, { extends: `./${BASE}` }),
    });
    const plan = planStrictLintConfig(dir);
    expect(plan.text).not.toContain(GATED);
    expect(plan.leftOut).toHaveLength(1);
  });

  it('[IL-8] the same folder planned twice gives identical text ending in one newline', async () => {
    const dir = await makeProject({ ...SOURCE, [TSCONFIG]: config({ strict: true }) });
    const first = planStrictLintConfig(dir);
    const second = planStrictLintConfig(dir);
    expect(second).toStrictEqual(first);
    expect(first.text.endsWith('\n')).toBe(true);
    expect(first.text.endsWith('\n\n')).toBe(false);
  });

  it('[IL-9] planning writes no file in the project folder', async () => {
    const dir = await makeProject({ ...SOURCE, [TSCONFIG]: config({ strict: true }) });
    const before = await readdir(dir, { recursive: true });
    planStrictLintConfig(dir);
    expect(await readdir(dir, { recursive: true })).toStrictEqual(before);
  });
});
