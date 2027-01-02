import path from 'node:path';
import { err, ok } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { isArray, isRecord } from '@better-effect/kernel/guards';
import type { UnknownRecord } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { RuleFindingsError } from './errors.ts';
import type { Finding, HostName, HostOutput, RuleRequest } from './model.ts';

type Findings = SyncResult<readonly Finding[], RuleFindingsError>;

const LEVEL = 'warn';
const UNUSED_DIRECTIVES = 'reportUnusedDisableDirectives';
const EXIT_CLEAN = 0;
const EXIT_WITH_FINDINGS = 1;
const TEXT_LIMIT = 4000;
const NOT_LOADED =
  'the rule did not load; measure it with --eslint, or enable its plugin in the base config';

function refused(message: string): SyncResult<never, RuleFindingsError> {
  return err(new RuleFindingsError({ message }));
}

function ruleEntries(rules: readonly RuleRequest[]): Readonly<Record<string, readonly unknown[]>> {
  return Object.fromEntries(rules.map(({ id, options }) => [id, [LEVEL, ...options]]));
}

export function oxlintConfigText(
  base: string,
  rules: readonly RuleRequest[],
): SyncResult<string, RuleFindingsError> {
  const parsed = parseJson(base);
  if (parsed.kind === 'defect') return parsed;
  if (parsed.kind === 'failure') return refused(`not valid JSON: ${parsed.error.message}`);
  if (!isRecord(parsed.value)) return refused('the config is no JSON object');
  const { options, ...rest } = parsed.value;
  const kept = isRecord(options)
    ? Object.entries(options).filter(([name]) => name !== UNUSED_DIRECTIVES)
    : [];
  const config = {
    ...rest,
    options: Object.fromEntries(kept),
    overrides: [],
    rules: ruleEntries(rules),
  };
  return ok(`${JSON.stringify(config, null, 2)}\n`);
}

export function eslintConfigText(baseFile: string, rules: readonly RuleRequest[]): string {
  const specifier = `./${encodeURIComponent(path.basename(baseFile))}`;
  const measured = JSON.stringify(JSON.stringify(ruleEntries(rules)));
  return [
    `import base from ${JSON.stringify(specifier)};`,
    'const entries = [base].flat(Infinity);',
    'export default [',
    "  ...entries.map((entry) => ('rules' in entry ? { ...entry, rules: {} } : entry)),",
    `  { linterOptions: { ${UNUSED_DIRECTIVES}: 'off' } },`,
    `  { files: ['**/*.ts'], rules: JSON.parse(${measured}) },`,
    '];',
    '',
  ].join('\n');
}

function relativeFile(root: string, file: string): string {
  return path.relative(root, path.resolve(root, file)).replaceAll(path.sep, '/');
}

function detailOf(...texts: readonly string[]): string {
  const said = texts.map((text) => text.trim().slice(0, TEXT_LIMIT)).filter((text) => text !== '');
  return said.length === 0 ? '' : `: ${said.join('\n')}`;
}

function fieldsOf(value: unknown): UnknownRecord {
  return isRecord(value) ? value : {};
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function oxlintFinding(diagnostic: unknown, root: string): SyncResult<Finding, RuleFindingsError> {
  const { filename, code, message } = fieldsOf(diagnostic);
  if (typeof filename !== 'string') return refused('oxlint gave a diagnostic with no file');
  const file = relativeFile(root, filename);
  if (typeof code !== 'string' || code === '') {
    return refused(`oxlint cannot parse ${file}${detailOf(textOf(message))}`);
  }
  return ok({ rule: code, file });
}

function oxlintFindings(answer: unknown, root: string): Findings {
  const fields = fieldsOf(answer);
  const diagnostics = fields['diagnostics'];
  const loaded = fields['number_of_rules'];
  if (!isArray(diagnostics) || typeof loaded !== 'number') {
    return refused('oxlint gave JSON with no diagnostics or no number_of_rules');
  }
  if (loaded === 0) return refused(NOT_LOADED);
  if (loaded !== 1) return refused(`oxlint ran ${String(loaded)} rules in place of one`);
  const findings: Finding[] = [];
  for (const diagnostic of diagnostics) {
    const finding = oxlintFinding(diagnostic, root);
    if (finding.kind !== 'ok') return finding;
    findings.push(finding.value);
  }
  return ok(findings);
}

function eslintFinding(message: unknown, file: string): Findings {
  if (!isRecord(message)) return refused(`eslint gave a message with no fields for ${file}`);
  const { fatal = false, ruleId, message: text } = message;
  if (typeof fatal !== 'boolean') {
    return refused(`eslint gave a fatal flag that is no boolean for ${file}`);
  }
  if (fatal) return refused(`eslint cannot parse ${file}${detailOf(textOf(text))}`);
  const rule = ruleId ?? undefined;
  if (rule === undefined) return ok([]);
  return typeof rule === 'string'
    ? ok([{ rule, file }])
    : refused(`eslint gave a rule id that is no text for ${file}`);
}

function eslintFileFindings(result: unknown, root: string): Findings {
  const { filePath, messages } = fieldsOf(result);
  if (typeof filePath !== 'string' || !isArray(messages)) {
    return refused('eslint gave a result with no file or no messages');
  }
  const file = relativeFile(root, filePath);
  const findings: Finding[] = [];
  for (const message of messages) {
    const found = eslintFinding(message, file);
    if (found.kind !== 'ok') return found;
    findings.push(...found.value);
  }
  return ok(findings);
}

function eslintFindings(answer: unknown, root: string): Findings {
  if (!isArray(answer)) return refused('eslint gave JSON that is no list of results');
  const findings: Finding[] = [];
  for (const result of answer) {
    const found = eslintFileFindings(result, root);
    if (found.kind !== 'ok') return found;
    for (const finding of found.value) findings.push(finding);
  }
  return ok(findings);
}

export function findingsOf(host: HostName, output: HostOutput, root: string): Findings {
  const { status, stdout, stderr } = output;
  if (status !== EXIT_CLEAN && status !== EXIT_WITH_FINDINGS) {
    return refused(`${host} ended with exit code ${String(status)}${detailOf(stderr)}`);
  }
  const parsed = parseJson(stdout);
  if (parsed.kind === 'defect') return parsed;
  if (parsed.kind === 'failure') {
    return refused(
      `${host} printed no JSON, with exit code ${String(status)}${detailOf(stderr, stdout)}`,
    );
  }
  return host === 'oxlint'
    ? oxlintFindings(parsed.value, root)
    : eslintFindings(parsed.value, root);
}
