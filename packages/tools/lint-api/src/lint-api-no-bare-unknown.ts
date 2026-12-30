import type {
  ApiFinding,
  ApiRule,
  PublicApi,
  PublicParameter,
  PublicSignature,
} from './lint-api-types.ts';

export const NO_BARE_UNKNOWN_RULE = 'no-bare-unknown';

export const UNKNOWN_ROLE_NAMES: readonly string[] = Object.freeze([
  'thrown',
  'reason',
  'defect',
  'failure',
  'value',
]);

export const BARE_UNKNOWN_TYPES: readonly string[] = Object.freeze([
  'unknown',
  'unknown | undefined',
]);

export const bareUnknownParameterMessage = (parameter: string): string =>
  `parameter "${parameter}" is typed unknown: name it for its role (thrown, reason, defect, failure or value), or make the function a type guard (value is T)`;

export const bareUnknownReturnMessage =
  'returns unknown: return the type the caller can use, or make the function a type guard (value is T), or return the error, the defect, or the abort reason of a non-ok Result';

const isBare = (parameter: PublicParameter): boolean =>
  BARE_UNKNOWN_TYPES.includes(parameter.typeText);

const hasRole = (parameter: PublicParameter): boolean =>
  UNKNOWN_ROLE_NAMES.includes(parameter.name);

function findingOf(signature: PublicSignature, message: string): ApiFinding {
  const { packageName, subpath, exportName, file, line, name } = signature;
  return {
    rule: NO_BARE_UNKNOWN_RULE,
    packageName,
    subpath,
    exportName,
    file,
    line,
    name,
    message,
  };
}

function findingsOf(signature: PublicSignature): readonly ApiFinding[] {
  const bare = signature.parameters.filter(isBare);
  const unnamed = bare.filter(
    (parameter) => !hasRole(parameter) && parameter.name !== signature.guardedParameter,
  );
  const unchecked = signature.returnTypeText === 'unknown' && !signature.returnsNonOkResultCause;
  const messages = unnamed.map((parameter) => bareUnknownParameterMessage(parameter.name));
  return (unchecked ? [...messages, bareUnknownReturnMessage] : messages).map((message) =>
    findingOf(signature, message),
  );
}

export const noBareUnknown: ApiRule = Object.freeze({
  id: NO_BARE_UNKNOWN_RULE,
  check: (api: PublicApi) => api.signatures.flatMap(findingsOf),
});
