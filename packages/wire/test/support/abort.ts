export function abortController(): AbortController {
  // eslint-disable-next-line @better-effect/kernel-boundary -- the spec cancels the wiring from outside, and only a controller can do that
  return new AbortController();
}
