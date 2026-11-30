import { cloneDeep } from 'lodash';
export const copy = (x: { a: number }) => cloneDeep(x);
