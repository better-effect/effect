import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const KERNEL = path.join(ROOT, 'packages/kernel');
const RESOLVE = "console.log(import.meta.resolve('#live-registry'))";
const BUNDLE =
  "import { build } from 'esbuild'; const r = await build({ entryPoints: [process.env.E], bundle: true, minify: true, format: 'esm', platform: 'neutral', target: 'es2022', write: false, metafile: true, logLevel: 'silent', external: ['node:*', 'zod', 'zod/*'], conditions: process.env.C === '' ? [] : [process.env.C] }); const hits = Object.keys(r.metafile.inputs).filter((p) => p.includes('live-registry')); console.log(hits); process.exit(hits.some((p) => p.endsWith('/live-registry.js')) ? 1 : 0)";

function show(
  label: string,
  command: string,
  args: readonly string[],
  cwd: string,
  env: Record<string, string> = {},
): void {
  const child = spawnSync(command, [...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, ...env },
    timeout: 120_000,
  });
  process.stdout.write(
    `### ${label}\n${child.stdout}${child.stderr}\nexit ${String(child.status)}\n`,
  );
}

describe('temporary verification output of #466', () => {
  it('prints the outputs of the verification commands', () => {
    for (const flags of [[], ['--conditions=development']]) {
      show(
        `resolve ${flags.join(' ')}`,
        process.execPath,
        [...flags, '--input-type=module', '-e', RESOLVE],
        KERNEL,
        { NODE_OPTIONS: '' },
      );
    }
    for (const entry of ['packages/kernel/dist/index.js', 'packages/core/dist/index.js']) {
      for (const condition of ['', 'development']) {
        show(
          `bundle E=${entry} C=${condition}`,
          process.execPath,
          ['--input-type=module', '-e', BUNDLE],
          ROOT,
          { E: entry, C: condition, NODE_OPTIONS: '' },
        );
      }
    }
    show('dist-scan', 'pnpm', ['nx', 'dist-scan', 'kernel', '--output-style=static'], ROOT);
    show('api-report', 'pnpm', ['nx', 'run', 'kernel:api-report', '--output-style=static'], ROOT);
    const imports = readFileSync(path.join(KERNEL, 'dist/op.js'), 'utf8')
      .split('\n')
      .filter((line) => line.includes('#live-registry'));
    process.stdout.write(`### dist/op.js\n${imports.join('\n')}\n`);
    expect(imports).toHaveLength(1);
  });
});
