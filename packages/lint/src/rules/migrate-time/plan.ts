/** A text replacement of one source range. */
export interface Fix {
  readonly range: readonly [number, number];
  readonly text: string;
}

/**
 * What one visited node gets: a message, whether an automatic rewrite exists for it (so outer nodes wait for it),
 * and the replacement when this report carries it (a rewrite shared by several reports sits on one of them).
 */
export interface Plan {
  readonly messageId: string;
  readonly auto: boolean;
  readonly fix?: Fix;
}

/** A report without an automatic rewrite: the clock use stays a manual item. */
export function fallbackClock(): Plan {
  return { messageId: 'fallbackClock', auto: false };
}
