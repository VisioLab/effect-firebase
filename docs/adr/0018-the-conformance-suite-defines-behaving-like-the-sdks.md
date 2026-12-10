# The conformance suite defines what behaving like the SDKs means

Portable code must mean the same on every Firestore backend. Rather than test each backend on its own and hope they agree, every backend in the workspace runs one shared suite, `testFirestore` from `tools/firestore-conformance`: the Admin backend and the client backend against the emulator, and the In-memory Firestore (`Firestore.layerMemory`) in the conformance package's own tests. Passing it is what "behaves like the SDKs" means. The suite lives in a package of its own because the core never depends on it, so the core keeps only the tests the In-memory Firestore needs alone (`MemoryFirestore.test.ts`), and each SDK package keeps only what only its SDK has, such as Snapshot Metadata (`CollectionGroup.test.ts`, `CollectionGroupStream.test.ts` in the client).

**The contract.** `testFirestore(layer, options)` registers its tests inside the caller's `describe`. `layer` is built for each test and must start with an empty database each time: the emulator backends clear their project as they build it (ADR 0007), and an in-memory one is empty by construction. Besides `Firestore`, it provides whatever `options.seedRaw` needs.

**Options are a last resort.** A backend tells the suite about itself only where a shared test cannot hold for every backend as written, the way Effect's `testLayer` suites take their options. There are two:

- `seedRaw` stores data at a path as it is, past every model, for the tests that seed data no model would write. The emulator backends write through the raw SDK, the In-memory Firestore through `MemoryDriver.set`.
- `abortCode` is the code a test's own error carries where the backend's SDK would read it as a conflict, to show that such an error fails the transaction as it is and is not retried (ADR 0011): `10` for the Admin SDK, `"aborted"` for the client.

**Writing tests that hold on every backend.**

- Listener tests assert that a listener eventually emits a snapshot holding what they expect, not an exact sequence, because the client emits an extra snapshot for a write that has not reached the server yet.
- A test of server timestamps takes its lower bound from `Clock`, which `it.effect` pins to 0 with `TestClock`, so the bound holds for the server's time and for the In-memory Firestore's alike.
- Tests that make transactions conflict take a 20 second timeout, since the SDKs back off between attempts on timers of their own; the test that interrupting a body rolls back runs with `it.live` (ADR 0011).
- Collections list in the order of their ids' UTF-8 bytes, so the listing test uses ids on which UTF-16 and UTF-8 disagree: UTF-16 puts an astral character first, UTF-8 a private-use one.
- Timestamp fixtures are whole microseconds, the precision Firestore keeps.
