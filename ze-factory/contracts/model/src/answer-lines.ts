import { WORK_STATE_NAMES } from './constants.ts';
import type { Answer, AnswerLine } from './model.ts';

function sortedStates(line: AnswerLine): string {
  return (line.states ?? []).toSorted().join(',');
}

export function lineKeyOf(line: AnswerLine): string {
  return `${line.harness} ${line.model} ${sortedStates(line)}`;
}

function labelOf(line: AnswerLine, at: number): string {
  return `line ${String(at + 1)} (${line.harness} ${line.model})`;
}

function statesProblemOf(line: AnswerLine, at: number): string | undefined {
  const { states } = line;
  if (states === undefined) return undefined;
  const label = labelOf(line, at);
  if (states.length === 0) return `${label}: states is empty; name at least one stage or drop it`;
  const unknown = states.find((name) => !WORK_STATE_NAMES.some((known) => known === name));
  if (unknown !== undefined) {
    return `${label}: states names ${unknown}, which is not a stage; use ${WORK_STATE_NAMES.join(', ')}`;
  }
  const twice = states.find((name, index) => states.indexOf(name) !== index);
  return twice === undefined ? undefined : `${label}: states names ${twice} twice`;
}

export function answerStatesProblem(answer: Answer): string | undefined {
  return answer.lines
    .map((line, at) => statesProblemOf(line, at))
    .find((problem) => problem !== undefined);
}
