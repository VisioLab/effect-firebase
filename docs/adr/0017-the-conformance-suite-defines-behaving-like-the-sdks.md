# The conformance suite defines what behaving like the SDKs means

Portable code must mean the same on every Firestore backend. Rather than test each backend on its own and hope they agree, every backend in the workspace runs one shared suite, `testFirestore` from `tools/firestore-conformance`: the Admin backend and the client backend against the emulator, and the In-memory Firestore (`Firestore.layerMemory`) in the conformance package's own tests. Passing it is what "behaves like the SDKs" means. The suite lives in a package of its own because the core never depends on it, so the core keeps only the tests the In-memory Firestore needs alone (`MemoryFirestore.test.ts`), and each SDK package keeps only what only its SDK has, such as Snapshot Metadata (`CollectionGroup.test.ts`, `CollectionGroupStream.test.ts` in the client).

**The contract.** `testFirestore(layer, options)` registers its tests inside the caller's `describe`. `layer` is built for each test and must start with an empty database each time: the emulator backends clear their project as they build it (ADR 0007), and an in-memory one is empty by construction. Besides `Firestore`, it provides whatever `options.seedRaw` needs.

**Options are a last resort.** A backend tells the suite about itself only where a shared test cannot hold for every backend as written, the way Effect's `testLayer` suites take their options. There are two:

- `seedRaw` stores data at a path as it is, past every model, for the tests that seed data no model would write. The emulator backends write through the raw SDK, the In-memory Firestore through `MemoryDriver.set`.
- `abortCode` is the code a test's own error carries where the backend's SDK would read it as a conflict, to show that such an error fails the transaction as it is and is not retried (ADR 0010): `10` for the Admin SDK, `"aborted"` for the client.

How to write a test that holds on every backend is in `docs/testing.md`.
