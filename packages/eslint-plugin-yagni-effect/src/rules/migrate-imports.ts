import type { Context, ESTree, Fixer, Node, Reference, SourceCode } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, parentOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { collectEffectBindings, resolveEffectMember } from '../kit/effect-bindings.ts';
import type { EffectBinding } from '../kit/effect-bindings.ts';
import { fateOf, guideUrl, KNOWN_NAMES, lookup, MAPPING } from '../mapping.ts';
import type { GuideAnchor, KnownName } from '../mapping.ts';

/** Order in which added import declarations are emitted. */
export const PACKAGE_ORDER: readonly string[] = [
  '@better-effect/core',
  '@better-effect/schedule',
  '@better-effect/cache',
  '@better-effect/wire',
  '@better-effect/test',
];

const KNOWN_BY_NAME: ReadonlyMap<string, KnownName> = new Map(
  KNOWN_NAMES.map((entry) => [entry.name, entry]),
);
const MODULES_WITH_ENTRIES: ReadonlySet<string> = new Set(MAPPING.map((entry) => entry.module));

type DeclaredNode = Parameters<SourceCode['getDeclaredVariables']>[0];

/** A text replacement; fixes of one pass must not overlap. */
interface Edit {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

interface Finding {
  readonly node: Node;
  readonly position: number;
  readonly messageId: string;
  readonly data?: Record<string, string>;
  readonly edit?: Edit;
}

interface ImportGroup {
  readonly source: string;
  readonly kind: 'type' | 'value';
  readonly names: string[];
}

function rangeOf(node: NodeRecord): readonly [number, number] {
  const range = node['range'];
  if (Array.isArray(range) && typeof range[0] === 'number' && typeof range[1] === 'number') {
    return [range[0], range[1]];
  }
  return [Number(node['start']), Number(node['end'])];
}

function stringValue(node: unknown): string {
  return isRecord(node) && typeof node['value'] === 'string' ? node['value'] : '';
}

function isEffectSource(source: string): boolean {
  return source === 'effect' || source.startsWith('effect/');
}

function specifiersOf(declaration: NodeRecord): readonly NodeRecord[] {
  return Array.isArray(declaration['specifiers'])
    ? (declaration['specifiers'] as readonly NodeRecord[])
    : [];
}

function importedName(specifier: NodeRecord): string {
  const imported = specifier['imported'];
  if (isRecord(imported)) {
    if (typeof imported['name'] === 'string') return imported['name'];
    if (typeof imported['value'] === 'string') return imported['value'];
  }
  const local = specifier['local'];
  return isRecord(local) && typeof local['name'] === 'string' ? local['name'] : '';
}

function lineEnding(text: string): string {
  return text.includes('\r\n') ? '\r\n' : '\n';
}

/** Start of the removal range: the declaration plus its trailing line break. */
function withLineBreak(text: string, end: number): number {
  if (text.startsWith('\r\n', end)) return end + 2;
  return text.startsWith('\n', end) ? end + 1 : end;
}

/** Insert position for a file without imports: before the first statement and its attached comments, after a shebang. */
function firstInsertPosition(text: string, firstStatementStart: number): number {
  let position = text.lastIndexOf('\n', firstStatementStart - 1) + 1;
  if (position < firstStatementStart && text.slice(position, firstStatementStart).trim() !== '') {
    position = firstStatementStart;
  }
  while (position > 0) {
    const previousStart = text.lastIndexOf('\n', position - 2) + 1;
    const line = text.slice(previousStart, position).trim();
    const isComment =
      line.startsWith('//') || line.startsWith('/*') || line.startsWith('*') || line.endsWith('*/');
    if (!isComment) break;
    position = previousStart;
  }
  return position;
}

function groupText(group: ImportGroup): string {
  const names = [...group.names].sort();
  const keyword = group.kind === 'type' ? 'import type' : 'import';
  return `${keyword} { ${names.join(', ')} } from '${group.source}';`;
}

/** Resolves the `<module>.<member>` use that starts at `identifier`, climbing over member accesses. */
function useAt(
  identifier: NodeRecord,
  bindings: ReadonlyMap<string, EffectBinding>,
): { readonly node: NodeRecord; readonly module: string; readonly member: string } | undefined {
  let current: NodeRecord = identifier;
  for (;;) {
    const resolved = resolveEffectMember(asNode(current), bindings);
    if (resolved !== undefined && resolved.module !== '*') return { node: current, ...resolved };
    const parent = parentOf(current);
    if (
      parent === undefined ||
      !(
        (parent['type'] === 'MemberExpression' && parent['object'] === current) ||
        (parent['type'] === 'TSQualifiedName' && parent['left'] === current)
      )
    ) {
      return undefined;
    }
    current = parent;
  }
}

function moduleFate(module: string): string {
  const fate = fateOf(module);
  return fate === undefined ? 'unmapped' : `${fate.disposition}: ${fate.target}`;
}

function reexportFindings(program: NodeRecord, into: Finding[]): void {
  for (const statement of program['body'] as readonly NodeRecord[]) {
    if (
      statement['type'] !== 'ExportNamedDeclaration' &&
      statement['type'] !== 'ExportAllDeclaration'
    ) {
      continue;
    }
    if (!isEffectSource(stringValue(statement['source']))) continue;
    into.push({
      node: asNode(statement),
      position: rangeOf(statement)[0],
      messageId: 'manualReExport',
    });
  }
}

function collectFindings(context: Context, programNode: Node): readonly Finding[] {
  const sourceCode: SourceCode = context.sourceCode;
  const text = sourceCode.text;
  const program = asRecord(programNode);
  const body = program['body'] as readonly NodeRecord[];
  const findings: Finding[] = [];
  const bindings = new Map(collectEffectBindings(programNode as unknown as ESTree.Program));
  const eol = lineEnding(text);

  // Effect declarations: dead / live / manual specifiers.
  interface Dead {
    readonly declaration: NodeRecord;
    readonly specifiers: readonly NodeRecord[];
    readonly dead: readonly NodeRecord[];
    readonly full: boolean;
  }
  const deadDeclarations: Dead[] = [];
  const referenceIds: Array<{ readonly identifier: NodeRecord }> = [];
  for (const statement of body) {
    if (statement['type'] !== 'ImportDeclaration') continue;
    const source = stringValue(statement['source']);
    if (!isEffectSource(source)) continue;
    const specifiers = specifiersOf(statement);
    const dead: NodeRecord[] = [];
    for (const specifier of specifiers) {
      if (specifier['type'] === 'ImportDefaultSpecifier') {
        findings.push({
          node: asNode(specifier),
          position: rangeOf(specifier)[0],
          messageId: 'manualImportShape',
        });
        continue;
      }
      if (
        specifier['type'] === 'ImportSpecifier' &&
        source === 'effect' &&
        !MODULES_WITH_ENTRIES.has(importedName(specifier))
      ) {
        findings.push({
          node: asNode(specifier),
          position: rangeOf(specifier)[0],
          messageId: 'manualModule',
          data: {
            module: importedName(specifier),
            fate: moduleFate(importedName(specifier)),
          },
        });
        continue;
      }
      const references = sourceCode
        .getDeclaredVariables(specifier as unknown as DeclaredNode)
        .flatMap((variable) => variable.references);
      if (references.length === 0) dead.push(specifier);
      for (const reference of references) {
        referenceIds.push({ identifier: reference.identifier as unknown as NodeRecord });
      }
    }
    if (dead.length > 0) {
      deadDeclarations.push({
        declaration: statement,
        specifiers,
        dead,
        full: dead.length === specifiers.length,
      });
    }
  }

  // Unresolved identifiers: names to import, and unbound effect modules used as namespaces.
  const through: readonly Reference[] = sourceCode.scopeManager.globalScope?.through ?? [];
  const firstUse = new Map<string, NodeRecord>();
  for (const reference of through) {
    const identifier = reference.identifier as unknown as NodeRecord;
    const name = String(identifier['name']);
    if (KNOWN_BY_NAME.has(name)) {
      const known = firstUse.get(name);
      if (known === undefined || rangeOf(identifier)[0] < rangeOf(known)[0]) {
        firstUse.set(name, identifier);
      }
    } else if (MODULES_WITH_ENTRIES.has(name) && !(name in globalThis) && !bindings.has(name)) {
      bindings.set(name, { local: name, module: name, source: 'effect', shape: 'named' });
      referenceIds.push({ identifier });
    } else if (bindings.has(name)) {
      referenceIds.push({ identifier });
    }
  }

  // Manual members.
  for (const { identifier } of referenceIds) {
    const use = useAt(identifier, bindings);
    if (use === undefined) continue;
    const entry = lookup(use.module, use.member);
    if (entry !== undefined && entry.fix !== 'manual' && entry.rule !== 'migrate-imports') continue;
    const anchor: GuideAnchor = entry?.anchor ?? fateOf(use.module)?.anchor ?? 'not-yet-covered';
    findings.push({
      node: asNode(use.node),
      position: rangeOf(use.node)[0],
      messageId: 'manualMember',
      data: { api: `${use.module}.${use.member}`, anchor },
    });
  }

  reexportFindings(program, findings);

  // Names to add, grouped by package and kind.
  const declarations = body.filter((statement) => statement['type'] === 'ImportDeclaration');
  const newGroups = new Map<string, ImportGroup>();
  const mergeGroups = new Map<NodeRecord, string[]>();
  const addFindings: Array<{
    readonly node: NodeRecord;
    readonly name: string;
    readonly group: ImportGroup | NodeRecord;
  }> = [];
  for (const [name, identifier] of firstUse) {
    const known = KNOWN_BY_NAME.get(name);
    if (known === undefined) continue;
    const kind = known.typeOnly ? 'type' : 'value';
    const existing = declarations.find(
      (declaration) =>
        stringValue(declaration['source']) === known.from &&
        (declaration['importKind'] === 'type' ? 'type' : 'value') === kind &&
        specifiersOf(declaration).length > 0 &&
        specifiersOf(declaration).every((specifier) => specifier['type'] === 'ImportSpecifier'),
    );
    if (existing !== undefined) {
      const names = mergeGroups.get(existing) ?? [];
      names.push(name);
      mergeGroups.set(existing, names);
      addFindings.push({ node: identifier, name, group: existing });
      continue;
    }
    const key = `${known.from}|${kind}`;
    let group = newGroups.get(key);
    if (group === undefined) {
      group = { source: known.from, kind, names: [] };
      newGroups.set(key, group);
    }
    group.names.push(name);
    addFindings.push({ node: identifier, name, group });
  }

  // Edits.
  const blockLines: string[] = [];
  for (const source of PACKAGE_ORDER) {
    for (const kind of ['type', 'value'] as const) {
      const group = newGroups.get(`${source}|${kind}`);
      if (group !== undefined) blockLines.push(groupText(group));
    }
  }
  const block = blockLines.join(eol);
  const placed =
    block === '' ? undefined : deadDeclarations.find((entry) => entry.full)?.declaration;
  let placeEdit: Edit | undefined;
  if (block !== '') {
    if (placed !== undefined) {
      const [start, end] = rangeOf(placed);
      placeEdit = { start, end, text: block };
    } else if (declarations.length > 0) {
      const last = declarations[declarations.length - 1];
      const end = last === undefined ? 0 : rangeOf(last)[1];
      placeEdit = { start: end, end, text: `${eol}${block}` };
    } else {
      const first = body[0];
      const position = first === undefined ? 0 : firstInsertPosition(text, rangeOf(first)[0]);
      placeEdit = { start: position, end: position, text: `${block}${eol}` };
    }
  }
  const mergeEdits = new Map<NodeRecord, Edit>();
  for (const [declaration, names] of mergeGroups) {
    const specifiers = specifiersOf(declaration);
    const first = specifiers[0];
    const last = specifiers[specifiers.length - 1];
    if (first === undefined || last === undefined) continue;
    const texts = [
      ...specifiers.map((specifier) => sourceCode.getText(asNode(specifier))),
      ...names,
    ];
    mergeEdits.set(declaration, {
      start: rangeOf(first)[0],
      end: rangeOf(last)[1],
      text: texts.sort().join(', '),
    });
  }
  const declarationEdits = new Map<NodeRecord, Edit>();
  for (const entry of deadDeclarations) {
    const [start, end] = rangeOf(entry.declaration);
    if (entry.full) {
      declarationEdits.set(
        entry.declaration,
        entry.declaration === placed && placeEdit !== undefined
          ? placeEdit
          : { start, end: withLineBreak(text, end), text: '' },
      );
      continue;
    }
    const live = entry.specifiers.filter((specifier) => !entry.dead.includes(specifier));
    const first = entry.specifiers[0];
    const last = entry.specifiers[entry.specifiers.length - 1];
    if (first === undefined || last === undefined) continue;
    declarationEdits.set(entry.declaration, {
      start: rangeOf(first)[0],
      end: rangeOf(last)[1],
      text: live.map((specifier) => sourceCode.getText(asNode(specifier))).join(', '),
    });
  }

  for (const entry of deadDeclarations) {
    const edit = declarationEdits.get(entry.declaration);
    for (const specifier of entry.dead) {
      const local = asRecord(specifier['local'] as Node);
      findings.push({
        node: asNode(specifier),
        position: rangeOf(specifier)[0],
        messageId: 'autoRemoveSpecifier',
        data: { name: String(local['name']) },
        ...(edit === undefined ? {} : { edit }),
      });
    }
  }
  for (const { node, name, group } of addFindings) {
    const known = KNOWN_BY_NAME.get(name);
    const edit = 'names' in group ? placeEdit : mergeEdits.get(group);
    findings.push({
      node: asNode(node),
      position: rangeOf(node)[0],
      messageId: 'autoAddImport',
      data: { name, source: known?.from ?? '' },
      ...(edit === undefined ? {} : { edit }),
    });
  }
  return findings.sort((a, b) => a.position - b.position);
}

/** Owner of import declarations: adds imports for introduced better-effect names, drops dead effect specifiers, reports the rest. */
export const migrateImportsRule: YagniRule = defineYagniRule({
  name: 'migrate-imports',
  meta: {
    type: 'problem',
    fixable: 'code',
    schema: [],
    docs: {
      description: 'Move effect imports to the better-effect packages.',
      url: guideUrl('imports'),
    },
    messages: {
      autoAddImport: 'Import `{{name}}` from `{{source}}`.',
      autoRemoveSpecifier: 'The effect import `{{name}}` has no references left.',
      manualMember: '`{{api}}` has no automatic migration; see the guide section `#{{anchor}}`.',
      manualModule:
        'The effect module `{{module}}` has no automatic path ({{fate}}); see `#not-yet-covered`.',
      manualImportShape:
        'A default import of effect cannot be migrated automatically; see `#imports`.',
      manualReExport: 'A re-export from effect cannot be migrated automatically; see `#imports`.',
    },
  },
  defaultOptions: [],
  createOnce: (context) => ({
    'Program:exit'(program: Node): void {
      for (const finding of collectFindings(context, program)) {
        const edit = finding.edit;
        context.report({
          node: finding.node,
          messageId: finding.messageId,
          ...(finding.data === undefined ? {} : { data: finding.data }),
          ...(edit === undefined
            ? {}
            : {
                fix: (fixer: Fixer) => fixer.replaceTextRange([edit.start, edit.end], edit.text),
              }),
        });
      }
    },
  }),
});
