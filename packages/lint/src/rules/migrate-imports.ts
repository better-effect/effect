import type { Context, ESTree, Fixer, Node, Reference, SourceCode } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, parentOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { collectEffectBindings, resolveEffectMember } from '../kit/effect-bindings.ts';
import type { EffectBinding } from '../kit/effect-bindings.ts';
import {
  fateOf,
  BARE_IMPORT_MODULES,
  GENERATED_NAMES,
  guideUrl,
  KNOWN_NAMES,
  lookup,
  MAPPING,
  RETIRED_NAMES,
} from '../mapping.ts';
import type { GeneratedName, GuideAnchor, KnownName } from '../mapping.ts';
import {
  generatedImportStyle,
  relativeModuleSpecifier,
  sourceRelativePath,
} from '../kit/generated.ts';
import { messagesOf } from '../catalogue.ts';

/** Order in which added import declarations are emitted. */
export const PACKAGE_ORDER: readonly string[] = [
  '@better-effect/core',
  '@better-effect/schedule',
  '@better-effect/cache',
  '@better-effect/wire',
  '@better-effect/test',
];

/** How added imports of better-effect names are spelled: one package per module, or the umbrella package's subpaths. */
export type ImportStyle = 'packages' | 'kit';

/** Style used when the rule gets no option. */
export const DEFAULT_IMPORT_STYLE: ImportStyle = 'packages';

const PACKAGE_PREFIX = '@better-effect/';
const KIT_SOURCE = '@better-effect/kit';

/** Import source of a package under a style: the package itself, or the umbrella package (subpath except for core). */
function sourceFor(pkg: string, style: ImportStyle): string {
  if (style === 'packages' || pkg === '@better-effect/core') {
    return style === 'packages' ? pkg : KIT_SOURCE;
  }
  return `${KIT_SOURCE}/${pkg.slice(PACKAGE_PREFIX.length)}`;
}

const GENERATED_BY_NAME: ReadonlyMap<string, GeneratedName> = new Map(
  GENERATED_NAMES.map((entry) => [entry.name, entry]),
);
const RETIRED: ReadonlySet<string> = new Set(RETIRED_NAMES);

const KNOWN_BY_NAME: ReadonlyMap<string, KnownName> = new Map(
  KNOWN_NAMES.map((entry) => [entry.name, entry]),
);
const MODULES_WITH_ENTRIES: ReadonlySet<string> = new Set(
  MAPPING.map((entry) => entry.module).filter((module) => !BARE_IMPORT_MODULES.has(module)),
);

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
  /** Package the names belong to, or the generated module specifier. */
  readonly pkg: string;
  readonly source: string;
  readonly generated: boolean;
  readonly kind: 'type' | 'value';
  readonly names: string[];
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

/** An unbound name that is also an effect module (`Clock`) and is the object of a member access is the module, not the type. */
function isNamespaceUse(identifier: NodeRecord, name: string): boolean {
  if (!MODULES_WITH_ENTRIES.has(name) || name in globalThis) return false;
  const parent = parentOf(identifier);
  return (
    parent !== undefined &&
    ((parent['type'] === 'MemberExpression' && parent['object'] === identifier) ||
      (parent['type'] === 'TSQualifiedName' && parent['left'] === identifier))
  );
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
      messageId: 'fallbackReExport',
    });
  }
}

function collectFindings(
  context: Context,
  programNode: Node,
  style: ImportStyle,
): readonly Finding[] {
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
          messageId: 'fallbackImportShape',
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
          messageId: 'fallbackModule',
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
    if (RETIRED.has(name)) {
      findings.push({
        node: asNode(identifier),
        position: rangeOf(identifier)[0],
        messageId: 'retiredName',
        data: { name },
      });
    } else if (
      (KNOWN_BY_NAME.has(name) || GENERATED_BY_NAME.has(name)) &&
      !isNamespaceUse(identifier, name)
    ) {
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
    if (entry !== undefined && entry.fix !== 'manual' && entry.rule !== 'migrate-imports') {
      continue;
    }
    const anchor: GuideAnchor = entry?.anchor ?? fateOf(use.module)?.anchor ?? 'not-yet-covered';
    findings.push({
      node: asNode(use.node),
      position: rangeOf(use.node)[0],
      messageId: 'fallbackMember',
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
    readonly source: string;
    readonly group: ImportGroup | NodeRecord;
  }> = [];
  const fromFile = sourceRelativePath(context.filename, context.cwd);
  const generatedStyle = generatedImportStyle(sourceCode);
  const addToGroup = (
    identifier: NodeRecord,
    name: string,
    pkg: string,
    source: string,
    generated: boolean,
    kind: 'type' | 'value',
  ): void => {
    const key = `${pkg}|${kind}`;
    let group = newGroups.get(key);
    if (group === undefined) {
      group = { pkg, source, generated, kind, names: [] };
      newGroups.set(key, group);
    }
    group.names.push(name);
    addFindings.push({ node: identifier, name, source, group });
  };
  for (const [name, identifier] of firstUse) {
    const known = KNOWN_BY_NAME.get(name);
    const generated = known === undefined ? GENERATED_BY_NAME.get(name) : undefined;
    if (generated !== undefined) {
      const specifier = relativeModuleSpecifier(fromFile, generated.module, generatedStyle);
      addToGroup(
        identifier,
        name,
        specifier,
        specifier,
        true,
        generated.typeOnly ? 'type' : 'value',
      );
      continue;
    }
    if (known === undefined) continue;
    const kind = known.typeOnly ? 'type' : 'value';
    const spellings = [known.from, sourceFor(known.from, 'kit')];
    const existing = declarations.find(
      (declaration) =>
        spellings.includes(stringValue(declaration['source'])) &&
        (declaration['importKind'] === 'type' ? 'type' : 'value') === kind &&
        specifiersOf(declaration).length > 0 &&
        specifiersOf(declaration).every((specifier) => specifier['type'] === 'ImportSpecifier'),
    );
    if (existing !== undefined) {
      const names = mergeGroups.get(existing) ?? [];
      names.push(name);
      mergeGroups.set(existing, names);
      addFindings.push({
        node: identifier,
        name,
        source: stringValue(existing['source']),
        group: existing,
      });
      continue;
    }
    addToGroup(identifier, name, known.from, sourceFor(known.from, style), false, kind);
  }

  // Edits.
  const blockLines: string[] = [];
  const groupsOf = (predicate: (group: ImportGroup) => boolean): void => {
    for (const kind of ['type', 'value'] as const) {
      for (const group of [...newGroups.values()].filter(
        (candidate) => candidate.kind === kind && predicate(candidate),
      )) {
        blockLines.push(groupText(group));
      }
    }
  };
  for (const pkg of PACKAGE_ORDER) groupsOf((group) => !group.generated && group.pkg === pkg);
  const generatedSources = [
    ...new Set([...newGroups.values()].filter((g) => g.generated).map((g) => g.source)),
  ].sort();
  for (const source of generatedSources)
    groupsOf((group) => group.generated && group.source === source);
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
  for (const { node, name, source, group } of addFindings) {
    const edit = 'names' in group ? placeEdit : mergeEdits.get(group);
    findings.push({
      node: asNode(node),
      position: rangeOf(node)[0],
      messageId: 'autoAddImport',
      data: { name, source },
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
    schema: [
      {
        type: 'object',
        properties: { importStyle: { enum: ['packages', 'kit'] } },
        additionalProperties: false,
      },
    ],
    docs: {
      description: 'Move effect imports to the better-effect packages.',
      url: guideUrl('imports'),
    },
    messages: messagesOf('migrate-imports'),
  },
  defaultOptions: [{ importStyle: DEFAULT_IMPORT_STYLE }],
  createOnce: (context) => {
    let style: ImportStyle = DEFAULT_IMPORT_STYLE;
    return {
      before(): void {
        const [options] = readOptions<readonly [{ readonly importStyle: ImportStyle }]>(context, [
          { importStyle: DEFAULT_IMPORT_STYLE },
        ]);
        style = options.importStyle;
      },
      'Program:exit'(program: Node): void {
        for (const finding of collectFindings(context, program, style)) {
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
    };
  },
});
