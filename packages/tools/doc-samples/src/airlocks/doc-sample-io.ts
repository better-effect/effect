import { spawnSync } from 'node:child_process';
import {
  globSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { airlockSync } from '@better-effect/core';
import type { SyncResult } from '@better-effect/core';
import { isRecord, isString } from '@better-effect/kernel/guards';
import {
  ioFailureOf,
  SAMPLE_DEPENDENCIES,
  SAMPLE_DEPENDENCY_HOST,
  SCRATCH_DIR,
} from '../doc-sample-model.ts';
import type { DocSample, SampleRun } from '../doc-sample-model.ts';
import { sampleFileName } from '../doc-sample-report.ts';
import type { SampleRunSettings } from '../settings.ts';
import type { ScriptIoError } from '@better-effect/tools-io/script-io-error';

export interface Scratch {
  readonly folder: string;
  readonly workspace: string;
}

export interface ScratchOptions {
  readonly workspace: string;
  readonly settings: SampleRunSettings;
}

const SCRATCH_PREFIX = 'run-';
const SCOPE = '@better-effect/';
const TSC_FILE = 'node_modules/typescript-7/bin/tsc';
const MAX_OUTPUT_BYTES = 16 * 1024 * 1024;
const JSON_INDENT = 2;

export function readPages(
  pageRoot: string,
  globs: readonly string[],
): SyncResult<ReadonlyMap<string, string>, ScriptIoError> {
  return airlockSync(() => {
    const files = globSync([...globs], { cwd: pageRoot })
      .map((file) => file.split(path.sep).join('/'))
      .filter((file) => !file.split('/').includes('node_modules'))
      .toSorted();
    return new Map(files.map((file) => [file, readFileSync(path.join(pageRoot, file), 'utf8')]));
  }, ioFailureOf);
}

export function withScratch<T>(
  { workspace, settings }: ScratchOptions,
  samples: readonly DocSample[],
  body: (scratch: Scratch) => T,
): SyncResult<T, ScriptIoError> {
  return airlockSync(() => {
    const parent = path.join(workspace, SCRATCH_DIR);
    mkdirSync(parent, { recursive: true });
    const folder = mkdtempSync(path.join(parent, SCRATCH_PREFIX));
    try {
      function linkPackages(): void {
        const packages = path.join(workspace, settings.packagesFolder);
        for (const manifestFile of globSync('*/package.json', { cwd: packages })) {
          const entry = path.dirname(manifestFile);
          const manifest: unknown = JSON.parse(
            readFileSync(path.join(packages, manifestFile), 'utf8'),
          );
          const name = isRecord(manifest) ? manifest['name'] : undefined;
          if (!isString(name) || !name.startsWith(SCOPE)) continue;
          const link = path.join(folder, 'node_modules', name);
          mkdirSync(path.dirname(link), { recursive: true });
          symlinkSync(path.join(packages, entry), link, 'dir');
        }
      }

      function linkDependencies(): void {
        const host = path.join(workspace, SAMPLE_DEPENDENCY_HOST, 'node_modules');
        for (const name of SAMPLE_DEPENDENCIES) {
          const link = path.join(folder, 'node_modules', name);
          const installed = realpathSync(path.join(host, name));
          mkdirSync(path.dirname(link), { recursive: true });
          symlinkSync(installed, link, 'dir');
        }
      }

      function writeScratch(): void {
        const json = (value: unknown): string => `${JSON.stringify(value, null, JSON_INDENT)}\n`;
        writeFileSync(path.join(folder, 'package.json'), json({ type: 'module' }));
        writeFileSync(
          path.join(folder, 'tsconfig.json'),
          json({
            extends: path.join(workspace, settings.baseConfig),
            include: ['sample-*.ts'],
            compilerOptions: {
              noEmit: true,
              composite: false,
              incremental: false,
              declaration: false,
              emitDeclarationOnly: false,
              rewriteRelativeImportExtensions: false,
              target: 'es2024',
              types: ['node'],
              customConditions: [],
            },
          }),
        );
        for (const [index, { code }] of samples.entries()) {
          writeFileSync(path.join(folder, sampleFileName(index)), code);
        }
        linkPackages();
        linkDependencies();
      }
      writeScratch();
      return body({ folder, workspace });
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  }, ioFailureOf);
}

export function runTsc({ folder, workspace }: Scratch): SyncResult<string, ScriptIoError> {
  return airlockSync(() => {
    const child = spawnSync(
      process.execPath,
      [path.join(workspace, TSC_FILE), '-p', 'tsconfig.json', '--pretty', 'false'],
      { cwd: folder, encoding: 'utf8', maxBuffer: MAX_OUTPUT_BYTES },
    );
    return `${child.stdout}\n${child.stderr}`;
  }, ioFailureOf);
}

export function runSample(
  { folder, workspace }: Scratch,
  index: number,
  timeoutMs: number,
): SyncResult<SampleRun, ScriptIoError> {
  return airlockSync(() => {
    const child = spawnSync(
      process.execPath,
      [
        '--permission',
        `--allow-fs-read=${workspace}`,
        '--import',
        path.resolve(import.meta.dirname, '../doc-sample-guard.ts'),
        sampleFileName(index),
      ],
      {
        cwd: folder,
        encoding: 'utf8',
        timeout: timeoutMs,
        killSignal: 'SIGKILL',
        maxBuffer: MAX_OUTPUT_BYTES,
      },
    );
    return { status: child.status, stderr: child.stderr };
  }, ioFailureOf);
}
