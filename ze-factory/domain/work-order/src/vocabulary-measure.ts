import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { InputFile } from './inputs.ts';
import {
  MEASURE_BASE,
  notRunText,
  planHeadingsOf,
  reportText,
  UNPREPARED_WHY,
} from './measure-kit.ts';
import { ranIn, statusOf } from './measure-run.ts';
import { input } from './request-kinds.ts';
import type { ScratchContext } from './scratch-request.ts';

export const VOCABULARY_FILE = 'vocabulary.txt';
export const VOCABULARY_ARGS: readonly string[] = Object.freeze([
  'nx',
  'run',
  'tools:vocabulary',
  '--output-style=static',
]);
export const VOCABULARY_LINE = `NX_DAEMON=false pnpm ${VOCABULARY_ARGS.join(' ')}`;
export const VOCABULARY_DUTY =
  'These old names become errors when the plan touches the file. Plan the rename, or name the open issue that does it.';
const WHAT = `The old names that the vocabulary check finds in the files that the How section of the plan names, at \`${MEASURE_BASE}\`.`;
const FINDING: Readonly<RegExp> = Object.freeze(/^(?:warning: )?(\S+?):\d+: vocabulary /u);
const SUMMARY: Readonly<RegExp> = Object.freeze(/^vocabulary: \d+ /mu);

export interface VocabularyMeasure {
  readonly files: readonly InputFile[];
  readonly rows: readonly string[];
}

export function oldNamesIn(output: string, paths: readonly string[]): readonly string[] {
  return output.split(/\r?\n/u).filter((line) => {
    const file = FINDING.exec(line)?.[1];
    return file !== undefined && paths.includes(file);
  });
}

function measureOf(text: string, status: string): VocabularyMeasure {
  return {
    files: [input(VOCABULARY_FILE, WHAT, text)],
    rows: [`- \`inputs/${VOCABULARY_FILE}\`: ${status}`],
  };
}

function notRun(why: string): VocabularyMeasure {
  return measureOf(notRunText(VOCABULARY_LINE, why), `not run: ${why}`);
}

function foundText(found: readonly string[]): string {
  return found.length === 0 ? 'No file of the plan holds an old name.' : found.join('\n');
}

export function vocabularyMeasure(
  context: ScratchContext,
  place: { readonly cwd: string | undefined; readonly prepared: boolean },
  issueText: string,
): Op<VocabularyMeasure> {
  return op('measure-vocabulary')(async (ctx) => {
    if (context.planVocabulary !== true) return { files: [], rows: [] };
    const { cwd } = place;
    const paths = planHeadingsOf(issueText).map((heading) => heading.path);
    if (paths.length === 0) return notRun('the How section of the plan names no file');
    if (cwd === undefined || !place.prepared) return notRun(UNPREPARED_WHY);
    const ran = await ctx.use(ranIn(context, cwd, 'pnpm', VOCABULARY_ARGS));
    if (ran.kind === 'error') return notRun(ran.text);
    const all = `${ran.output.stdout}\n${ran.output.stderr}`;
    const found = oldNamesIn(all, paths);
    const isRead = found.length > 0 || SUMMARY.test(all);
    const report = reportText({
      line: VOCABULARY_LINE,
      cwd,
      code: ran.output.code,
      note: found.length === 0 ? undefined : VOCABULARY_DUTY,
      output: isRead
        ? foundText(found)
        : `The output has no summary line, so it tells nothing about old names:\n${all.trim()}`,
    });
    return measureOf(report, `${statusOf(ran)}, ${String(found.length)} old names`);
  });
}
