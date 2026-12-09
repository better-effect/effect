import process from 'node:process';

export const stop = (): never => process.exit(1);
