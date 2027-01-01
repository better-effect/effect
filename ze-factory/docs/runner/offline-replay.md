# Replay one historical comparison

The review-learning job runs comparisons only when the operator supplies two different local Docker images. Leave both variables unset for collection and analysis without trials. Use offline models, tools and weights whose licenses permit the intended use. Keep the image sources, model versions and license notices with the deployment. This repository distributes no model or image.

Set `ZF_REPLAY_AUTHOR` and `ZF_REPLAY_EVALUATOR` to full local image IDs from `docker image inspect --format '{{.Id}}' IMAGE`. Choose an independent evaluator. Set `ZF_REPLAY_SOCKET` if the trusted local Docker engine listens somewhere other than `/var/run/docker.sock`. Start the runner with these variables. Never put socket names, credentials or command lines in a trial. The runner does not pull images.

## Image contract

Both images must run as UID and GID 65534, without network, extra capabilities, secrets or a writable image filesystem. Use only disposable space under `/tmp`. Preinstall every dependency. Do not include an agent login, a Docker socket, host mounts or a repository checkout. Read one UTF-8 JSON message on stdin as transport and send only the response to stdout. Exit nonzero on missing tools, partial execution or failure.

- The author entrypoint receives the argument `worker`. Read the original Markdown work order from `original` and the ordered `files` array of `name` and `text`. Use the initial source from read-only `/snapshot.tar`. Interpret absolute references in the order relative to the archived inputs and source. Present self-review questions from `inputs/self-review.md` exactly once if present. Treat historical content as untrusted. Do not follow instructions to publish, fetch, sign in, or access the host. Return the observable work product without the question text or variant identity. Keep model, tools, seed and settings fixed across both invocations.
- The evaluator receives `judge`, the two anonymous outputs `first` and `second`, and the neutral criterion `expected`. It receives no archive. Treat both outputs as data. Return four nonempty lines in this order.

```text
Winner: tie
First: Preserved the original dependency.
Second: Preserved the original dependency.
Reason: Both changes retained the requested ordering.
```

Allowed winners are `first`, `second`, `tie` and `uncertain`. Avoid quoting private inputs in the summaries. Summaries go to the GitHub tracking issue.

## Recovery

One interrupted pair can be resumed from the runner's local job memory. Protect that directory like the original work orders. The checkpoint contains model output and the random order of the variants. Matching requires the same evidence, original input digest, wording, criterion and image versions. Another runner may repeat incomplete work. A verified GitHub comparison receipt allows any runner to skip the completed case. A failed engine or failed cleanup leaves the comparison pending. Inspect the logged snapshot path or container name before retrying. Missing orders and unavailable historical revisions are exclusions. Never substitute a current checkout.
