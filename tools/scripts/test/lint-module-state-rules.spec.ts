import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { unreachable } from '@better-effect/core';
import { beforeAll, describe, expect, it } from '@rstest/core';
import { runModuleStateReport } from '../module-state-report.ts';
import type { ModuleStateFinding } from '../module-state-report.ts';

const WORKSPACE = path.resolve(import.meta.dirname, '../../..');
const RULES_FOLDER = 'packages/lint/src/rules/';
const OPAQUE_VALUE = 'opaqueValue';
const REPORT_TIMEOUT_MS = 300_000;
const RULE_FACTORY_CALLS: readonly string[] = ['defineYagniRule('];

const findings: ModuleStateFinding[] = [];

function sourceLine(finding: ModuleStateFinding): string {
  const text = readFileSync(path.join(WORKSPACE, finding.file), 'utf8');
  return text.split('\n')[finding.line - 1] ?? '';
}

const isRuleObject = (finding: ModuleStateFinding): boolean =>
  finding.messageId === OPAQUE_VALUE &&
  RULE_FACTORY_CALLS.some((call) => sourceLine(finding).includes(call));

describe('the module state of the lint rules', () => {
  beforeAll(async () => {
    const report = await runModuleStateReport({ root: WORKSPACE });
    if (report.kind !== 'ok') unreachable('the module-state report failed');
    findings.push(
      ...report.value.findings.filter((finding) => finding.file.startsWith(RULES_FOLDER)),
    );
  }, REPORT_TIMEOUT_MS);

  it('[MR-01] every exported rule object of the rules folder is frozen', () => {
    const unfrozen = readdirSync(path.join(WORKSPACE, RULES_FOLDER))
      .filter((file) => file.endsWith('.ts'))
      .flatMap((file) =>
        readFileSync(path.join(WORKSPACE, RULES_FOLDER, file), 'utf8')
          .split('\n')
          .map((line, index) => ({ line, number: index + 1 }))
          .filter(({ line }) => /^export const \w+Rule: YagniRule = /.test(line))
          .filter(({ line }) => !line.includes('Object.freeze('))
          .map(({ line, number }) => `${file}:${String(number)} ${line.trim()}`),
      );
    expect(unfrozen).toEqual([]);
  });

  it('[MR-01] every finding below packages/lint/src/rules is a rule object made by defineYagniRule', () => {
    const others = findings.filter((finding) => !isRuleObject(finding));
    expect(
      others.map((finding) => `${finding.file}:${String(finding.line)} ${finding.messageId}`),
    ).toEqual([]);
  });

  it('[MR-01] no literal, regular expression or collection of the rules is left unfrozen', () => {
    const kinds = new Set(findings.map((finding) => finding.messageId));
    expect([...kinds].filter((kind) => kind !== OPAQUE_VALUE)).toEqual([]);
  });
});
