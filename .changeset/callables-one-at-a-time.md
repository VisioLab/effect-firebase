---
"@visiolab/effect-firebase": minor
---

Declare, implement, serve and call each Callable on its own (ADR 0022). Declare a Callable with `Callable.make("users-get", { payload, success, error })` under its full deployed name, which returns a plain Effect `Rpc`; as with `HttpApiEndpoint`, `error` takes one schema or an array of them, declared as their union, and implement it with `Callable.toLayer(callable, handler)`. `CallableServer.toHttpEffect` now takes the one Callable it serves instead of a group and a tag. Call a Callable through the handle `CallableClient.make(callable)` returns; `RpcClient.make` over an `RpcGroup` of Callables still works. The new `Callable` module only holds `make` and `toLayer`; the `firebase-functions` Callable stack it once named stays removed.
