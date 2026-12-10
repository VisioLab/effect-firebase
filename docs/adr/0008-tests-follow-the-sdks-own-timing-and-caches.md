# Tests follow the SDKs' own timing, caches and failures

The SDKs run on connections, timers and caches of their own, which the test clock and the test's own ordering do not control. The SDK packages' tests are written around that rather than against it.

**Live clock.** A test whose write waits on the SDK's connection, or on the acknowledgement of a write, runs with `it.live` rather than `it.effect`: the test clock would never move the SDK's own timers (`AdminTransaction.test.ts`, `ClientFirestore.test.ts`, `CollectionGroupStream.test.ts`, `ListenOptions.test.ts`). The SDKs back off between transaction attempts on timers of their own, so tests that make transactions conflict take a `timeout` of 20 seconds, here and in the conformance suite.

**Forcing an order.** Where a test needs two things to happen in a set order, it waits for the SDK to have seen the first rather than hoping:

- In `AdminTransaction.test.ts`, each of two transactions reads the seats and then waits on a latch for the other to have read them too, so on the first attempt both write what the other read and both must run again. Had neither run again, both would have taken the same seat.
- In `ClientFirestore.test.ts`, a `yieldNow` lets the write reach the SDK, which queues it ahead of the read. Offline, the read then falls back to the local cache, where the write is applied but its server timestamp not yet settled.
- In `ListenOptions.test.ts`, a second listener on the same query hears of the acknowledgement in the same pass a plain listener would, so a snapshot the listener under test should not emit would come between the two.

**The client's caches.** The client SDK's memory cache drops what no listener holds on to. The `holding` helper in `packages/client/tests/firestore/emulator.ts` keeps a listener on what a test reads, once it has heard from the server, so what the read has seen stays cached. `listening` takes each snapshot before the next write, so none is dropped for arriving while another waits to be read. `otherClient` writes as a second client under an app of its own, so the server holds a document this client's cache has never seen (`ReadSource.test.ts`, `ListenOptions.test.ts`). A default read of a missing document never comes from the cache: offline, the SDK fails it as `unavailable` rather than say it is gone, while a collection read from the cache never fails for what the cache lacks. The network is toggled through `instance`, the SDK's own object, since the library does not wrap that.

**Settings.** Each SDK memoizes a database on the app and refuses to reopen one under settings that disagree. That is how `AdminFirestore.test.ts` and `ClientFirestore.test.ts` observe whether options reached the SDK at all.

**Failures the emulator never raises.** The emulator runs without security rules, and the Admin SDK skips them anyway, so it never refuses a listener. `Stream.test.ts` in both packages stands in for the SDK's listener to see it fail and detach. The client SDK exports `onSnapshot` as a function rather than a method, so `packages/client/tests/firestore/Stream.test.ts` wraps it with `vi.mock` where it is imported from, and takes the error callback as the second function argument wherever listen options put it. `vi.mock` applies to the whole file, so how a listener follows changes is tested in the conformance suite, in a file of its own.

**Functions.** `CallableClient` passes no options to `httpsCallable`, whose timeout defaults to 70 seconds, so `CallableClientTimeout.test.ts` gives every call a short one through a mock. The client tells a network failure from a server's `internal` error only by the HTTP status ` [0]` the SDK appends to the message; `CallableClient.test.ts` pins that, so a change in the SDK fails there. Errors the SDK makes itself, such as its timeout, carry no status suffix. A call to port 1 stands in for a network failure, since nothing listens there.

**Fixtures.** Firestore keeps a timestamp to the microsecond, so timestamp fixtures carry nanoseconds that are a whole number of microseconds (`Codec.test.ts`, `ClientFirestore.test.ts`, the conformance suite).

`AdminFirestoreValue.test.ts` checks the Admin SDK's `FieldValue` and `DocumentReference` with `instanceof` inside a `Schema.declare` rather than with `Schema.instanceOf`, because the SDK hides their constructors.
