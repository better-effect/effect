import {
  generatedImportStyle,
  relativeModuleSpecifier,
  sourceRelativePath,
} from '../../kit/generated.ts';
import type { Context } from '@oxlint/plugins';
import type { NodeRecord } from '../../kit/ast.ts';
import {
  GENERATED_BY_NAME,
  ZOD_NAMESPACE,
  isZodNamespaceUse,
  knownFor,
  sourceFor,
  specifiersOf,
  stringValue,
} from './support.ts';
import type { ImportGroup, ImportStyle } from './support.ts';
import type { GeneratedName, KnownName } from '../../mapping.ts';

interface AddFinding {
  readonly node: NodeRecord;
  readonly name: string;
  readonly source: string;
  readonly group: ImportGroup | NodeRecord;
}

/** Names to add, grouped by package and kind, or merged into an existing declaration. */
export interface AdditionPlan {
  readonly newGroups: Map<string, ImportGroup>;
  readonly mergeGroups: Map<NodeRecord, string[]>;
  readonly addFindings: AddFinding[];
}

function addToGroup(
  plan: AdditionPlan,
  identifier: NodeRecord,
  name: string,
  target: Omit<ImportGroup, 'names'>,
): void {
  const key = `${target.pkg}|${target.kind}`;
  let group = plan.newGroups.get(key);
  if (group === undefined) {
    group = { ...target, names: [] };
    plan.newGroups.set(key, group);
  }
  group.names.push(name);
  plan.addFindings.push({ node: identifier, name, source: target.source, group });
}

function addGenerated(
  plan: AdditionPlan,
  identifier: NodeRecord,
  generated: GeneratedName,
  specifier: string,
): void {
  addToGroup(plan, identifier, generated.name, {
    pkg: specifier,
    source: specifier,
    generated: true,
    kind: generated.typeOnly ? 'type' : 'value',
  });
}

function isMergeTarget(
  declaration: NodeRecord,
  spellings: readonly string[],
  kind: 'type' | 'value',
): boolean {
  return (
    spellings.includes(stringValue(declaration['source'])) &&
    (declaration['importKind'] === 'type' ? 'type' : 'value') === kind &&
    specifiersOf(declaration).length > 0 &&
    specifiersOf(declaration).every((specifier) => specifier['type'] === 'ImportSpecifier')
  );
}

/** `run` for a name imported as itself, `run as runOp` for the alias a fixer wrote where the file declares `run`. */
function specifierText(known: KnownName, local: string): string {
  return local === known.name ? local : `${known.name} as ${local}`;
}

function addKnown(
  plan: AdditionPlan,
  declarations: readonly NodeRecord[],
  identifier: NodeRecord,
  known: KnownName,
  local: string,
  style: ImportStyle,
): void {
  const kind = known.typeOnly ? 'type' : 'value';
  const spellings = [known.from, sourceFor(known.from, 'kit')];
  const existing = declarations.find((declaration) => isMergeTarget(declaration, spellings, kind));
  if (existing === undefined) {
    addToGroup(plan, identifier, specifierText(known, local), {
      pkg: known.from,
      source: sourceFor(known.from, style),
      generated: false,
      kind,
    });
    return;
  }
  const names = plan.mergeGroups.get(existing) ?? [];
  names.push(specifierText(known, local));
  plan.mergeGroups.set(existing, names);
  plan.addFindings.push({
    node: identifier,
    name: specifierText(known, local),
    source: stringValue(existing['source']),
    group: existing,
  });
}

export function planAdditions(
  context: Context,
  declarations: readonly NodeRecord[],
  firstUse: ReadonlyMap<string, NodeRecord>,
  style: ImportStyle,
): AdditionPlan {
  const plan: AdditionPlan = { newGroups: new Map(), mergeGroups: new Map(), addFindings: [] };
  const fromFile = sourceRelativePath(context.filename, context.cwd);
  const generatedStyle = generatedImportStyle(context.sourceCode);
  for (const [name, identifier] of firstUse) {
    if (isZodNamespaceUse(identifier, name)) {
      addToGroup(plan, identifier, name, {
        pkg: ZOD_NAMESPACE.source,
        source: ZOD_NAMESPACE.source,
        generated: false,
        kind: 'value',
        namespace: ZOD_NAMESPACE.local,
      });
      continue;
    }
    const known = knownFor(name);
    if (known !== undefined) {
      addKnown(plan, declarations, identifier, known, name, style);
      continue;
    }
    const generated = GENERATED_BY_NAME.get(name);
    if (generated === undefined) continue;
    const specifier = relativeModuleSpecifier(fromFile, generated.module, generatedStyle);
    addGenerated(plan, identifier, generated, specifier);
  }
  return plan;
}
