TRACE worker=valorkin/valorki-mac/valmac-worker-9 model=gpt-6.3-astra run=valorkin/valorki-mac/valmac-worker-9@20270101T085143Z outcome=blocked off-path=0 tokens=229360 tokens-in=26314 tokens-cached=201540 tokens-out=1506 cost=0.3355 price=2026-12-24 usage=reported issue=3033 stage=plan round=1 harness=codex stage-since=unknown claimed=2027-01-01T08:52:17Z ended=2027-01-01T08:54:50Z agent-s=36 gates-s=0 heavy-wait-s=0 class=model-reported gate=none
read: 
steps: claim-an-item:93,in-plan:60
self-check: no worktree
cause: Open issue #255 and its PR #3014 supply the classes and overload that #3033 documents. Main still exposes the disposable Resource<T> API. Writing the new rules now would misdescribe the shipped API, and adding the classes here would exceed the documentation scope.
summary: Record #255 as the blocker for #3033. Its current plan includes both defect classes, both @see blocks and both API pages. After it lands, check the resource page for an explanation of the never guard, the static then refusal and the runtime check for unions.
