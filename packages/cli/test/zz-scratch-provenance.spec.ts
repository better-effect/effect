import { afterAll, describe, expect, it, rs } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import { nodeFs } from '../src/node-host.ts';
import type { Ports } from '../src/ports.ts';
import {
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
} from './support/project.ts';
import { valueOfOp } from './support/op-value.ts';

rs.setConfig({ testTimeout: PIPELINE_TEST_TIMEOUT_MS });
afterAll(cleanupProjects);

const PAY = 'src/pay.ts';
const IMPORTS = [
  "import { Duration, Effect } from 'effect';",
  "import { idempotent } from '@better-effect/core';",
  "import { retry } from '@better-effect/schedule';",
].join('\n');
const WRITTEN = 'Effect.retry(Effect.timeout(ping(), Duration.millis(50)), { times: 2 })';
const BY_HAND = 'retry(idempotent(Effect.timeout(pong(), Duration.millis(60))), { times: 2 })';
const pairOf = (first: string, second: string): string =>
  `${IMPORTS}\nexport const pair = () => [\n  ${first},\n  ${second},\n];\n`;
const MIXED = pairOf(BY_HAND, WRITTEN);
const UNCHANGED = `import { idempotent } from '@better-effect/core';\nexport const manual = idempotent(pong());\n`;

async function ran(source: string, spelled: (cwd: string) => string, failAt = 0) {
  const cwd = await makeProject({ [PAY]: source });
  let reads = 0;
  const ports: Ports = {
    ...realPorts,
    fs: {
      ...nodeFs,
      readText: async (path) => {
        if (path.endsWith('pay.ts')) {
          reads += 1;
          if (reads === failAt) return Promise.reject(new Error('scratch read failure'));
        }
        return nodeFs.readText(path);
      },
    },
  };
  const plugin = await loadRealPlugin();
  const result = await valueOfOp(runCodemod({ cwd, files: [spelled(cwd)], plugin }, ports));
  return { result, reads, text: await readFileText(cwd, PAY) };
}

describe('scratch', () => {
  it('each spelling of the path marks only the written call', async () => {
    const spellings: readonly ((cwd: string) => string)[] = [
      () => PAY,
      () => `./${PAY}`,
      () => 'src//pay.ts',
      () => 'src/../src/pay.ts',
      (cwd) => `${cwd}/${PAY}`,
    ];
    for (const source of [MIXED, pairOf(WRITTEN, BY_HAND)]) {
      for (const spelled of spellings) {
        const { result, text } = await ran(source, spelled);
        const line = text.split('\n').findIndex((row) => row.includes('ping()')) + 1;
        expect(result.idempotentMarks).toStrictEqual([
          { file: PAY, line, op: 'pair', oldRetry: WRITTEN },
        ]);
        expect(result.idempotentCallsBefore).toStrictEqual(new Map([[PAY, 1]]));
        expect(result.changedFiles).toHaveLength(1);
        expect(result.errors).toStrictEqual([]);
      }
    }
  });

  it('a failed read before the run is a file error and leaves the file', async () => {
    for (const source of [MIXED, UNCHANGED]) {
      const { result, text } = await ran(source, () => PAY, 2);
      expect(result.errors.map((error) => error.file)).toStrictEqual([PAY]);
      expect(result.idempotentCallsBefore).toStrictEqual(new Map());
      expect(result.idempotentMarks).toStrictEqual([]);
      expect(text).toBe(source);
    }
  });

  it('a failed read after the format is a file error', async () => {
    const clean = await ran(MIXED, () => PAY);
    const { result } = await ran(MIXED, () => PAY, clean.reads);
    expect(result.errors.map((error) => error.file)).toStrictEqual([PAY]);
    expect(result.idempotentMarks).toStrictEqual([]);
  });

  it('a failed hint read and an empty file give no error', async () => {
    const hinted = await ran(MIXED, () => PAY, 1);
    expect(hinted.result.errors).toStrictEqual([]);
    const empty = await ran('', () => PAY);
    expect(empty.result.errors).toStrictEqual([]);
    expect(empty.result.idempotentCallsBefore).toStrictEqual(new Map([[PAY, 0]]));
  });
});
