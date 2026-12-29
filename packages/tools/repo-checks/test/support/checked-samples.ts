import { spawnSync } from 'node:child_process';
import path from 'node:path';
import process from 'node:process';
import { isArray, isRecord } from '@better-effect/kernel/guards';
import { docSampleSettingsOf } from '@better-effect/tools-doc-samples/settings';
import { assert } from '@rstest/core';
import {
  runTsc,
  sampleFileName,
  withScratch,
} from '../../../doc-samples/test/support/doc-sample-guide.ts';
import type { DocSample } from '../../../doc-samples/test/support/doc-sample-guide.ts';
import { REPOSITORY_ROOT } from '../../src/index.ts';

export interface CheckedSamples {
  readonly typeErrors: string;
  readonly findings: readonly string[];
}

export const CHECK_TIMEOUT_MS = 240_000;

const SETTINGS_FILE = path.join(REPOSITORY_ROOT, 'tools/config/doc-samples/doc-samples.json');
const LINT_ENV = Object.freeze({
  ESLINT_FLAGS: 'unstable_native_nodejs_ts_config',
  NODE_OPTIONS: '--conditions=@better-effect/source',
});
const EXEMPTION =
  /(?:eslint|oxlint)-disable|\/\*\s*(?:eslint|oxlint)\s|@ts-(?:expect-error|ignore|nocheck)/u;

function exemptionsOf(samples: readonly DocSample[]): readonly string[] {
  return samples.flatMap(({ code }, index) =>
    code
      .split('\n')
      .flatMap((text, row) =>
        EXEMPTION.test(text) ? [`${sampleFileName(index)}:${String(row + 1)} exemption`] : [],
      ),
  );
}

function recordsOf(value: unknown): readonly Readonly<Record<string, unknown>>[] {
  return isArray(value) ? value.filter(isRecord) : [];
}

function reportOf(folder: string, bin: string, args: readonly string[]): unknown {
  const child = spawnSync(process.execPath, [path.join(REPOSITORY_ROOT, bin), ...args], {
    cwd: folder,
    encoding: 'utf8',
    env: { ...process.env, ...LINT_ENV },
  });
  assert(child.status === 0 || child.status === 1, `${bin} gave no report: ${child.stderr}`);
  const report: unknown = JSON.parse(child.stdout);
  return report;
}

function eslintFindings(folder: string, files: readonly string[]): readonly string[] {
  const config = path.join(REPOSITORY_ROOT, 'eslint.config.ts');
  const args = ['-c', config, '-f', 'json', ...files];
  const results = recordsOf(reportOf(folder, 'node_modules/eslint/bin/eslint.js', args));
  assert(results.length === files.length, 'eslint did not read every sample');
  return results.flatMap(({ filePath, messages }) => {
    const file = path.basename(String(filePath));
    const found = recordsOf(messages);
    return found.map(({ line, ruleId }) => `${file}:${String(line)} ${String(ruleId)}`);
  });
}

function oxlintFindings(folder: string, files: readonly string[]): readonly string[] {
  const config = path.join(REPOSITORY_ROOT, '.oxlintrc.json');
  const args = ['--disable-nested-config', '--no-ignore', '-c', config, '-f', 'json', ...files];
  const report = reportOf(folder, 'node_modules/oxlint/bin/oxlint', args);
  assert(isRecord(report), 'oxlint gave no report');
  assert(report['number_of_files'] === files.length, 'oxlint did not read every sample');
  return recordsOf(report['diagnostics']).map(({ code }) => `oxlint ${String(code)}`);
}

export function checkedSamples(samples: readonly DocSample[]): CheckedSamples {
  const settings = docSampleSettingsOf(SETTINGS_FILE, REPOSITORY_ROOT);
  assert(settings !== undefined, 'the doc sample settings did not load');
  const options = { workspace: REPOSITORY_ROOT, settings: settings.run };
  const files = samples.map((_, index) => sampleFileName(index));
  const checked = withScratch(options, samples, (scratch): CheckedSamples => {
    const typed = runTsc(scratch);
    assert(typed.kind === 'ok', 'tsc did not start');
    return {
      typeErrors: typed.value.trim(),
      findings: [
        ...exemptionsOf(samples),
        ...eslintFindings(scratch.folder, files),
        ...oxlintFindings(scratch.folder, files),
      ],
    };
  });
  assert(checked.kind === 'ok', checked.kind === 'failure' ? checked.error.message : 'a defect');
  return checked.value;
}
