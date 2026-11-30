import type { ESTree, Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, parentOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { resolveEffectMember } from '../kit/effect-bindings.ts';
import type { EffectBinding } from '../kit/effect-bindings.ts';
import { collectBindingsWithGlobals } from '../kit/global-bindings.ts';
import { getTypedServices } from '../kit/typed.ts';
import { guideUrl } from '../mapping.ts';
import { analyzeSite } from './migrate-gen/body.ts';
import type { Analysis, BodyEnv } from './migrate-gen/body.ts';
import { lookupSite } from './migrate-gen/site.ts';
import type { GenSite, SiteLookup } from './migrate-gen/site.ts';
import { opText } from './migrate-gen/spec.ts';
import type { ResolvedRef } from './migrate-gen/spec.ts';
import { printRef } from './migrate-gen/typed-inline.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

const TYPE_NAMES: Readonly<Record<string, string>> = {
  Effect: 'Op',
  Success: 'ValueOf',
  Error: 'ErrorOf',
  Services: 'Deps',
};

function paramsText(source: string, fn: NodeRecord): string {
  const params = fn['params'] as readonly NodeRecord[];
  const first = params[0];
  const last = params[params.length - 1];
  if (first === undefined || last === undefined) return '()';
  return `(${source.slice(rangeOf(first)[0], rangeOf(last)[1])})`;
}

function needsParens(call: NodeRecord): boolean {
  const parent = parentOf(call);
  if (parent === undefined) return false;
  return (
    (parent['type'] === 'MemberExpression' && parent['object'] === call) ||
    (parent['type'] === 'CallExpression' && parent['callee'] === call)
  );
}

/** Rewrites `Effect.gen` / `Effect.fn` generators into `op()(async (...) => ...)`. */
export const migrateGenRule: YagniRule = defineYagniRule({
  name: 'migrate-gen',
  meta: {
    type: 'problem',
    fixable: 'code',
    hasSuggestions: true,
    schema: [],
    docs: {
      description: 'Replace Effect generators and Effect types with op and Op.',
      url: guideUrl('generators'),
    },
    messages: {
      autoGen: 'Replace this Effect generator with `op()(async (...) => ...)`; see `#generators`.',
      autoEffectType:
        'Replace this Effect type with its better-effect counterpart; see `#generators`.',
      inlineSpec: 'Inline the resolved spec types instead of type queries.',
      pendingInner: 'Convert the inner generator first; see `#generators`.',
      manualGenShape: 'This generator shape has no automatic migration; see `#generators`.',
    },
  },
  defaultOptions: [],
  createOnce: (context) => {
    let bindings: Bindings = new Map();
    let lookups = new WeakMap<object, SiteLookup>();
    let analyses = new WeakMap<object, Analysis>();

    const lookup = (call: NodeRecord): SiteLookup => {
      const cached = lookups.get(call);
      if (cached !== undefined) return cached;
      const found = lookupSite(call, bindings);
      lookups.set(call, found);
      return found;
    };
    const env: BodyEnv = {
      get sourceCode() {
        return context.sourceCode;
      },
      get bindings() {
        return bindings;
      },
      lookup,
      analyze(call) {
        const cached = analyses.get(call);
        if (cached !== undefined) return cached;
        const found = lookup(call);
        const result: Analysis =
          found.kind === 'site' ? analyzeSite(found.site, env) : { kind: 'manual', nodes: [call] };
        analyses.set(call, result);
        return result;
      },
    };

    const reportSite = (node: Node, call: NodeRecord, site: GenSite): void => {
      const result = env.analyze(call);
      if (result.kind === 'manual') {
        for (const issue of result.nodes)
          context.report({ node: asNode(issue), messageId: 'manualGenShape' });
        return;
      }
      if (result.kind === 'pending') {
        context.report({ node, messageId: 'pendingInner' });
        return;
      }
      const source = context.sourceCode.text;
      const wrap = (text: string): string => {
        const full = site.kind === 'fn' ? `${paramsText(source, site.fn)} => ${text}` : text;
        return site.kind === 'fn' && needsParens(call) ? `(${full})` : full;
      };
      const [start, end] = rangeOf(call);
      const fixText = wrap(opText(result.state, result.body));
      const suggest: {
        messageId: string;
        fix: (fixer: Fixer) => ReturnType<Fixer['replaceTextRange']>;
      }[] = [];
      const typed = getTypedServices(context);
      if (typed !== undefined && result.state.refs.some((ref) => ref.operand !== undefined)) {
        const state = { complete: true };
        const resolve = (ref: Parameters<typeof printRef>[1]): ResolvedRef => {
          const printed = printRef(typed, ref);
          if (printed === undefined) {
            state.complete = false;
            return { error: undefined, deps: undefined };
          }
          return printed;
        };
        const inlineText = wrap(opText(result.state, result.body, resolve));
        if (state.complete && inlineText !== fixText) {
          suggest.push({
            messageId: 'inlineSpec',
            fix: (fixer: Fixer) => fixer.replaceTextRange([start, end], inlineText),
          });
        }
      }
      context.report({
        node,
        messageId: 'autoGen',
        fix: (fixer: Fixer) => fixer.replaceTextRange([start, end], fixText),
        ...(suggest.length > 0 ? { suggest } : {}),
      });
    };

    const checkCall = (node: Node): void => {
      const call = asRecord(node);
      const found = lookup(call);
      if (found.kind === 'none') return;
      if (found.kind === 'manual') {
        context.report({ node, messageId: 'manualGenShape' });
        return;
      }
      reportSite(node, call, found.site);
    };

    const checkType = (node: Node): void => {
      const record = asRecord(node);
      const parent = parentOf(record);
      if (
        parent === undefined ||
        parent['type'] !== 'TSTypeReference' ||
        parent['typeName'] !== record
      )
        return;
      const used = resolveEffectMember(node, bindings);
      if (used?.module !== 'Effect') return;
      const replacement = TYPE_NAMES[used.member];
      if (replacement === undefined) return;
      const [start, end] = rangeOf(record);
      context.report({
        node,
        messageId: 'autoEffectType',
        fix: (fixer: Fixer) => fixer.replaceTextRange([start, end], replacement),
      });
    };

    return {
      Program(program: Node): void {
        lookups = new WeakMap();
        analyses = new WeakMap();
        bindings = collectBindingsWithGlobals(
          context.sourceCode,
          program as unknown as ESTree.Program,
        );
      },
      CallExpression: checkCall,
      TSQualifiedName: checkType,
    };
  },
});
