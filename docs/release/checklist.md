# Minor release checklist

## When

1. Run this checklist against the release candidate before every minor release in the `0.x.0` series, including `0.1.0`. Alpha prereleases such as `0.1.0-alpha.N` do not require it.
2. Copy the [record template](record-template.md) to `docs/release/records/<version>.md` and enter the candidate's commit SHA.

## Who

The releaser runs the vendor checks using their own vendor accounts. The project owner runs both Akamai checks using the owner's Akamai access. Agents do not handle vendor credentials.

## Build the probe

1. Check out the candidate. At its root, run `pnpm install --frozen-lockfile` and then `pnpm nx build core`.
2. Build one handler per vendor. Import `op` and `run` from the built `@better-effect/core` package. Define an op that returns a known value with `const body = async () => 42` and `const probe = op('probe')(body)`. Run it once normally with `await run(probe)`. Then create `const controller = new AbortController()`, call `controller.abort()`, take `const signal = controller.signal`, and run it with the already aborted signal using `await run(probe, {}, { signal })`. The second argument of `run` supplies dependencies and the third supplies the context, which carries the signal.
3. Expect the built package to load, the first run to return kind `ok` with the known value, and the second run to return kind `aborted`. Have the handler return the outcome kinds, the value from the first run, and the runtime version so the response can be recorded.

### Fastly Compute and Akamai: the shim

1. Check the candidate's `packages/core/package.json` for `./shim` under `exports`.
2. If present, make `@better-effect/core/shim` the handler's first import, before importing anything from core. A missing `AbortController` or `AbortSignal` is then a `fail`.
3. If absent, build without the shim and run the probe. If the run fails because `AbortController` or `AbortSignal` is missing, record `blocked` with [#468](https://github.com/better-effect/effect/issues/468) and the error text. Record any other failure as `fail`.
4. In either case, state whether the shim was loaded in each Fastly or Akamai evidence cell.

## Akamai sandbox run

1. The project owner packages the candidate's probe handler as an EdgeWorkers code bundle using the shim steps above. Keep the probe within Akamai's limited tier (DL-44). The probe uses no timers or timeouts.
2. Load that bundle into Akamai Sandbox, invoke the probe manually, and check its response. Verify that the request went through the sandbox. [Akamai Sandbox documentation](https://techdocs.akamai.com/edgeworkers/docs/sandbox)
3. Store the result and evidence in the **Akamai EdgeWorkers / Sandbox run (CK-04)** row.

## Deploy and probe

### Cloudflare Workers

1. Build the Worker with the candidate probe and deploy it using Wrangler to a non-production Worker. [Wrangler deploy documentation](https://developers.cloudflare.com/workers/wrangler/commands/workers/#deploy)
2. Request the deployed probe once. Record the compatibility date, the result, and the response or a link to it in the Cloudflare Workers row.

### AWS Lambda@Edge

1. Build the Lambda function with the candidate probe, publish a numbered function version, and associate it with a behavior on a non-production CloudFront distribution using the AWS console. [Lambda@Edge deployment documentation](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/lambda-edge-how-it-works.html)
2. Request the deployed probe once through CloudFront. Record the Node.js runtime, the result, and the response or a link to it in the AWS Lambda@Edge row.

### Fastly Compute

1. Apply the shim steps, build the Compute package with the candidate probe, and deploy it with the Fastly CLI to a non-production service. [Fastly Compute deploy documentation](https://www.fastly.com/documentation/reference/cli/compute/deploy/)
2. Request the deployed probe once. Record the `js-compute` version, the result, and the response or a link to it in the Fastly Compute row.

### Akamai EdgeWorkers

1. The project owner applies the shim steps, builds the candidate probe bundle, and activates the EdgeWorker version on the Akamai staging network in EdgeWorkers Management. [Akamai EdgeWorkers activation documentation](https://techdocs.akamai.com/edgeworkers/docs/manage-edgeworkers)
2. Request the deployed probe once from staging. Record the runtime version, the result, and the response or a link to it in the **Akamai EdgeWorkers / Deploy and probe** row.

## Record the result

1. Fill every cell, including the runtime version, result, evidence, person who ran the check, and date. Use an explicit value such as “unavailable” if a prerequisite prevents you from obtaining the runtime version. A record with an empty cell is unfinished.
   - `pass` means every check produced its expected outcome. Link or paste the probe response.
   - `fail` means a check ran and produced a different outcome. Link or paste the response or error.
   - `blocked` means a known missing prerequisite stopped the run. Name its issue and include the error in the evidence cell.
   - `not run` means nobody ran the check. Give the reason in the evidence cell.
2. Merge the completed record into `main` in its own pull request before publishing the version. The project owner decides whether to publish. Publish only after the owner approves (Q93.3).
3. Before you publish, run `pnpm release:check` on the commit that holds the new version and the record. It fails while the record of a minor release is missing or incomplete, and it names the file or the row to fill in.

## Related gates

- [Browser probes on Chromium, Firefox, and WebKit](https://github.com/better-effect/effect/issues/395)
- [Automated workerd probe](https://github.com/better-effect/effect/issues/1548)

## Sources

- [Runtime compatibility matrix](../architecture/arc42/runtime-compat-matrix.md) for the manual sandbox check (CK-04), per-vendor deploy-and-probe (BP-06), and Akamai's limited tier (Q-P3-26).
