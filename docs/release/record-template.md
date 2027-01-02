# Minor release record

Copy this file to `records/<version>.md` and follow `docs/release/checklist.md`.

- Version:
- Candidate commit SHA:
- Date opened:

In the Runtime version column, enter the compatibility date for Cloudflare Workers, the Node.js runtime for AWS Lambda@Edge and the `js-compute` version for Fastly Compute.

| Target             | Check               | Runtime version | Result | Evidence | Run by | Date |
| ------------------ | ------------------- | --------------- | ------ | -------- | ------ | ---- |
| Akamai EdgeWorkers | Sandbox run (CK-04) |                 |        |          |        |      |
| Akamai EdgeWorkers | Deploy and probe    |                 |        |          |        |      |
| Cloudflare Workers | Deploy and probe    |                 |        |          |        |      |
| AWS Lambda@Edge    | Deploy and probe    |                 |        |          |        |      |
| Fastly Compute     | Deploy and probe    |                 |        |          |        |      |
