import { describe, expect, it } from '@rstest/core';
import ts from 'typescript';
import { configs } from '../../../../lint/src/presets.ts';
import { parsed } from '../support/source-scan.ts';

const API_SOURCE = parsed('docs/specs/api-sources/lint.d.ts');
const ALL_PRESET = /configs\.all\b|`all`/u;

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
});
