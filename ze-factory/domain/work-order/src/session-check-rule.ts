import { CHANGED_LINT_CHECK, SESSION_CHECKS_MAX, sessionCheckFiles } from '@better-effect/zf-model';
import type { Command } from '@better-effect/zf-model';
import type { MadeTree } from './tree-facts.ts';

const PLAIN_WORD: Readonly<RegExp> = Object.freeze(/^[\w@./+=-]+$/u);

function commandText(command: Command, mainClone: string): string {
  const words = command.map((word) => word.replaceAll('{mainClone}', mainClone));
  return words.length > 0 && words.every((word) => PLAIN_WORD.test(word))
    ? ` With a shell tool you may start this one command in place of that: \`${words.join(' ')} typecheck <project>\` (or \`lint <project>\`, or \`${CHANGED_LINT_CHECK}\`), from the run folder. It writes the request, waits and prints the answer.`
    : '';
}

export const SESSION_CHECK_START = 'The session check is the one exception';

export function sessionCheckRuleOf(command: Command, mainClone: string): string {
  const first = sessionCheckFiles(1);
  return `${SESSION_CHECK_START} to the rules that say to run no command: you ask, and the director runs it on your worktree as it is, with no commit. It runs the typecheck of a project, the lint of a project or the ${CHANGED_LINT_CHECK} check. Ask after your edits and before you send \`change\`: write \`${first.request}\` into the run folder with \`{"target":"typecheck","project":"kernel"}\` or \`{"target":"lint","project":"kernel"}\` or \`{"target":"${CHANGED_LINT_CHECK}"}\`. The answer is \`${first.result}\` with a verdict and the path of the log. When the file is not there yet, go on with other work and read it later, at most 5 times.${commandText(command, mainClone)} Use the next number for the next check, up to ${String(SESSION_CHECKS_MAX)} in one run. The check takes no other word and repairs nothing: repair each finding with your file tools. With the verdict \`busy\`, \`time-limit\` or \`not-run\`, or with no answer, go on: the gates check it. A pass is no proof: the director runs the gates after your result. Tests and builds stay requests in the result file.`;
}

export function sessionCheckRuleFor(
  context: { readonly sessionCheckCommand?: Command; readonly mainClone: string },
  tree: MadeTree | undefined,
): string | undefined {
  return context.sessionCheckCommand === undefined || tree?.record.scratch === true
    ? undefined
    : sessionCheckRuleOf(context.sessionCheckCommand, context.mainClone);
}
