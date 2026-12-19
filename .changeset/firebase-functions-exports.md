---
"@visiolab/effect-firebase-functions": minor
---

Deploy Callables and Document Triggers with `firebase deploy` through the new `FirebaseFunctions` module, which replaces `Functions` (ADR 0023). Start from `FirebaseFunctions.empty` and pipe one step per Function into it, `FirebaseFunctions.callable(callable, live, options)` or `FirebaseFunctions.documentTrigger(trigger, live, options)`, then destructure the result into the entry module's exports, or assign it to `module.exports`. A name with a dash is exported nested, so `users-create` lands at `users.create`, and a name that collides with another doesn't compile. A Callable is exported as `onCall` and runs each call through `CallableServer.toHttpEffect`; `onCall` verifies the ID token, so the Layer provides neither `Authenticated` nor an `IdTokenVerifier`. `Functions.make`, `Functions.group` and their kind-dispatched types are gone.
