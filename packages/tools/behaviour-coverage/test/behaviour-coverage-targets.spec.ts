import { rmSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { parseJson } from '@better-effect/tools-io/script-io';
import { assertOk } from '../../../kernel/test/support/outcomes.ts';
import {
  CORE_ROWS,
  DEFAULT_PACKAGES_ROOT,
  DEMO,
  DEMO_DECLARATION,
  DEMO_SPEC,
  PENDING,
  apiReport,
  makeTree,
  registerBehaviourHooks,
  reportFile,
  run,
  specRows,
  targetRows,
  titled,
  writeFiles,
} from './support/behaviour-tree.ts';
import type { Output } from './support/behaviour-tree.ts';

const DEMO_SPEC_PATH = `${DEFAULT_PACKAGES_ROOT}/${DEMO_SPEC}`;
const LAZY_DECLARATION = 'export function lazy(): Handle;';
const DUE = `core: spec row ${PENDING} has no test titled [${PENDING}]`;

registerBehaviourHooks();

function waitsFor(name: string): string {
  return `warning: core: spec row ${PENDING} waits for the export ${name}`;
}

function touchedTree(target: string, ...declarations: readonly string[]): string {
  const root = makeTree({
    rows: { core: [...specRows(DEMO), ...targetRows(target, PENDING)] },
    specs: { [DEMO_SPEC]: titled(DEMO) },
    extra: { [reportFile('core')]: apiReport(DEMO_DECLARATION, ...declarations) },
  });
  writeFiles(root, { [DEMO_SPEC_PATH]: `${titled(DEMO)}// edited\n` });
  return root;
}

async function touched(target: string, ...declarations: readonly string[]): Promise<Output> {
  return run(touchedTree(target, ...declarations));
}

describe('behaviour-coverage targets', () => {
  it('[BC-19] a row whose export does not exist is a warning in a touched package, and names the export', async () => {
    const result = await touched('lazy');
    expect(result.code).toBe(0);
    expect(result.text).toContain(waitsFor('lazy'));
    expect(result.text).toContain('0 findings in touched packages, 1 rows wait for an export');
  });

  it('[BC-20] the change that adds the export to the API report makes its rows fail', async () => {
    const root = touchedTree('lazy');
    expect((await run(root)).code).toBe(0);
    writeFiles(root, { [reportFile('core')]: apiReport(DEMO_DECLARATION, LAZY_DECLARATION) });
    const result = await run(root);
    expect(result.code).toBe(1);
    expect(result.text).toContain(DUE);
    expect(result.text).not.toContain('waits for the export');
  });

  it('[BC-21] a row that waits is a warning in an untouched package too, and the JSON output lists it', async () => {
    const root = makeTree({ rows: { core: targetRows('lazy', PENDING) } });
    const result = await run(root, ['--json']);
    expect(result.code).toBe(0);
    expect(assertOk(await parseJson(result.text, 'the JSON report'))).toMatchObject({
      warnings: [],
      waiting: [`core: spec row ${PENDING} waits for the export lazy`],
      failures: [],
    });
  });

  it.each([
    ['no target', {}],
    ['an empty target', { target: '' }],
    ['a target that is no string', { target: ['demo'] }],
    ['a call instead of a name', { target: 'lazy()' }],
    ['a target with a full package name', { target: '@better-effect/core#demo' }],
    ['a list with a comma', { target: 'demo, lazy' }],
    ['a member of a member', { target: 'demo.a.b' }],
  ])('[BC-22] a spec row with %s ends the run with exit 2 and the row id', async (_name, field) => {
    const root = makeTree({ rows: { core: specRows(PENDING) } });
    writeFiles(root, {
      [CORE_ROWS]: `${JSON.stringify({ id: PENDING, kind: 'spec', ...field })}\n`,
    });
    const result = await run(root);
    expect(result.code).toBe(2);
    expect(result.text).toContain(`${CORE_ROWS}:1: spec row ${PENDING} needs a valid "target"`);
  });

  it.each([
    ['an interface', 'export interface Handle { refresh(): void; }'],
    ['a class', 'export class Handle { refresh(): void; }'],
    ['a type literal', 'export type Handle = { readonly refresh: () => void; };'],
    ['an intersection', 'export type Handle = Base & ({ refresh(): void; });'],
    ['a constant', 'export const Handle: { readonly refresh: () => void; };'],
  ])('[BC-23] a member is an export when %s of the report declares it', async (_name, declared) => {
    expect((await touched('Handle.refresh')).code).toBe(0);
    const result = await touched('Handle.refresh', declared);
    expect(result.code).toBe(1);
    expect(result.text).toContain(DUE);
  });

  it.each([
    ['a type without the member', 'export type Handle = () => void;'],
    ['another member', 'export interface Handle { clear(): void; }'],
    ['a type that is not exported', 'interface Handle { refresh(): void; }'],
  ])('[BC-24] a row for a member waits when the report has only %s', async (_name, declared) => {
    const result = await touched('Handle.refresh', declared);
    expect(result.code).toBe(0);
    expect(result.text).toContain(waitsFor('Handle.refresh'));
  });

  it('[BC-25] a name that the package exports again counts, with each of its members', async () => {
    for (const target of ['Policy', 'Policy.next']) {
      expect((await touched(target)).code).toBe(0);
      const result = await touched(target, 'export { Policy }');
      expect(result.code).toBe(1);
      expect(result.text).toContain(DUE);
    }
  });

  it('[BC-26] a row with two names waits until both exist, and names only the missing ones', async () => {
    const result = await touched('lazy + other');
    expect(result.code).toBe(0);
    expect(result.text).toContain(waitsFor('lazy, other'));
    const both = await touched('demo + lazy', LAZY_DECLARATION);
    expect(both.code).toBe(1);
    expect(both.text).toContain(DUE);
  });

  it('[BC-27] a name with a package in front is read from the report of that package', async () => {
    const root = touchedTree('demo + wire#lazy');
    writeFiles(root, { [reportFile('wire')]: apiReport(DEMO_DECLARATION) });
    const waiting = await run(root);
    expect(waiting.code).toBe(0);
    expect(waiting.text).toContain(waitsFor('wire#lazy'));
    writeFiles(root, { [reportFile('wire')]: apiReport(LAZY_DECLARATION) });
    const due = await run(root);
    expect(due.code).toBe(1);
    expect(due.text).toContain(DUE);
  });

  it.each([
    ['the package of the row', 'demo', 'core'],
    ['a package in front of a name', 'demo + wire#lazy', 'wire'],
  ])(
    '[BC-28] a package with rows and no API report ends the run with exit 2 and the path for %s',
    async (_name, target, packageName) => {
      const root = touchedTree(target);
      rmSync(path.join(root, reportFile(packageName)), { force: true });
      const result = await run(root);
      expect(result.code).toBe(2);
      expect(result.text).toContain(reportFile(packageName));
    },
  );
});
