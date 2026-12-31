export type Environment = Readonly<Record<string, string | undefined>>;

export const ENV_BASE = 'PR_SIZE_BASE';
export const ENV_PR = 'PR_NUMBER';
export const ENV_QUEUE_REF = 'PR_SIZE_QUEUE_REF';
export const QUEUE_REMOTE = 'origin';

const QUEUE_REF = Object.freeze(
  /^refs\/heads\/gh-readonly-queue\/\S+\/pr-([1-9][0-9]*)-[0-9a-f]{40,64}$/u,
);
const PR_NUMBER = Object.freeze(/^[1-9][0-9]*$/u);

export interface PrIdentity {
  readonly pr: number | undefined;
  readonly queue: boolean;
  readonly note: string | undefined;
}

const none = (queue: boolean, note: string): PrIdentity => ({ pr: undefined, queue, note });

export function prIdentity(environment: Environment): PrIdentity {
  const number = environment[ENV_PR] ?? '';
  const queueRef = environment[ENV_QUEUE_REF] ?? '';
  if (queueRef !== '' && number !== '') {
    return none(true, `both ${ENV_PR} and ${ENV_QUEUE_REF} are set`);
  }
  if (queueRef !== '') {
    const queued = QUEUE_REF.exec(queueRef)?.[1];
    return queued === undefined
      ? none(true, `${ENV_QUEUE_REF} is not a merge queue ref`)
      : { pr: Number(queued), queue: true, note: undefined };
  }
  if (number === '') return none(false, `neither ${ENV_PR} nor ${ENV_QUEUE_REF} is set`);
  return PR_NUMBER.test(number)
    ? { pr: Number(number), queue: false, note: undefined }
    : none(false, `${ENV_PR} is not a pull request number`);
}
