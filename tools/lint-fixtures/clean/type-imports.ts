import type { Point } from '../shared/types.ts';

export const describePoint = (point: Point): string => `${String(point.x)},${String(point.y)}`;
