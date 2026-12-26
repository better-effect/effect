import path from 'node:path';
import { mapError } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { CheckFailed } from '@better-effect/zf-model';
import { limitsOf } from './limits.ts';
import { markerTextsOf } from './markers.ts';
import type { DirectorConfig, Knowledge, TransitionRow } from '@better-effect/zf-model';
import type { DirectorFiles } from '@better-effect/zf-ports';
import { parseTransitions } from './transition-docs.ts';

export const KNOWLEDGE_CHECK = 'knowledge';
export const KNOWLEDGE_FIX = 'git fetch origin and stand on the base ref';

export interface TransitionsRead {
  readonly rows: readonly TransitionRow[];
  readonly problems: readonly string[];
}

export type KnowledgeFiles = Pick<DirectorFiles, 'readText'>;

export interface KnowledgeInput {
  readonly files: KnowledgeFiles;
  readonly mainClone: string;
  readonly config: DirectorConfig;
  readonly parse: (
    input: readonly { readonly file: string; readonly text: string }[],
  ) => TransitionsRead;
}

function failure(message: string): CheckFailed {
  return new CheckFailed({ message, check: KNOWLEDGE_CHECK, fix: KNOWLEDGE_FIX });
}

function textOf(files: KnowledgeFiles, mainClone: string, file: string): Op<string, CheckFailed> {
  const full = path.join(mainClone, file);
  const read = mapError(files.readText(full), (error) =>
    failure(`${file} cannot be read: ${error.message}`),
  );
  return op<{ errors: CheckFailed }>('knowledge-text')(async (ctx) => {
    const text = await ctx.use(read);
    return text ?? ctx.fail(failure(`${file} is missing in ${mainClone}`));
  });
}

export function knowledgeOf(input: KnowledgeInput): Op<Knowledge, CheckFailed> {
  const { files, mainClone, config, parse } = input;
  return op<{ errors: CheckFailed }>('knowledge-of')(async (ctx) => {
    const limitsText = await ctx.use(textOf(files, mainClone, config.limitsFile));
    const markersText = await ctx.use(textOf(files, mainClone, config.markersFile));
    const documents: { file: string; text: string }[] = [];
    for (const file of config.transitionFiles) {
      documents.push({ file, text: await ctx.use(textOf(files, mainClone, file)) });
    }
    const read = parse(documents);
    if (read.problems.length > 0) {
      return ctx.fail(failure(`the transition tables have problems: ${read.problems.join('; ')}`));
    }
    const { limits, missing } = limitsOf(limitsText);
    return {
      limits,
      missing,
      limitsText,
      transitions: read.rows,
      markerTexts: markerTextsOf(markersText),
    };
  });
}

export function knowledgeOfPlan(
  files: KnowledgeFiles,
  plan: { readonly mainClone: string; readonly config: DirectorConfig },
): Op<Knowledge, CheckFailed> {
  return knowledgeOf({
    files,
    mainClone: plan.mainClone,
    config: plan.config,
    parse: parseTransitions,
  });
}
