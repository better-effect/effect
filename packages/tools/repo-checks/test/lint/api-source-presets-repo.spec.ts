import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import ts from 'typescript';
import { rowOf } from '../../../../lint/src/catalogue.ts';
import { configs } from '../../../../lint/src/presets.ts';
import { SCAN_ROOT, parsed } from '../support/source-scan.ts';

const API_SOURCE = parsed('docs/specs/api-sources/lint.d.ts');
const ALL_PRESET = /configs\.all\b|`all`/u;
const SPEC_FILE = 'docs/specs/api-spec-all.md';
const SPEC_ROW_START = '| `@better-effect/no-throw-in-op` |';

function interfaceNamed(name: string): ts.InterfaceDeclaration | undefined {
  return API_SOURCE.statements
    .filter(ts.isInterfaceDeclaration)
    .find((statement) => statement.name.text === name);
}

function memberNames(members: ts.NodeArray<ts.TypeElement>): readonly string[] {
  return members.flatMap(({ name }) =>
    name !== undefined && (ts.isIdentifier(name) || ts.isStringLiteral(name)) ? [name.text] : [],
  );
}

function listedPresets(): readonly string[] {
  const member = interfaceNamed('BetterEffectLintPlugin')
    ?.members.filter(ts.isPropertySignature)
    .find(({ name }) => ts.isIdentifier(name) && name.text === 'configs');
  const type = member?.type;
  return type !== undefined && ts.isTypeLiteralNode(type) ? memberNames(type.members) : [];
}

describe('api source of the lint plugin', () => {
  it('[LPK-01] the configs keys of BetterEffectLintPlugin are the keys of the shipped configs', () => {
    expect(listedPresets().toSorted()).toStrictEqual(Object.keys(configs).toSorted());
  });

  it('[LPK-02] no comment of RuleMeta names the all preset', () => {
    const text = interfaceNamed('RuleMeta')?.getFullText(API_SOURCE) ?? '';
    expect(text).toContain('fixMessage');
    expect(text).not.toMatch(ALL_PRESET);
  });

  it('[LPK-03] the spec row of no-throw-in-op names each report and each suggestion of the rule', () => {
    const messageIds = Object.keys(rowOf('no-throw-in-op')?.messages ?? {});
    expect(messageIds).toContain('panicInOp');
    const rows = readFileSync(path.join(SCAN_ROOT, SPEC_FILE), 'utf8')
      .split('\n')
      .filter((line) => line.startsWith(SPEC_ROW_START));
    expect(rows).toHaveLength(1);
    const missing = messageIds.filter((id) => rows[0]?.includes(`\`${id}\``) !== true);
    expect(missing).toStrictEqual([]);
  });
});
