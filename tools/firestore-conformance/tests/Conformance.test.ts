import { describe } from "@effect/vitest";
import { Effect } from "effect";
import { Firestore } from "@visiolab/effect-firebase/firestore";
import { testFirestore } from "@visiolab/firestore-conformance";

describe("Firestore.layerMemory, conformance", () => {
  testFirestore(Firestore.layerMemory, {
    seedRaw: (path, data) =>
      Effect.flatMap(Firestore.MemoryDriver, (driver) => driver.set(path, data)),
    abortCode: "aborted",
  });
});
