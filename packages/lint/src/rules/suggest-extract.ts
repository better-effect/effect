import type { Node } from '@oxlint/plugins';
import { asNode, asRecord } from '../kit/ast.ts';
import { betterEffectNames, betterEffectNamespaces } from '../kit/better-effect-imports.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { DEFAULT_EDGE_DIRS, isEdgeFile } from '../kit/edges.ts';
import { isTestFile } from '../kit/test-file.ts';
import { createProgramRegistries } from '../kit/program-registries.ts';
import { programOf } from '../kit/program-of.ts';
import { importSources } from '../kit/imports.ts';
import { wrapperChain } from '../kit/wrappers.ts';
import { collectOccurrences } from './suggest-extract/collect.ts';
import { messagesOf } from '../catalogue.ts';

export const DEFAULT_MIN_REPEATS = 3;

export const DEFAULT_POLICY_FILES: readonly string[] = Object.freeze(['policies']);

export const DEFAULT_PURE_MEMBERS: readonly string[] = Object.freeze([
  'forEachChild',
  'getNameOfDeclaration',
  'getCombinedModifierFlags',
]);

const RULE_NAME = 'suggest-extract';

export const SUGGEST_EXTRACT_REGISTRY_KEY = '*';
const REGISTRY_KEY = SUGGEST_EXTRACT_REGISTRY_KEY;

export interface SuggestExtractOptions {
  readonly minRepeats: number;
  readonly policyFiles: readonly string[];
  readonly pureMembers: readonly string[];
}

export const DEFAULT_SUGGEST_EXTRACT_OPTIONS: SuggestExtractOptions = Object.freeze({
  minRepeats: DEFAULT_MIN_REPEATS,
  policyFiles: DEFAULT_POLICY_FILES,
  pureMembers: DEFAULT_PURE_MEMBERS,
});

export const createSuggestExtractRule = (): YagniRule =>
  defineYagniRule({
    name: RULE_NAME,
    meta: {
      type: 'suggestion',
      schema: [
        {
          type: 'object',
          properties: {
            minRepeats: { type: 'integer', minimum: 2 },
            policyFiles: { type: 'array', items: { type: 'string', minLength: 1 } },
            pureMembers: { type: 'array', items: { type: 'string', minLength: 1 } },
          },
          additionalProperties: false,
        },
      ],
      docs: { description: 'Report a repeated wrapper combination or raw library call.' },
      messages: messagesOf(RULE_NAME),
    },
    defaultOptions: [DEFAULT_SUGGEST_EXTRACT_OPTIONS],
    createOnce: (context) => {
      const registries = createProgramRegistries<string>();
      let registry = registries.forProgram(undefined);
      let options: SuggestExtractOptions = DEFAULT_SUGGEST_EXTRACT_OPTIONS;
      const isPolicyFile = (filename: string): boolean => {
        const segments = filename.replaceAll('\\', '/').split('/');
        const base = (segments.pop() ?? '').replace(/\.[^.]+$/, '');
        return [base, ...segments].some((segment) => options.policyFiles.includes(segment));
      };

      return {
        before(): void {
          registry = registries.forProgram(programOf(context));
          [options] = readOptions<readonly [SuggestExtractOptions]>(context, [
            DEFAULT_SUGGEST_EXTRACT_OPTIONS,
          ]);
        },
        Program(program: Node): void {
          const file = context.filename;
          if (isPolicyFile(file)) {
            registry.replaceFile(REGISTRY_KEY, file, []);
            return;
          }
          const names = betterEffectNames(program);
          const namespaces = betterEffectNamespaces(program);
          const occurrences = collectOccurrences(
            asRecord(program),
            context.sourceCode.text,
            (call) => wrapperChain(call, names, namespaces, context),
            importSources(program),
            {
              judged: !isEdgeFile(file, context.cwd, DEFAULT_EDGE_DIRS),
              testFile: isTestFile(file),
              pureMembers: options.pureMembers,
            },
          );
          const counts = new Map<string, number>();
          for (const entry of registry.others(REGISTRY_KEY, file)) {
            counts.set(entry.value, (counts.get(entry.value) ?? 0) + 1);
          }
          for (const occurrence of occurrences) {
            const key = `${occurrence.kind}:${occurrence.text}`;
            const count = (counts.get(key) ?? 0) + 1;
            counts.set(key, count);
            if (count < options.minRepeats) continue;
            context.report(
              occurrence.kind === 'policy'
                ? {
                    node: asNode(occurrence.node),
                    messageId: 'repeatedPolicy',
                    data: { combination: occurrence.text, count },
                  }
                : {
                    node: asNode(occurrence.node),
                    messageId: 'repeatedRawCall',
                    data: { callee: occurrence.text, count },
                  },
            );
          }
          registry.replaceFile(
            REGISTRY_KEY,
            file,
            occurrences.map((occurrence) => `${occurrence.kind}:${occurrence.text}`),
          );
        },
      };
    },
  });

export const suggestExtractRule: YagniRule = Object.freeze(createSuggestExtractRule());
