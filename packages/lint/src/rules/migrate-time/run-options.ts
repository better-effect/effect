import { identifierName, isRecord, nodesOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { Edit } from '../../kit/edits.ts';
import { argumentsOf, textOf } from './clock-context.ts';
import type { ClockContext } from './clock-context.ts';

interface RunOption {
  readonly key: string;
  readonly text: string;
}

function runOptionEntryEdit(
  context: ClockContext,
  options: NodeRecord,
  option: RunOption,
): Edit | undefined {
  if (options['type'] !== 'ObjectExpression') {
    return { range: rangeOf(options), text: `{ ...${textOf(context, options)}, ${option.text} }` };
  }
  const members = nodesOf(options['properties']);
  if (members.some((member) => identifierName(member['key']) === option.key)) return undefined;
  const last = members.at(-1);
  if (last === undefined) return { range: rangeOf(options), text: `{ ${option.text} }` };
  const end = rangeOf(last)[1];
  return { range: [end, end], text: `, ${option.text}` };
}

export function runOptionsEdit(
  context: ClockContext,
  run: NodeRecord,
  option: RunOption,
): readonly Edit[] | undefined {
  const args = argumentsOf(run);
  const program = args[0];
  const provide = isRecord(program) ? argumentsOf(program) : [];
  const programText = provide[0];
  if (program === undefined || programText === undefined) return undefined;
  const [programStart, programEnd] = rangeOf(program);
  const unwrapped = textOf(context, programText);
  const second = args[1];
  const third = args[2];
  if (second === undefined) {
    return [{ range: [programStart, programEnd], text: `${unwrapped}, {}, { ${option.text} }` }];
  }
  const head: Edit = { range: [programStart, programEnd], text: unwrapped };
  if (third === undefined) {
    const end = rangeOf(second)[1];
    return [head, { range: [end, end], text: `, { ${option.text} }` }];
  }
  const entry = runOptionEntryEdit(context, third, option);
  return entry === undefined ? undefined : [head, entry];
}
