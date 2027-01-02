import type { WorkOrder } from '@better-effect/zf-model';
import { howLinesOf } from './measure-kit.ts';

export const ATTRIBUTES_FILE = '.gitattributes';
const WORD_EDGE: Readonly<RegExp> = Object.freeze(/[\s`,]+/u);
const LINE_SUFFIX: Readonly<RegExp> = Object.freeze(/:\d+(?:-\d+)?$/u);

function headingNames(line: string): readonly string[] {
  return line
    .replaceAll(/\([^()]*\)/gu, ' ')
    .split(WORD_EDGE)
    .map((word) => word.replace(LINE_SUFFIX, ''));
}

export function plansAttributes(issueText: string): boolean {
  return howLinesOf(issueText).some(
    (line) => line.startsWith('### ') && headingNames(line).includes(ATTRIBUTES_FILE),
  );
}

export function plannedAttributesOf(planned: boolean): Pick<WorkOrder, 'attributesPlanned'> {
  return planned ? { attributesPlanned: true } : {};
}

const RULE = `The plan of this issue lists \`${ATTRIBUTES_FILE}\`, so the agent-director commits a change of that file at the root. Each line that the change adds or removes must be blank, a comment, or one pattern with only the attributes \`linguist-generated\`, \`generator\` and \`gate\`, each with a value. The director refuses any other attribute and a removal of the file.`;

export function attributesRulesOf(planned: boolean): readonly string[] {
  return planned ? [RULE] : [];
}
