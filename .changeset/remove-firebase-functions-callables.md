---
"@visiolab/effect-firebase": minor
"@visiolab/effect-firebase-functions": minor
"@visiolab/effect-firebase-client": minor
---

Remove the `firebase-functions` Callable stack in favour of Callables over Effect RPC. Gone from the core: `Callable`, `CallableMiddleware`, `CallableRequest`, `Caller.Authenticated` (use `Authenticated.Authenticated`), and the `CallableError.CallableError`, `TransportError`, `ResponseError`, `EncodeError` and `DecodeError` errors. `Callable.errorCode` is now `CallableError.errorCode`. `Functions.make` and `Functions.group` deploy Document Triggers only, and `Functions.CallableExport` is gone. The client package no longer has a `./functions` entry: call Callables with `RpcClient.make` over `CallableClient.layer` from the core.
