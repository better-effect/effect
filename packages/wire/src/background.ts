/**
 * The options for detached work of a wiring: how long disposal waits for it, in milliseconds.
 * @see https://better-effect.dev/api/wire/BackgroundOptions
 */
export interface BackgroundOptions {
  readonly deadline?: number;
}
