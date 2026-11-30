import type { Node } from '@oxlint/plugins';
import { asNode, asRecord } from '../kit/ast.ts';
import { betterEffectNames, betterEffectNamespaces } from '../kit/be-imports.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { DEFAULT_EDGE_DIRS, isEdgeFile } from '../kit/edges.ts';
import { registryFor } from '../kit/program-registry.ts';
import { collectOccurrences, importSources } from './suggest-extract/collect.ts';

/** Number of copies from which a repeat is reported. */
export const DEFAULT_MIN_REPEATS = 3;

/** Base or directory names of the modules that hold extracted policies (DL-42). */
export const DEFAULT_POLICY_FILES: readonly string[] = ['policies'];

const REGISTRY_ID = 'suggest-extract';

/** Registry key: counts span every file one process lints. */
export const SUGGEST_EXTRACT_REGISTRY_KEY = '*';
const REGISTRY_KEY = SUGGEST_EXTRACT_REGISTRY_KEY;

/** Options of `suggest-extract`. */
export interface SuggestExtractOptions {
  /** Number of copies from which a repeat is reported. */
  readonly minRepeats: number;
  /** Base or directory names of exempt policy modules. */
  readonly policyFiles: readonly string[];
}

/** Default options. */
export const DEFAULT_SUGGEST_EXTRACT_OPTIONS: SuggestExtractOptions = {
  minRepeats: DEFAULT_MIN_REPEATS,
  policyFiles: DEFAULT_POLICY_FILES,
};

/** Reports a wrapper combination or a raw library call that repeats and should be extracted. */
export const suggestExtractRule: YagniRule = defineYagniRule({
  name: 'suggest-extract',
  meta: {
    type: 'suggestion',
    schema: [
      {
        type: 'object',
        properties: {
          minRepeats: { type: 'integer', minimum: 2 },
          policyFiles: { type: 'array', items: { type: 'string', minLength: 1 } },
        },
        additionalProperties: false,
      },
    ],
    docs: { description: 'Report a repeated wrapper combination or raw library call.' },
    messages: {
      repeatedPolicy:
        'The wrapper combination `{{combination}}` appears {{count}} times. Fix: move it into a named policy in `policies.ts` and use that policy.',
      repeatedRawCall:
        'The library call `{{callee}}` appears {{count}} times outside an airlock. Fix: create an airlock for the library in `airlocks/` and call that.',
    },
  },
  defaultOptions: [DEFAULT_SUGGEST_EXTRACT_OPTIONS],
  createOnce: (context) => {
    let options: SuggestExtractOptions = DEFAULT_SUGGEST_EXTRACT_OPTIONS;

    /** The file is a policy module: base name or a directory name equals an entry. */
    const isPolicyFile = (filename: string): boolean => {
      const segments = filename.replaceAll('\\', '/').split('/');
      const base = (segments.pop() ?? '').replace(/\.[^.]+$/, '');
      return [base, ...segments].some((segment) => options.policyFiles.includes(segment));
    };

    return {
      before(): void {
        [options] = readOptions<readonly [SuggestExtractOptions]>(context, [
          DEFAULT_SUGGEST_EXTRACT_OPTIONS,
        ]);
      },
      Program(program: Node): void {
        const file = context.filename;
        const registry = registryFor<string>(REGISTRY_ID);
        if (isPolicyFile(file)) {
          registry.replaceFile(REGISTRY_KEY, file, []);
          return;
        }
        const occurrences = collectOccurrences(
          asRecord(program),
          context.sourceCode.text,
          betterEffectNames(program),
          betterEffectNamespaces(program),
          importSources(program),
          !isEdgeFile(file, context.cwd, DEFAULT_EDGE_DIRS),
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
