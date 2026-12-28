TRACE worker=valorkin/valorki-mac/valmac-worker-14 model=claude-sonnet-5-6 run=valorkin/valorki-mac/valmac-worker-14@20261228T153809Z outcome=failed off-path=0 tokens=0 tokens-in=0 tokens-cached=0 tokens-out=0 cost=0.0000 price=2026-12-24 usage=no-session issue=2170 stage=red round=none harness=claude stage-since=unknown claimed=2026-12-28T15:38:45Z ended=2026-12-28T15:41:06Z agent-s=0 gates-s=0 heavy-wait-s=0 class=runner-fault gate=none
read: 
steps: claim-an-item:141
self-check: not clean: commits not pushed: 1; files not committed: 3; package.json; pnpm-lock.yaml; tools/tsconfig.lib.json; commits not pushed: 1
cause: prepare-failed: pnpm install --frozen-lockfile --prefer-offline
worktree kept: <clone>/.worktrees/red-2170 (3 files are not committed)
