import { spawnSync } from 'node:child_process';
import process from 'node:process';
import { afterAll, describe, expect, it } from '@rstest/core';
import { generateModules } from '../src/generate.ts';
import type { ImportStyle } from '../src/types.ts';
import {
  cleanupProjects,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
  writeTree,
} from './support/project.ts';

const SSE_ID = 'src/migrated/sse.ts';
const IMPORT =
  "import { formatSseEvent } from './migrated/sse.ts';\nexport const writeEvent = formatSseEvent;\n";

afterAll(cleanupProjects);

async function writeSse(importStyle: ImportStyle = 'packages'): Promise<{
  readonly dir: string;
  readonly generated: Awaited<ReturnType<typeof generateModules>>;
}> {
  const dir = await makeProject({ 'src/input.ts': IMPORT });
  const info = await projectInfo(dir, { importStyle });
  const generated = await generateModules(info, ['src/input.ts'], realPorts);
  return { dir, generated };
}

function probeSource(body: string): string {
  return [
    `import { formatSseEvent, formatSseRetry } from './${SSE_ID}';`,
    body,
    'process.stdout.write(JSON.stringify(result));',
  ].join('\n');
}

async function probe(dir: string, body: string): Promise<ReturnType<typeof spawnSync>> {
  await writeTree(dir, { 'probe.mjs': probeSource(body) });
  return spawnSync(process.execPath, ['probe.mjs'], { cwd: dir, encoding: 'utf8' });
}

describe('cli/templates-sse', () => {
  it('[SSE-01] src/migrated/sse.ts writes one import-free template for both import styles', async () => {
    const packages = await writeSse('packages');
    const kit = await writeSse('kit');
    expect(packages.generated).toStrictEqual([{ module: SSE_ID, path: SSE_ID, status: 'written' }]);
    expect(kit.generated).toStrictEqual(packages.generated);
    const packagesText = await readFileText(packages.dir, SSE_ID);
    const kitText = await readFileText(kit.dir, SSE_ID);
    expect(packagesText).toBe(kitText);
    expect(packagesText).not.toContain('import ');
  });

  it('[SSE-02] an existing SSE file stays unchanged', async () => {
    const dir = await makeProject({ 'src/input.ts': IMPORT, [SSE_ID]: 'mine\n' });
    const generated = await generateModules(await projectInfo(dir), ['src/input.ts'], realPorts);
    expect(generated).toStrictEqual([{ module: SSE_ID, path: SSE_ID, status: 'present' }]);
    expect(await readFileText(dir, SSE_ID)).toBe('mine\n');
  });

  it('[SSE-03] data line breaks become separate data lines', async () => {
    const cases = [
      { data: 'one', expected: 'data: one\n\n' },
      { data: '', expected: 'data: \n\n' },
      { data: 'a\nb', expected: 'data: a\ndata: b\n\n' },
      { data: 'a\r\nb', expected: 'data: a\ndata: b\n\n' },
      { data: 'a\rb', expected: 'data: a\ndata: b\n\n' },
      { data: 'a\n', expected: 'data: a\ndata: \n\n' },
    ];
    for (const { data, expected } of cases) {
      const { dir, generated } = await writeSse();
      expect(generated).toStrictEqual([{ module: SSE_ID, path: SSE_ID, status: 'written' }]);
      const result = await probe(
        dir,
        `const result = formatSseEvent({ data: ${JSON.stringify(data)} });`,
      );
      expect(result.status).toBe(0);
      expect(result.stdout).toBe(JSON.stringify(expected));
    }
  });

  it('[SSE-04] id and event precede data and an empty id is retained', async () => {
    const { dir, generated } = await writeSse();
    expect(generated).toStrictEqual([{ module: SSE_ID, path: SSE_ID, status: 'written' }]);
    const result = await probe(
      dir,
      `const result = [
  formatSseEvent({ data: 'hello', id: '42', event: 'update' }),
  formatSseEvent({ data: 'plain' }),
  formatSseEvent({ data: 'reset', id: '' }),
];`,
    );
    expect(result.status).toBe(0);
    expect(result.stdout).toBe(
      JSON.stringify([
        'id: 42\nevent: update\ndata: hello\n\n',
        'data: plain\n\n',
        'id: \ndata: reset\n\n',
      ]),
    );
  });

  it('[SSE-05] field-like text, leading spaces and non-ASCII text stay in data', async () => {
    const { dir, generated } = await writeSse();
    expect(generated).toStrictEqual([{ module: SSE_ID, path: SSE_ID, status: 'written' }]);
    const result = await probe(
      dir,
      `const result = formatSseEvent({ data: 'event: forged\\n id: 8\\ncafé 🧭' });`,
    );
    expect(result.status).toBe(0);
    expect(result.stdout).toBe(
      JSON.stringify('data: event: forged\ndata:  id: 8\ndata: café 🧭\n\n'),
    );
  });

  it('[SSE-06] line breaks in event and id and a null id are refused', async () => {
    const { dir, generated } = await writeSse();
    expect(generated).toStrictEqual([{ module: SSE_ID, path: SSE_ID, status: 'written' }]);
    const result = await probe(
      dir,
      `const capture = (run) => {
  try { run(); return ''; }
  catch (error) { return error.name + ': ' + error.message; }
};
const result = [
  capture(() => formatSseEvent({ data: '', event: 'bad\\nevent' })),
  capture(() => formatSseEvent({ data: '', event: 'bad\\revent' })),
  capture(() => formatSseEvent({ data: '', id: 'bad\\rid' })),
  capture(() => formatSseEvent({ data: '', id: 'bad\\nid' })),
  capture(() => formatSseEvent({ data: '', id: 'bad\\u0000id' })),
];`,
    );
    expect(result.status).toBe(0);
    expect(result.stdout).toBe(
      JSON.stringify([
        'RangeError: formatSseEvent: event contains a line break',
        'RangeError: formatSseEvent: event contains a line break',
        'RangeError: formatSseEvent: id contains a line break',
        'RangeError: formatSseEvent: id contains a line break',
        'RangeError: formatSseEvent: id contains a null character',
      ]),
    );
  });

  it('[SSE-07] valid retry delays are written as their own block', async () => {
    const { dir, generated } = await writeSse();
    expect(generated).toStrictEqual([{ module: SSE_ID, path: SSE_ID, status: 'written' }]);
    const result = await probe(dir, `const result = [formatSseRetry(0), formatSseRetry(3000)];`);
    expect(result.status).toBe(0);
    expect(result.stdout).toBe(JSON.stringify(['retry: 0\n\n', 'retry: 3000\n\n']));
  });

  it('[SSE-08] invalid retry delays are refused with the value', async () => {
    const { dir, generated } = await writeSse();
    expect(generated).toStrictEqual([{ module: SSE_ID, path: SSE_ID, status: 'written' }]);
    const result = await probe(
      dir,
      `const capture = (value) => {
  try { formatSseRetry(value); return ''; }
  catch (error) { return error.name + ': ' + error.message; }
};
const result = [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 1e21].map(capture);`,
    );
    expect(result.status).toBe(0);
    expect(result.stdout).toBe(
      JSON.stringify([
        'RangeError: formatSseRetry: invalid delay -1',
        'RangeError: formatSseRetry: invalid delay 1.5',
        'RangeError: formatSseRetry: invalid delay NaN',
        'RangeError: formatSseRetry: invalid delay Infinity',
        'RangeError: formatSseRetry: invalid delay 1e+21',
      ]),
    );
  });

  it('[SSE-09] each event field is read once', async () => {
    const { dir, generated } = await writeSse();
    expect(generated).toStrictEqual([{ module: SSE_ID, path: SSE_ID, status: 'written' }]);
    const result = await probe(
      dir,
      `const reads = { data: 0, event: 0, id: 0 };
const values = { data: 'hello', event: 'update', id: '42' };
const event = new Proxy({}, { get: (_target, key) => {
  if (typeof key === 'string' && key in reads) {
    reads[key] += 1;
    return values[key];
  }
} });
const text = formatSseEvent(event);
const result = { text, reads };`,
    );
    expect(result.status).toBe(0);
    expect(result.stdout).toBe(
      JSON.stringify({
        text: 'id: 42\nevent: update\ndata: hello\n\n',
        reads: { data: 1, event: 1, id: 1 },
      }),
    );
  });
});
