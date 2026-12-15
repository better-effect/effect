import type { ValueOf } from '@better-effect/core';
import { afterAll, describe, expect, it } from '@rstest/core';
import { check } from '../src/check.ts';
import { cleanupProjects, makeProject, projectInfo, realPorts } from './support/project.ts';
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

const PACKAGE_JSON = JSON.stringify({
  name: 'fixture',
  type: 'module',
  dependencies: { '@better-effect/core': '0.1.0-alpha.0' },
});

const CORE_SCOPE = [
  "import { op, scope } from '@better-effect/core';",
  "const body = op('work')(async () => 1);",
];

async function checkFiles(files: Readonly<Record<string, string>>) {
  const dir = await makeProject({ ...files, 'package.json': PACKAGE_JSON });
  return promiseOfOp(
    check(await projectInfo(dir), { strict: false, json: false, duplicates: false }, realPorts),
  );
}

function rulesIn(result: ValueOf<ReturnType<typeof check>>, rule: string): readonly string[] {
  return result.findings.filter((finding) => finding.rule === rule).map((finding) => finding.file);
}

afterAll(cleanupProjects);

describe('check for the migration rule rows', () => {
  it('[CG-01] [regression] bounded edge scopes report the missing deadline', async () => {
    const source = [...CORE_SCOPE, "export const task = scope(body, { onExit: 'abort' });"].join(
      '\n',
    );
    const result = await checkFiles({
      'airlocks/lambda.ts': source,
      'airlocks/workers.ts': source,
      'airlocks/main.ts': source,
    });
    expect(
      result.findings
        .filter((finding) => finding.rule === '@better-effect/bound-hard-deadlines')
        .map((finding) => [finding.file, finding.line]),
    ).toStrictEqual([
      ['airlocks/lambda.ts', 3],
      ['airlocks/main.ts', 3],
      ['airlocks/workers.ts', 3],
    ]);
    expect(result.clean).toBe(false);
    expect(result.exitCode).toBe(1);
  });

  it('[CG-02] [regression] bounded and non-edge scopes stay clean of deadline findings', async () => {
    const source = [
      ...CORE_SCOPE,
      "export const task = scope(body, { onExit: 'abort', abandonAfter: 500 });",
    ].join('\n');
    const result = await checkFiles({
      'airlocks/lambda.ts': source,
      'src/service.ts': [
        ...CORE_SCOPE,
        "export const task = scope(body, { onExit: 'join' });",
      ].join('\n'),
      'airlocks/worker-local.ts': [
        'const scope = (value: string): string => value;',
        "export const task = scope('done');",
      ].join('\n'),
    });
    expect(rulesIn(result, '@better-effect/bound-hard-deadlines')).toStrictEqual([]);
  });

  it('[CG-03] [regression] a core scope in source states its exit behaviour', async () => {
    const result = await checkFiles({
      'src/service.ts': [...CORE_SCOPE, 'export const task = scope(body);'].join('\n'),
    });
    expect(
      result.findings
        .filter((finding) => finding.rule === '@better-effect/explicit-scope-exit')
        .map((finding) => [finding.file, finding.line]),
    ).toStrictEqual([['src/service.ts', 3]]);
    expect(result.clean).toBe(false);
    expect(result.exitCode).toBe(1);
  });

  it('[CG-04] [regression] an explicit exit option and local scope stay clean of exit findings', async () => {
    const result = await checkFiles({
      'src/service.ts': [
        ...CORE_SCOPE,
        "export const task = scope(body, { onExit: 'join' });",
      ].join('\n'),
      'src/local.ts': [
        'const scope = (value: string): string => value;',
        "export const task = scope('done');",
      ].join('\n'),
    });
    expect(rulesIn(result, '@better-effect/explicit-scope-exit')).toStrictEqual([]);
  });
});
