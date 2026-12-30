export interface ToolCommand {
  readonly script: string;
  readonly args: readonly string[];
}

const CHECK_MODE = '--check';
const WRITE_MODE = '--write';

export interface CommandPlaces {
  readonly targets: ReadonlyMap<string, readonly string[]>;
  readonly commands: readonly ToolCommand[];
  readonly scriptExists: (script: string) => boolean;
}

const CODE_SPAN = /`([^`]+)`/gu;
const NODE_COMMAND =
  /(?:^|\s)node (?:--conditions=\S+ )?((?:packages|tools|ze-factory)\/\S+\.ts)(.*)$/u;
const RUN_TARGET = /\bnx run ([\w-]+):([\w-]+)/u;
const RUN_MANY = /\bnx run-many -t ([\w,-]+) -p ([\w,-]+)/u;
const PLACEHOLDER_FOLDER = /<[^>]+>\//gu;
const NX_ARGUMENT = /^\{args\.[\w-]+\}$/u;

export function toolCommandOf(command: string): ToolCommand | undefined {
  const [, script, rest = ''] = NODE_COMMAND.exec(command.replaceAll(PLACEHOLDER_FOLDER, '')) ?? [];
  if (script === undefined) return undefined;
  const args = rest.split(' ').filter((word) => word !== '' && !NX_ARGUMENT.test(word));
  return { script, args };
}

function targetProblems(command: string, places: CommandPlaces): readonly string[] {
  const [, project, target] = RUN_TARGET.exec(command) ?? [];
  const [, many = '', projects = ''] = RUN_MANY.exec(command) ?? [];
  const single = project === undefined || target === undefined ? [] : [[project, target] as const];
  const pairs = projects
    .split(',')
    .filter((name) => name !== '')
    .flatMap((name) => many.split(',').map((entry) => [name, entry] as const));
  return [...single, ...pairs]
    .filter(([name, entry]) => places.targets.get(name)?.includes(entry) === false)
    .map(([name, entry]) => `the project ${name} has no target ${entry}`);
}

function neededArgs(args: readonly string[], given: readonly string[]): readonly string[] {
  const checks = given.includes(CHECK_MODE);
  return args.filter((arg) => !given.includes(arg) && !(checks && arg === WRITE_MODE));
}

function scriptProblems(command: string, places: CommandPlaces): readonly string[] {
  const found = toolCommandOf(command);
  if (found === undefined) return [];
  if (!places.scriptExists(found.script)) return [`the script ${found.script} does not exist`];
  const same = places.commands.filter(({ script }) => script === found.script);
  const lacking = same.map(({ args }) => neededArgs(args, found.args));
  const [least = []] = lacking.toSorted((left, right) => left.length - right.length);
  return least.length === 0
    ? []
    : [`the target of ${found.script} also passes: ${least.join(' ')}`];
}

export function commandProblems(
  file: string,
  text: string,
  places: CommandPlaces,
): readonly string[] {
  return text.split('\n').flatMap((line, index) =>
    Array.from(line.matchAll(CODE_SPAN), ([, span]) => span ?? '')
      .flatMap((span) => [...targetProblems(span, places), ...scriptProblems(span, places)])
      .map((problem) => `${file}:${String(index + 1)}: ${problem}`),
  );
}
