---
"@visiolab/effect-firebase": minor
---

Serve a Callable declared with Effect RPC over Firebase's callable protocol with `CallableServer.toHttpEffect(group, tag)`, and call it with plain `RpcClient.make(group)` over `CallableClient.layer({ projectId, region })` or `CallableClient.layerEmulator({ projectId, region, host, port })`. The server answers success as `{ result }`, a Payload that doesn't decode as `invalid-argument` and a defect as `internal`; the client needs only Effect's `HttpClient`. The existing Callable stack is unchanged.
