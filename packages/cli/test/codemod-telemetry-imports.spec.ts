import { afterAll, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import { valueOfOp } from './support/op-value.ts';
import { coreProject, diagnosticsOf } from './support/named-error-fixtures.ts';
import {
  cleanupProjects,
  loadRealPlugin,
  readFileText,
  realPorts,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';

afterAll(cleanupProjects);

const FILE = 'src/a.ts';
const TELEMETRY_TYPES = [
  "declare module '@effect/opentelemetry' {",
  '  export namespace OtelTracer {',
  '    const layer: number;',
  '  }',
  '}',
  '',
].join('\n');
const SOURCE = [
  "import { op } from '@better-effect/core';",
  "import { OtelTracer } from '@effect/opentelemetry';",
  'declare const shape: { readonly pipe: () => number };',
  'export const same: number = shape.pipe();',
  "export const read = op('read')(async ({ use, deps }) => OtelTracer.layer);",
  '',
].join('\n');

it(
  '[TLB-13] the codemod keeps a pipe call and tidies an op body next to a telemetry import',
  async () => {
    const dir = await coreProject({ [FILE]: SOURCE, 'src/telemetry.d.ts': TELEMETRY_TYPES });
    const options = { cwd: dir, files: [FILE], plugin: await loadRealPlugin() };
    expect((await valueOfOp(runCodemod(options, realPorts))).errors).toStrictEqual([]);
    const first = await readFileText(dir, FILE);
    expect(first).toContain('export const same: number = shape.pipe();');
    expect(first).toContain("op('read')(async () => OtelTracer.layer);");
    expect(diagnosticsOf(dir, FILE)).toStrictEqual([]);
    expect((await valueOfOp(runCodemod(options, realPorts))).errors).toStrictEqual([]);
    expect(await readFileText(dir, FILE)).toBe(first);
  },
  PIPELINE_TEST_TIMEOUT_MS,
);
