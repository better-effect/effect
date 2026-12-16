import { createRequire } from 'node:module';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import { logTemplate } from '../src/templates/log.ts';
import {
  cleanupProjects,
  linkWorkspace,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
} from './support/project.ts';
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

afterAll(cleanupProjects);

const tscPath = createRequire(import.meta.url).resolve('typescript/bin/tsc');
const STYLE = { importStyle: 'packages', extension: '.ts' } as const;

const FAKE = [
  "import { Logger } from 'effect';",
  '',
  'const logs: string[] = [];',
  'export const fakeLogs = Logger.layer([Logger.make(({ message }) => logs.push(String(message)))]);',
  '',
].join('\n');

const CONSUMER = [
  "import type { MigratedLogger } from './migrated/log.ts';",
  "import { fakeLogs } from './fake.ts';",
  '',
  'export const layer: { readonly log: () => MigratedLogger } = fakeLogs;',
  '',
].join('\n');

async function tsc(dir: string): Promise<{ readonly code: number; readonly output: string }> {
  const checked = await realPorts.exec.run(
    process.execPath,
    [tscPath, '--noEmit', '-p', 'tsconfig.json'],
    dir,
  );
  return { code: checked.code, output: checked.stdout + checked.stderr };
}

async function migrated(files: Readonly<Record<string, string>>) {
  const dir = await makeProject({
    ...files,
    'src/migrated/log.ts': logTemplate.text(STYLE),
  });
  await linkWorkspace(dir, ['core']);
  const plugin = await loadRealPlugin();
  const options = { cwd: dir, files: ['src/fake.ts'], plugin };
  const one = await promiseOfOp(runCodemod(options, realPorts));
  expect(one.errors).toStrictEqual([]);
  const first = await readFileText(dir, 'src/fake.ts');
  const checked = await tsc(dir);
  const two = await promiseOfOp(runCodemod(options, realPorts));
  expect(two.errors).toStrictEqual([]);
  return { first, second: await readFileText(dir, 'src/fake.ts'), checked };
}

describe('generated logger accepts value-returning fakes', () => {
  it('[T-1353] the migrated fake that returns the pushed length type-checks', async () => {
    const { first, checked } = await migrated({
      'src/fake.ts': FAKE,
      'src/consumer.ts': CONSUMER,
    });
    expect(first).toContain('logs.push(String(message))');
    expect(checked.output).not.toMatch(/TS2345/);
    expect(checked.output).not.toMatch(/consumer\.ts/);
  }, 60_000);

  it('[T-1353] the generated logger keeps void returns', () => {
    const text = logTemplate.text(STYLE);
    for (const level of ['debug', 'info', 'warn', 'error']) {
      expect(text).toContain(`  ${level}(message: string, fields?: LogFields): void;`);
    }
    expect(text).toContain('  child(attributes: LogFields): MigratedLogger;');
  });

  it('[T-1353] a fake with a wrong parameter type is still rejected', async () => {
    const dir = await makeProject({
      'src/migrated/log.ts': logTemplate.text(STYLE),
      'src/bad.ts': [
        "import type { MigratedLogger } from './migrated/log.ts';",
        "import { consoleLogger } from './migrated/log.ts';",
        'export const bad: MigratedLogger = { ...consoleLogger(), info: (message: number) => message };',
        '',
      ].join('\n'),
    });
    const checked = await tsc(dir);
    expect(checked.code).not.toBe(0);
    expect(checked.output).toMatch(/bad\.ts/);
  }, 60_000);

  it('[T-1353] a second run changes nothing', async () => {
    const { first, second } = await migrated({ 'src/fake.ts': FAKE, 'src/consumer.ts': CONSUMER });
    expect(second).toBe(first);
  }, 60_000);
});
