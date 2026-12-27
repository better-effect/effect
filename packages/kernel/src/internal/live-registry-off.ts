import type { LiveRecord, LiveRegistry } from './live-registry-types.ts';

const NO_RECORDS: readonly LiveRecord[] = Object.freeze([]);

export const enter: LiveRegistry['enter'] = () => undefined;
export const waitStart: LiveRegistry['waitStart'] = () => undefined;
export const waitEnd: LiveRegistry['waitEnd'] = () => undefined;
export const bodyEnded: LiveRegistry['bodyEnded'] = () => undefined;
export const leave: LiveRegistry['leave'] = () => undefined;
export const liveRecords: LiveRegistry['liveRecords'] = () => NO_RECORDS;
