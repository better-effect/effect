import { statesOf } from '@better-effect/zf-claims';
import type { Answer, AnswerLine, Flags } from '@better-effect/zf-model';

export function stagesSuffixOf(line: AnswerLine): string {
  return line.states === undefined ? '' : `  stages: ${line.states.join(', ')}`;
}

export function stageWarningsOf(
  answer: Answer,
  flags: Pick<Flags, 'states'>,
  noDecision: readonly string[],
): readonly string[] {
  return answer.lines
    .filter(
      (line) =>
        line.states !== undefined &&
        statesOf(line.model, noDecision, { line: line.states, run: flags.states }).length === 0,
    )
    .map(
      (line) =>
        `WARN ${line.harness} ${line.model}: its stages leave no stage to pick, so its ${String(line.workers)} slots pick nothing`,
    );
}
