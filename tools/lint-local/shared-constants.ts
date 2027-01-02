export interface SharedConstant {
  readonly name: string;
  readonly value: number | string;
  readonly source: string;
  readonly home: string;
  readonly folders: readonly string[];
  readonly copyNames?: Readonly<RegExp>;
  readonly isPattern?: boolean;
}

type Home = Pick<SharedConstant, 'source' | 'home' | 'folders'>;

const MODEL_SOURCE = '@better-effect/zf-model';
const MODEL_FOLDERS: readonly string[] = Object.freeze([
  'ze-factory/adapters/',
  'ze-factory/apps/',
  'ze-factory/contracts/',
  'ze-factory/domain/',
  'ze-factory/harnesses/',
  'ze-factory/support/testkit/',
]);

function modelHome(file: string): Home {
  return {
    source: MODEL_SOURCE,
    home: `ze-factory/contracts/model/src/${file}`,
    folders: MODEL_FOLDERS,
  };
}

const TIME_UNITS = modelHome('time-units.ts');
const PUSH_WORDS = modelHome('push-words.ts');
const RUN_ID_TIME = modelHome('run-id-time.ts');
const LABEL_WORDS: Home = Object.freeze({
  source: '@better-effect/tools-pick/model',
  home: 'ze-factory/support/pick/src/model.ts',
  folders: Object.freeze([
    'ze-factory/adapters/',
    'ze-factory/apps/',
    'ze-factory/domain/',
    'ze-factory/harnesses/',
    'ze-factory/support/',
  ]),
});

function timeUnit(word: string, value: number): SharedConstant {
  const copyNames = Object.freeze(
    new RegExp(`^(?:${word}(?:_MS)?|(?:MS|MILLIS)_(?:PER|A|IN)_${word})$`, 'u'),
  );
  return Object.freeze({ ...TIME_UNITS, name: `${word}_MS`, value, copyNames });
}

export const SHARED_CONSTANTS: readonly SharedConstant[] = Object.freeze([
  timeUnit('SECOND', 1000),
  timeUnit('MINUTE', 60_000),
  timeUnit('HOUR', 3_600_000),
  timeUnit('DAY', 86_400_000),
  Object.freeze({ ...LABEL_WORDS, name: 'WAIT_LABEL', value: 'wait:owner' }),
  Object.freeze({ ...LABEL_WORDS, name: 'STAGE_PREFIX', value: 'stage:' }),
  Object.freeze({ ...PUSH_WORDS, name: 'PUSH_TRACKING_FAILED', value: 'push-tracking-failed' }),
  Object.freeze({ ...PUSH_WORDS, name: 'PUSH_CONTENT_REFUSED', value: 'push-content-refused' }),
  Object.freeze({
    ...RUN_ID_TIME,
    name: 'RUN_ID_TIME_PATTERN',
    value: String.raw`/@(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/u`,
    isPattern: true,
  }),
]);
