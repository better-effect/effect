import { settleSync } from '@better-effect/kernel';
import { isArray, isRecord, isString } from '@better-effect/kernel/guards';
import type { GeneratorConfig, GeneratorOutput } from '@better-effect/zf-model';

const KEY = 'generators';

function isPattern(value: unknown): value is string {
  if (!isString(value) || value === '') return false;
  return settleSync(() => new RegExp(value, 'u')).kind === 'ok';
}

function isInsidePath(value: unknown): value is string {
  return isString(value) && value !== '' && !value.startsWith('/');
}

function isOutput(value: unknown): value is GeneratorOutput {
  return isArray(value) ? value.length > 0 && value.every(isInsidePath) : isInsidePath(value);
}

function isCommand(value: unknown): value is readonly string[] {
  return isArray(value) && value.length > 0 && value.every(isString) && value[0] !== '';
}

function generatorOf(value: unknown): GeneratorConfig | undefined {
  if (!isRecord(value)) return undefined;
  const { when, repairs, writes, command } = value;
  if (repairs !== undefined && !isPattern(repairs)) return undefined;
  return isPattern(when) && isOutput(writes) && isCommand(command)
    ? { when, writes, command, ...(repairs === undefined ? {} : { repairs }) }
    : undefined;
}

export function generatorsIn(
  root: unknown,
  problems: string[],
): { readonly generators?: readonly GeneratorConfig[] } {
  if (!isRecord(root) || !Object.hasOwn(root, KEY)) return {};
  const list = root[KEY];
  if (!isArray(list)) {
    problems.push(KEY);
    return {};
  }
  const generators: GeneratorConfig[] = [];
  for (const [at, value] of list.entries()) {
    const generator = generatorOf(value);
    if (generator === undefined) problems.push(`${KEY}.${String(at)}`);
    else generators.push(generator);
  }
  return { generators };
}
