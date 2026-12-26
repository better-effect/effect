import type { Context, Fix, Node } from '@oxlint/plugins';
import { asNode, asRecord, identifierName, isRecord, nodesOf, span } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import {
  importedNames,
  importedNamespaces,
  visibleBeCallee,
} from '../kit/better-effect-imports.ts';
import type { BeName } from '../kit/better-effect-imports.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { emittedName } from '../kit/emitted-names.ts';
import { importDeclarations, importedLocalNames } from '../kit/imports.ts';
import { writesShadowedName } from '../kit/shadowed-names.ts';
import { getTypedServices } from '../kit/typed.ts';
import type { TypedServices } from '../kit/typed.ts';
import { guardedResultOf } from './no-unreachable-rethrow/guard.ts';
import type { KindFilter } from './no-unreachable-rethrow/guard.ts';
import { resultKindsOf } from './no-unreachable-rethrow/result-kinds.ts';
import type { ResultKind } from './no-unreachable-rethrow/result-kinds.ts';
import { messagesOf } from '../catalogue.ts';

const PACKAGES: readonly string[] = Object.freeze(['core', 'kernel']);

interface Finding {
  readonly result: string;
  readonly kinds: string;
}

function keptKinds(kinds: readonly ResultKind[], filter: KindFilter): readonly ResultKind[] {
  return kinds.filter((kind) => filter.literals.includes(kind) === filter.keeps);
}

function losesCause(kinds: readonly ResultKind[]): boolean {
  return !kinds.includes('ok') && (kinds.includes('defect') || kinds.includes('aborted'));
}

function findingOf(
  context: Context,
  services: TypedServices,
  call: NodeRecord,
): Finding | undefined {
  const guarded = guardedResultOf(context, call);
  if (guarded === undefined) return undefined;
  const result = asNode(guarded.result);
  const type = services.checker.getTypeAtLocation(services.toTsNode(result));
  const kinds = resultKindsOf(services.checker, type) ?? [];
  const left = keptKinds(kinds, guarded.filter);
  return losesCause(left)
    ? { result: context.sourceCode.getText(result), kinds: left.join(', ') }
    : undefined;
}

interface Written {
  readonly imported: string;
  readonly local: string;
  readonly missing: boolean;
}

function writtenName(
  context: Context,
  names: ReadonlyMap<string, BeName>,
  imported: string,
): Written {
  const found = [...names].find(([, bound]) => bound.name === imported);
  return found === undefined
    ? { imported, local: emittedName(context.sourceCode, imported), missing: true }
    : { imported, local: found[0], missing: false };
}

function specifierText({ imported, local }: Written): string {
  return imported === local ? imported : `${imported} as ${local}`;
}

function importFixes(
  context: Context,
  callee: string,
  written: readonly Written[],
): readonly Fix[] {
  const added = written.filter((name) => name.missing).map(specifierText);
  const declaration = importDeclarations(context.sourceCode.ast).find((statement) =>
    importedLocalNames(statement).includes(callee),
  );
  const last = nodesOf(declaration?.['specifiers']).at(-1);
  if (added.length === 0 || last === undefined) return [];
  const [, end] = span(last);
  return [{ range: [end, end], text: `, ${added.join(', ')}` }];
}

function namespaceFixes(call: NodeRecord, callee: NodeRecord, result: string): readonly Fix[] {
  const prefix = `${String(identifierName(callee['object']))}.`;
  return [{ range: span(call), text: `${prefix}panic(${prefix}causeOf(${result}))` }];
}

function suggestionFixes(
  context: Context,
  names: ReadonlyMap<string, BeName>,
  call: NodeRecord,
  result: string,
): readonly Fix[] {
  const callee = call['callee'];
  if (!isRecord(callee)) return [];
  if (callee['type'] === 'MemberExpression') return namespaceFixes(call, callee, result);
  const panic = writtenName(context, names, 'panic');
  const causeOf = writtenName(context, names, 'causeOf');
  const replacement = { range: span(call), text: `${panic.local}(${causeOf.local}(${result}))` };
  return [...importFixes(context, String(callee['name']), [panic, causeOf]), replacement];
}

function report(context: Context, node: Node, finding: Finding, fixes: readonly Fix[]): void {
  const data = { kinds: finding.kinds, result: finding.result };
  const suggestible = fixes.length > 0 && !writesShadowedName(context.sourceCode, fixes);
  context.report({
    node,
    messageId: 'unreachableRethrow',
    data,
    ...(suggestible
      ? { suggest: [{ messageId: 'panicWithCause', data, fix: () => [...fixes] }] }
      : {}),
  });
}

export const noUnreachableRethrowRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-unreachable-rethrow',
    meta: {
      type: 'problem',
      hasSuggestions: true,
      schema: [],
      docs: { description: 'Report unreachable used to rethrow a result that is not ok.' },
      messages: messagesOf('no-unreachable-rethrow'),
    },
    defaultOptions: [],
    createOnce: (context) => {
      let names: ReadonlyMap<string, BeName> = new Map();
      let namespaces: ReadonlyMap<string, string> = new Map();
      let services: TypedServices | undefined;

      return {
        Program(program: Node): void {
          names = importedNames(program, PACKAGES);
          namespaces = importedNamespaces(program, PACKAGES);
          services = getTypedServices(context);
        },
        CallExpression(node: Node): void {
          if (services === undefined) return;
          const call = asRecord(node);
          const callee = visibleBeCallee(context, call['callee'], names, namespaces);
          if (callee?.name !== 'unreachable') return;
          const finding = findingOf(context, services, call);
          if (finding === undefined) return;
          report(context, node, finding, suggestionFixes(context, names, call, finding.result));
        },
      };
    },
  }),
);
