import { afterAll, describe, expect, it } from '@rstest/core';
import { checkConfigs } from '../src/check/configs.ts';
import { cleanupProjects, makeProject, realPorts } from './support/project.ts';

afterAll(cleanupProjects);

async function findingsFor(compilerOptions: Readonly<Record<string, unknown>>) {
  const dir = await makeProject({
    'tsconfig.json': JSON.stringify({ compilerOptions }, null, 2),
  });
  return checkConfigs(dir, realPorts);
}

const messagesOf = (findings: Awaited<ReturnType<typeof findingsFor>>): readonly string[] =>
  findings.map((finding) => finding.message);

describe('[check/configs] tsconfig lists', () => {
  it('[CFG-01] [regression] paths aliases, path targets and plugins that name Effect packages give one CK-04 finding each', async () => {
    const findings = await findingsFor({
      paths: { 'effect/*': ['./vendor/x/*'], app: ['effect/dist/index'] },
      plugins: [{ name: '@effect/language-service' }],
    });
    expect(findings.map((finding) => finding.rule)).toStrictEqual(['CK-04', 'CK-04', 'CK-04']);
    expect(findings.map((finding) => finding.file)).toStrictEqual([
      'tsconfig.json',
      'tsconfig.json',
      'tsconfig.json',
    ]);
    expect(messagesOf(findings)).toStrictEqual([
      '`effect/*` is still referenced in `compilerOptions.paths`; remove it.',
      '`effect/dist/index` is still referenced in `compilerOptions.paths`; remove it.',
      '`@effect/language-service` is still referenced in `compilerOptions.plugins`; remove it.',
    ]);
  });

  it('[CFG-02] [regression] a path target that is a string and a plugins field that is an object give no target or plugin finding', async () => {
    const findings = await findingsFor({ paths: { app: 'effect' }, plugins: { name: 'effect' } });
    expect(findings).toStrictEqual([]);
  });

  it('[CFG-03] [regression] list entries that are not strings or records are skipped', async () => {
    const findings = await findingsFor({
      paths: { app: [1, null, { x: 1 }, 'effect'] },
      plugins: [null, 7, 'effect', { name: 3 }, { name: 'effect' }],
    });
    expect(messagesOf(findings)).toStrictEqual([
      '`effect` is still referenced in `compilerOptions.paths`; remove it.',
      '`effect` is still referenced in `compilerOptions.plugins`; remove it.',
    ]);
  });

  it('[CFG-04] [regression] paths and plugins that are null give no finding', async () => {
    const findings = await findingsFor({ paths: null, plugins: null });
    expect(findings).toStrictEqual([]);
  });
});
