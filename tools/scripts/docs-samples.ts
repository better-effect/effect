import { globSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { argv } from 'node:process';
import { fencedBlocks, sampleShapes } from './airlocks/docs-samples-ts.ts';

export type SampleRule = 'copied-result-switch' | 'placeholder-op-name';

export interface SampleFinding {
  readonly file: string;
  readonly line: number;
  readonly rule: SampleRule;
}

export interface SampleReport {
  readonly checked: readonly string[];
  readonly findings: readonly SampleFinding[];
}

export const SAMPLE_PAGES: readonly string[] = ['docs/**/*.md', 'packages/*/README.md'];

export const SAMPLE_SOURCES: readonly string[] = ['docs/**/*.ts', 'docs/**/*.tsx'];

export const SKIPPED_SAMPLE_PREFIXES: readonly string[] = [
  'docs/architecture/',
  'docs/migration/exports/',
];

export const SWITCH_EXEMPT_PREFIXES: readonly string[] = ['docs/specs/'];

export const FULL_SWITCH_ALLOWANCES: ReadonlyMap<string, number> = new Map([
  ['docs/conversion/C07-effect-ai-01.md', 1],
  ['docs/conversion/P01-docs-v4.md', 1],
]);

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

export const RESULT_KINDS: readonly string[] = ['ok', 'failure', 'defect', 'aborted'];

export const NAMED_BUILDERS: readonly string[] = ['op', 'withSpan'];

export const PLACEHOLDER_OP_NAME = 'name';

export const RULE_MESSAGES: Readonly<Record<SampleRule, string>> = {
  'copied-result-switch':
    'a switch over all four result kinds is a copy: use use() in an op, unwrap() in a script or a test, or one edge helper such as toResponse',
  'placeholder-op-name': `"${PLACEHOLDER_OP_NAME}" is a placeholder: give the op a descriptive name, such as 'loadUser'`,
};

interface Sample {
  readonly name: string;
  readonly code: string;
  readonly offset: number;
}

function compareText(left: string, right: string): number {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

function checkedFiles(root: string): readonly string[] {
  return globSync([...SAMPLE_PAGES, ...SAMPLE_SOURCES], { cwd: root })
    .map((file) => file.split(path.sep).join('/'))
    .filter((file) => !file.split('/').includes('node_modules'))
    .filter((file) => !SKIPPED_SAMPLE_PREFIXES.some((prefix) => file.startsWith(prefix)))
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
  const { switches, calls } = sampleShapes(name, code);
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
  ];
}

function allowedSwitches(file: string): number {
  const exempt = SWITCH_EXEMPT_PREFIXES.some((prefix) => file.startsWith(prefix));
  return exempt ? Number.POSITIVE_INFINITY : (FULL_SWITCH_ALLOWANCES.get(file) ?? 0);
}

function fileFindings(root: string, file: string): readonly SampleFinding[] {
  const found = samplesOf(file, readFileSync(path.join(root, file), 'utf8'))
    .flatMap((sample) => sampleFindings(file, sample))
    .toSorted((left, right) => left.line - right.line);
  const allowed = new Set(
    found.filter(({ rule }) => rule === 'copied-result-switch').slice(0, allowedSwitches(file)),
  );
  return found.filter((entry) => !allowed.has(entry));
}

export function checkDocSamples(root: string): SampleReport {
  const checked = checkedFiles(root);
  return { checked, findings: checked.flatMap((file) => fileFindings(root, file)) };
}

function main(root: string): number {
  const { checked, findings } = checkDocSamples(root);
  for (const { file, line, rule } of findings) {
    console.error(`${file}:${String(line)} ${rule}: ${RULE_MESSAGES[rule]}`);
  }
  console.log(
    `docs samples: ${String(findings.length)} findings in ${String(checked.length)} files`,
  );
  return findings.length === 0 ? 0 : 1;
}

if (argv[1] === import.meta.filename) {
  process.exitCode = main(argv[2] ?? path.resolve(import.meta.dirname, '../..'));
}
