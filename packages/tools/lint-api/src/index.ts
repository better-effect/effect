import { notImplemented } from '@better-effect/kernel';
import type { readExceptions as ReadExceptions } from '../../../../tools/scripts/lint-api-casing-allow.ts';
import type { publicNames as PublicNames } from '../../../../tools/scripts/lint-api-casing-names.ts';
import type { API_RULES as ApiRules } from '../../../../tools/scripts/lint-api-model.ts';
import type {
  bareUnknownParameterMessage as BareUnknownParameterMessage,
  noBareUnknown as NoBareUnknown,
  UNKNOWN_ROLE_NAMES as UnknownRoleNames,
} from '../../../../tools/scripts/lint-api-no-bare-unknown.ts';
import type { noEnum as NoEnum } from '../../../../tools/scripts/lint-api-no-enum.ts';
import type { publicSignatureSites as PublicSignatureSites } from '../../../../tools/scripts/lint-api-signals.ts';
import type { isTypeOnly as IsTypeOnly } from '../../../../tools/scripts/lint-api-symbols.ts';
import type {
  checkRepository as CheckRepository,
  createReusableSources as CreateReusableSources,
  formatFinding as FormatFinding,
  publicEntries as PublicEntries,
  readPublicApi as ReadPublicApi,
} from '../../../../tools/scripts/lint-api.ts';
import type {
  booleanIsPrefix as BooleanIsPrefix,
  booleanProperties as BooleanProperties,
} from '../../../../tools/scripts/lint-api/boolean-is-prefix.ts';
import type {
  bytesAreUint8Array as BytesAreUint8Array,
  outputRoots as OutputRoots,
} from '../../../../tools/scripts/lint-api/bytes-are-uint8array.ts';
import type { callbackSignalLast as CallbackSignalLast } from '../../../../tools/scripts/lint-api/callback-signal-last.ts';
import type {
  casing as Casing,
  checkCasing as CheckCasing,
} from '../../../../tools/scripts/lint-api/casing.ts';
import type { factoryNaming as FactoryNaming } from '../../../../tools/scripts/lint-api/factory-naming.ts';
import type {
  mirroredDeclarations as MirroredDeclarations,
  mirrorsTag as MirrorsTag,
} from '../../../../tools/scripts/lint-api/mirrors-tag.ts';
import type {
  noNegativeOption as NoNegativeOption,
  optionMembers as OptionMembers,
} from '../../../../tools/scripts/lint-api/no-negative-option.ts';
import type { signalInOptions as SignalInOptions } from '../../../../tools/scripts/lint-api/signal-in-options.ts';
import type {
  publicCallables as PublicCallables,
  syncTwinNaming as SyncTwinNaming,
} from '../../../../tools/scripts/lint-api/sync-twin-naming.ts';

export const API_RULES: typeof ApiRules = Object.freeze([]);
export const CASING_ALLOW_FILE = '';
export const SOURCE_CONDITION = '';
export const UNKNOWN_ROLE_NAMES: typeof UnknownRoleNames = Object.freeze([]);
export const bareUnknownParameterMessage: typeof BareUnknownParameterMessage = notImplemented;
export const bareUnknownReturnMessage = '';
export const booleanIsPrefix: typeof BooleanIsPrefix = Object.freeze({
  id: '',
  check: notImplemented,
});
export const booleanProperties: typeof BooleanProperties = notImplemented;
export const bytesAreUint8Array: typeof BytesAreUint8Array = Object.freeze({
  id: '',
  check: notImplemented,
});
export const callbackSignalLast: typeof CallbackSignalLast = Object.freeze({
  id: '',
  check: notImplemented,
});
export const casing: typeof Casing = Object.freeze({ id: '', check: notImplemented });
export const checkCasing: typeof CheckCasing = notImplemented;
export const checkRepository: typeof CheckRepository = notImplemented;
export const createReusableSources: typeof CreateReusableSources = notImplemented;
export const factoryNaming: typeof FactoryNaming = Object.freeze({ id: '', check: notImplemented });
export const formatFinding: typeof FormatFinding = notImplemented;
export const isTypeOnly: typeof IsTypeOnly = notImplemented;
export const mirroredDeclarations: typeof MirroredDeclarations = notImplemented;
export const mirrorsTag: typeof MirrorsTag = Object.freeze({ id: '', check: notImplemented });
export const noBareUnknown: typeof NoBareUnknown = Object.freeze({ id: '', check: notImplemented });
export const noEnum: typeof NoEnum = Object.freeze({ id: '', check: notImplemented });
export const noNegativeOption: typeof NoNegativeOption = Object.freeze({
  id: '',
  check: notImplemented,
});
export const optionMembers: typeof OptionMembers = notImplemented;
export const outputRoots: typeof OutputRoots = notImplemented;
export const publicCallables: typeof PublicCallables = notImplemented;
export const publicEntries: typeof PublicEntries = notImplemented;
export const publicNames: typeof PublicNames = notImplemented;
export const publicSignatureSites: typeof PublicSignatureSites = notImplemented;
export const readExceptions: typeof ReadExceptions = notImplemented;
export const readPublicApi: typeof ReadPublicApi = notImplemented;
export const signalInOptions: typeof SignalInOptions = Object.freeze({
  id: '',
  check: notImplemented,
});
export const syncTwinNaming: typeof SyncTwinNaming = Object.freeze({
  id: '',
  check: notImplemented,
});

export type { CasingException } from '../../../../tools/scripts/lint-api-casing-allow.ts';
export type {
  ApiCheckError,
  ApiCheckReport,
  ApiEntry,
  ApiFinding,
  ApiRule,
  PublicApi,
  PublicParameter,
  PublicSignature,
} from '../../../../tools/scripts/lint-api-model.ts';
export type { SignatureSite } from '../../../../tools/scripts/lint-api-signals-sites.ts';
export type { ReusableSources } from '../../../../tools/scripts/lint-api.ts';
export type { MirroredDeclaration } from '../../../../tools/scripts/lint-api/mirrors-tag.ts';
