import { globSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { argv, env } from 'node:process';
import { fencedBlocks, sampleShapes } from './doc-sample-blocks.ts';
import { CONFIG_OPTION, docSampleSettingsOf } from './settings.ts';
import type { SampleCheckSettings } from './settings.ts';
import { EXIT_SETUP } from '@better-effect/tools-changed-files/exit-codes';
import { BASE_FLAG, baseOf, touchedGate } from '@better-effect/tools-changed-files/touched-gate';
import { takeOption } from '@better-effect/tools-io/options';

export type SampleRule = 'copied-result-switch' | 'placeholder-op-name' | 'wildcard-module-syntax';

export interface SampleFinding {
  readonly file: string;
  readonly line: number;
  readonly rule: SampleRule;
}

export interface SampleReport {
  readonly checked: readonly string[];
  readonly findings: readonly SampleFinding[];
}

const USAGE = 'usage: docs-samples --config <file> [<root>] [--base <ref>]';

export const SAMPLE_LANGUAGES: ReadonlyMap<string, string> = new Map([
  ['ts', '.ts'],
  ['typescript', '.ts'],
  ['mts', '.mts'],
  ['tsx', '.tsx'],
  ['js', '.js'],
  ['javascript', '.js'],
  ['mjs', '.mjs'],
  ['jsx', '.jsx'],
]);

export const RESULT_KINDS: readonly string[] = Object.freeze([
  'ok',
  'failure',
  'defect',
  'aborted',
]);

export const NAMED_BUILDERS: readonly string[] = Object.freeze(['op', 'traced']);

export const PLACEHOLDER_OP_NAME = 'name';

export const RULE_MESSAGES: Readonly<Record<SampleRule, string>> = Object.freeze({
  'copied-result-switch':
    'a switch over all four result kinds is a copy: use use() in an op, unwrap() in a script or a test, or one edge helper such as toResponse',
  'placeholder-op-name': `"${PLACEHOLDER_OP_NAME}" is a placeholder: give the op a descriptive name, such as 'loadUser'`,
  'wildcard-module-syntax':
    "a wildcard import or export hides what the sample takes (DL-264): name each import and export, for example import { z } from 'zod/mini'",
});

interface Sample {
  readonly name: string;
  readonly code: string;
  readonly offset: number;
}

function compareText(left: string, right: string): number {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

function checkedFiles(root: string, { pages, sources }: SampleCheckSettings): readonly string[] {
  return globSync([...pages, ...sources], { cwd: root })
    .map((file) => file.split(path.sep).join('/'))
    .filter((file) => !file.split('/').includes('node_modules'))
    .toSorted(compareText);
}

function samplesOf(file: string, text: string): readonly Sample[] {
  if (!file.endsWith('.md')) return [{ name: file, code: text, offset: 0 }];
  return fencedBlocks(text).flatMap(({ info, text: code, openingLine }) => {
    const [language = ''] = info.split(' ');
    const extension = SAMPLE_LANGUAGES.get(language);
    return extension === undefined
      ? []
      : [{ name: `sample${extension}`, code, offset: openingLine }];
  });
}

function sampleFindings(file: string, { name, code, offset }: Sample): readonly SampleFinding[] {
  const { switches, calls, wildcards } = sampleShapes(name, code);
  const found = (line: number, rule: SampleRule): SampleFinding => ({
    file,
    line: offset + line,
    rule,
  });
  return [
    ...switches
      .filter(({ labels }) => RESULT_KINDS.every((kind) => labels.includes(kind)))
      .map(({ line }) => found(line, 'copied-result-switch')),
    ...calls
      .filter(({ callee }) => NAMED_BUILDERS.includes(callee))
      .filter(({ firstText }) => firstText === PLACEHOLDER_OP_NAME)
      .map(({ line }) => found(line, 'placeholder-op-name')),
    ...wildcards.map(({ line }) => found(line, 'wildcard-module-syntax')),
  ];
}

function fileFindings(root: string, file: string): readonly SampleFinding[] {
  return samplesOf(file, readFileSync(path.join(root, file), 'utf8'))
    .flatMap((sample) => sampleFindings(file, sample))
    .toSorted((left, right) => left.line - right.line);
}

export function checkDocSamples(root: string, settings: SampleCheckSettings): SampleReport {
  const checked = checkedFiles(root, settings);
  return { checked, findings: checked.flatMap((file) => fileFindings(root, file)) };
}

function main(args: readonly string[], cwd: string): number {
  const { value, rest } = takeOption(args, CONFIG_OPTION);
  const settings = docSampleSettingsOf(value, cwd);
  const repeated = rest.some((arg) => arg === CONFIG_OPTION || arg.startsWith(`${CONFIG_OPTION}=`));
  if (settings === undefined || repeated) {
    console.error(USAGE);
    return EXIT_SETUP;
  }
  const root = rest.find(
    (arg) => !arg.startsWith('--') && rest[rest.indexOf(arg) - 1] !== BASE_FLAG,
  );
  const folder = root ?? cwd;
  const { findings } = checkDocSamples(folder, settings.check);
  return touchedGate({
    label: 'docs samples',
    findings,
    format: ({ file, line, rule }) => `${file}:${String(line)} ${rule}: ${RULE_MESSAGES[rule]}`,
    root: folder,
    base: baseOf(rest),
    environment: env,
  });
}

if (argv[1] === import.meta.filename) {
  process.exitCode = main(argv.slice(2), process.cwd());
}
