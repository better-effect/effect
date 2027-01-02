---
'@better-effect/cli': patch
'@better-effect/lint': patch
---

`migrate-logging` rewrites an Effect `Metric.counter` and its updates to a counter of the OpenTelemetry metrics API, and reports each counter that it cannot follow. The meter has the name of the package, and a counter records nothing until the app registers an OpenTelemetry SDK. `better-effect upgrade` adds `@opentelemetry/api` when the app does not declare it, and its report says both changes.
