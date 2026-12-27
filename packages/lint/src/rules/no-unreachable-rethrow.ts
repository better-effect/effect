import type { Context, Fix, Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import {
  importedNames,
  importedNamespaces,
  visibleBeCallee,
} from '../kit/better-effect-imports.ts';
import type { BeName } from '../kit/better-effect-imports.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { writesShadowedName } from '../kit/shadowed-names.ts';
import { getTypedServices } from '../kit/typed.ts';
import type { TypedServices } from '../kit/typed.ts';
import { guardedResultOf } from './no-unreachable-rethrow/guard.ts';
import {
  isAcceptedByCauseOf,
  kindsOf,
  resultMembersOf,
} from './no-unreachable-rethrow/result-kinds.ts';
import type { ResultKind } from './no-unreachable-rethrow/result-kinds.ts';
import { importOf, rewriteFixes } from './no-unreachable-rethrow/rewrite.ts';
import { messagesOf } from '../catalogue.ts';

const PACKAGES: readonly string[] = Object.freeze(['core', 'kernel']);

interface Finding {
  readonly result: NodeRecord;
  readonly kinds: string;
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
  const source = importOf(context, call['callee'])?.['source'];
  if (guarded === undefined || !isRecord(source)) return undefined;
  const { result, filter } = guarded;
  const type = services.checker.getTypeAtLocation(services.toTsNode(asNode(result)));
  const left = resultMembersOf(services.checker, type).filter(
    ({ kind }) => filter.literals.includes(kind) === filter.keeps,
  );
  const kinds = kindsOf(left);
  const isReported = losesCause(kinds) && isAcceptedByCauseOf(services, source, left);
  return isReported ? { result, kinds: kinds.join(', ') } : undefined;
}

function report(context: Context, node: Node, finding: Finding, fixes: readonly Fix[]): void {
  const result = context.sourceCode.getText(asNode(finding.result));
  const data = { kinds: finding.kinds, result };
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
          const { result } = finding;
          const options = services.program.getCompilerOptions();
          const rewrite = { context, services, options, names, call, result };
          report(context, node, finding, rewriteFixes(rewrite));
        },
      };
    },
  }),
);
