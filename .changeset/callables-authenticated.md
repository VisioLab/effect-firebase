---
"@visiolab/effect-firebase": minor
---

Require a signed-in Caller on Callables served over Effect RPC by attaching the `Authenticated.Authenticated` middleware to a Callable or a Callable Group. Its server half, `Authenticated.layer`, verifies `Authorization: Bearer <ID token>` through an `IdTokenVerifier` and provides the `Caller`; a missing, malformed or invalid token is answered with `unauthenticated` (401), and the reason is logged, never sent. Its client half, `Authenticated.layerClient`, sends the token an `IdToken` gives on every call and fails with `Unauthenticated` without sending when no one is signed in; `RpcClient.make` doesn't compile without it. `IdToken.layerEmulator({ projectId, uid, claims? })` mints an unsigned token that `IdTokenVerifier.layerEmulator({ projectId })` accepts.
