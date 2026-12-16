# Testing

How the tests are set up, and the SDK and emulator behaviour they work around. Why the tests run against the emulators at all is ADR 0007; why Functions are tested through a fixture is ADR 0008; what the conformance suite is for is ADR 0017. This guide changes as freely as the tests do: when a test here is renamed or rewritten, update it in the same change.

## SDK timing

The SDKs run on connections, timers and caches of their own, which the test clock and the test's own ordering do not control.

- A test whose write waits on the SDK's connection, or on a write being acknowledged, runs with `it.live`, not `it.effect`: the test clock never moves the SDK's timers.
- The SDKs back off between transaction attempts on timers of their own, so tests that make transactions conflict take `{ timeout: 20_000 }`, in the SDK packages and in the conformance suite.
- The conformance test that interrupting a body rolls back runs with `it.live`: the body runs on the caller's clock, and a test clock would never let it finish cleaning up.
- To force an order, wait for the SDK to have seen the first step instead of hoping. A latch makes two transactions both read before either writes (`AdminTransaction.test.ts`). A `yieldNow` lets an offline write reach the SDK, which queues it ahead of the read (`ClientFirestore.test.ts`). A second "witness" listener on the same query hears of an acknowledgement in the same pass as the listener under test (`ListenOptions.test.ts`).

## The client SDK's caches

- The memory cache drops what no listener holds. `holding` in `packages/client/tests/firestore/emulator.ts` keeps a listener on what a test reads, so what the read saw stays cached.
- `otherClient` writes as a second client under an app of its own, so the server holds a document this client's cache has never seen.
- Offline, a default read of a missing document fails as `unavailable` rather than saying it is gone, while a collection read from the cache never fails for what the cache lacks.
- The network is toggled through `instance`, the SDK's own object, since the library does not wrap that.

## Settings

Each SDK memoizes a database on the app and refuses to reopen one under settings that disagree. That is how `AdminFirestore.test.ts` and `ClientFirestore.test.ts` observe whether options reached the SDK.

## Failures the emulator never raises

- The emulator runs without security rules, and the Admin SDK skips them anyway, so it never refuses a listener. `Stream.test.ts` in both packages stands in for the SDK's listener.
- The client SDK exports `onSnapshot` as a function, so the client `Stream.test.ts` mocks `firebase/firestore` with `vi.mock`, and takes the error callback as the second function argument wherever listen options put it. `vi.mock` applies to the whole file, so tests of how a listener follows changes belong in the conformance suite.
- `CallableClient` passes no options to `httpsCallable`, whose timeout defaults to 70 seconds, so `CallableClientTimeout.test.ts` mocks a short one.
- A call to port 1 stands in for a network failure, since nothing listens there.
- The client tells a network failure from a server's `internal` error only by the HTTP status ` [0]` the SDK appends to the message. `CallableClient.test.ts` pins that, so a change in the SDK fails there. Errors the SDK makes itself, such as its timeout, carry no status suffix.

## The Functions emulator

- It never delivers an event again, even with `retry`, so in `DocumentTriggerFailures.test.ts` a second attempt would be the library's own.
- It kills the worker of a function that failed, and can hand the next event to that dying worker, which drops the event. `runTask` creates another task when no span comes for the first.
- It replaces a worker whose function threw, so every event after a failure meets a Layer not built yet. The test that a failed Layer build is built again on the next event therefore runs in process.
- A warm instance from an earlier run may have built a Layer already, so `CallableFunction.test.ts` and `CallableFunctionSpan.test.ts` accept that the first build shows only in what the call answers with.
- It does not send the caller's address as Google's front end does, so `CallableFunctionLogging.test.ts` sends `X-Forwarded-For` itself.
- It names the function deployed as `posts-onCreated` `posts.onCreated`.
- It does not reload on changes to `.log` files, which is where the fixture records what a test cannot read from a response (`tools/functions-fixture/src/records.ts`). `waitForLine` fails after 20 seconds by default, because a trigger's first event also starts its worker.
- Tests assert on an export's `__endpoint` because firebase-tools reads it to discover and deploy the export.

## The callable conformance suite

`CallableServerConformance.test.ts` in `packages/functions` proves that `CallableServer.toHttpEffect` answers as `onCall` does. Each case sends the same raw HTTP request to the fixture's `onCall` Callable in the Functions emulator (`greet`, `fail`, `sleep`) and to `toHttpEffect` in process, through `HttpEffect.toWebHandler`, serving the Rpc versions of the same Callables (`RpcCallables` in the fixture's contract) with the same handlers. The server applies no CORS, so the suite wraps it in Effect's `HttpMiddleware.cors`, allowing every origin and the `POST` method, as `onCall`'s default `cors: true` does; the CORS cases, the preflight among them, test that composition. It compares the status, the content type, the CORS headers and the parsed body, and pins the status the emulator answers with, so a case the emulator stops serving fails rather than passes on two matching errors. It lives in `packages/functions` because only that package runs against the Functions emulator.

- The emulator turns on `firebase-functions`' `enableCors` debug feature, which allows every origin whatever `onCall`'s `cors` says, so the suite can compare only the allow-every-origin configuration.
- Bodies are compared parsed: `onCall` writes `message` before `status`.

Where the server deliberately differs from `onCall`:

- Without `HttpMiddleware.cors` composed, the server sets no CORS headers and answers a preflight `OPTIONS` request `400` `Bad Request`, as any method but `POST`.
- A preflight without `Access-Control-Request-Headers` gets an empty `Access-Control-Allow-Headers`, which Effect's `HttpMiddleware.cors` always sets, where the `cors` package sets none. Browsers send that header on every preflight of a callable, as its content type is JSON, so the suite's preflight carries it.
- A body that isn't JSON is answered with the JSON `Bad Request` error, where the Functions Framework answers its own `400` before `onCall` runs.
- An interrupted handler is answered `internal`, where the `firebase-functions` stack answers `unavailable`; `onCall` itself has no interrupts.
- A call `Authenticated` refuses is answered `unauthenticated` with `details` holding the encoded `CallableError.Unauthenticated` (`{ _tag, message }`), where `onCall` sends none: every declared error travels as `details` so the Effect client can decode it by `_tag`, and native SDKs ignore what they don't read. The suite has no case for an invalid `Authorization` header, since the Functions emulator skips verifying ID tokens' signatures and so accepts tokens the server refuses; `CallableAuthenticated.test.ts` in the core covers it in process.

## Tests that hold on every backend

- Listener tests in the conformance suite assert that a listener eventually emits what they expect, not an exact sequence, because the client emits an extra snapshot for a write not yet on the server.
- A server-timestamp test takes its lower bound from `Clock`, which `it.effect` pins to 0, so it holds for the server and the In-memory Firestore alike.
- Collections list in the order of their ids' UTF-8 bytes, so the listing test uses ids on which UTF-16 and UTF-8 disagree.
- Firestore keeps timestamps to the microsecond, so timestamp fixtures are whole microseconds.

## Type tests

- Compare two whole schemas by assigning one to the other, not with `expectTypeOf(...).toEqualTypeOf(...)`: a deep structural comparison of two schemas costs millions of type instantiations.
- Type tests that pass handlers with undeclared errors, or Effects and Layers with requirements left, turn the matching Effect language-service diagnostic off for the file, which would flag each a second time.
- To check that the runtime refuses what the types refuse, `FirestoreModel.test.ts` casts the input `as never`, while `typetest/FirestoreModel.tst.ts` pins the type rule.
