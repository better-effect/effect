import { GATE_REMOTE_UNREACHABLE, isGateFaultCause } from './director-fault.ts';

export const INFRA_PREFIX = 'infra-fault: ';

const WHY_LIMIT = 300;
const LASTING: Readonly<RegExp> = Object.freeze(
  /no space left on device|\bENOSPC\b|disk quota exceeded|\bEDQUOT\b/iu,
);
const PASSING: Readonly<RegExp> = Object.freeze(
  /\b(?:git|lsof|ps): no end after \d+ ms|unable to create '[^']*\.lock'|another git process seems to be running|cannot lock ref|resource temporarily unavailable|too many open files|cannot allocate memory|cannot fork\b|\b(?:EAGAIN|EMFILE|ENFILE|ENOMEM)\b|could not resolve host|returned error: 5\d\d|http 5\d\d/iu,
);
const LOCKED: Readonly<RegExp> = Object.freeze(
  /unable to create '[^']*\.lock'|another git process seems to be running/iu,
);
const REQUEST_LIMIT: Readonly<RegExp> = Object.freeze(/\bhttp (?:403|429)\b|rate limit/iu);

export function isLimitCause(cause: string | undefined): boolean {
  return cause !== undefined && isGateFaultCause(cause) && REQUEST_LIMIT.test(cause);
}

export function isHostFault(text: string): boolean {
  return PASSING.test(text) && !LASTING.test(text);
}

export function isLockFault(text: string): boolean {
  return LOCKED.test(text) && !LASTING.test(text);
}

export function hostFaultText(text: string): string {
  return text
    .replaceAll(/ (?:-c [\w.]+=\S*|--no-replace-objects|--(?:git-dir|work-tree)=\S+)/gu, '')
    .slice(0, WHY_LIMIT);
}

export function isInfraCause(cause: string | undefined): boolean {
  return cause?.startsWith(INFRA_PREFIX) === true;
}

export function infraCauseOf(why: string): string {
  return isInfraCause(why) ? why : `${INFRA_PREFIX}${hostFaultText(why)}`;
}

export function infraWhyOf(cause: string | undefined): string | undefined {
  if (cause === undefined) return undefined;
  const found =
    isInfraCause(cause) || cause.startsWith(GATE_REMOTE_UNREACHABLE) || isHostFault(cause);
  return found ? cause : undefined;
}
