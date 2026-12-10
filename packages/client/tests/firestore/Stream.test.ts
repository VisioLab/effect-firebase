import { describe, expect, it } from "@effect/vitest";
import { vi } from "vite-plus/test";
import { Array, Effect, Layer, Predicate, Queue, Schema, Stream } from "effect";
import {
  Collection,
  DocumentSnapshot,
  Firestore,
  FirestoreModel,
} from "@visiolab/effect-firebase/firestore";
import * as App from "../../src/app/App.ts";
import * as ClientFirestore from "../../src/firestore/ClientFirestore.ts";
import { clear, emulator, listening } from "./emulator.ts";

const listeners = vi.hoisted(() => ({
  detached: 0,
  failWith: undefined as Error | undefined,
}));

vi.mock("firebase/firestore", async (importOriginal) => {
  const actual = await importOriginal<typeof import("firebase/firestore")>();
  return {
    ...actual,
    onSnapshot: (...args: ReadonlyArray<unknown>) => {
      if (listeners.failWith !== undefined) {
        const [, onError] = Array.filter(args, Predicate.isFunction);
        (onError as (error: Error) => void)(listeners.failWith);
        return () => {};
      }
      const unsubscribe = (actual.onSnapshot as (...args: ReadonlyArray<unknown>) => () => void)(
        ...args,
      );
      return () => {
        listeners.detached++;
        unsubscribe();
      };
    },
  };
});

const projectId = "demo-client-streams";

const layer = ClientFirestore.layer({ emulator }).pipe(
  Layer.provide(App.layer({ projectId }, "streams")),
);

class Post extends FirestoreModel.Class<Post>("Post")({
  title: Schema.String,
  views: Schema.Finite,
}) {}

const Posts = Collection.make("posts", Post);
const hello = Posts.doc(Posts.id.make("hello"));

const fresh = Effect.gen(function* () {
  yield* clear(projectId);
  listeners.detached = 0;
  listeners.failWith = undefined;
  return yield* Firestore.Firestore;
});

describe("ClientFirestore.streamDoc", () => {
  it.effect("detaches its listener once the stream stops", () =>
    Effect.gen(function* () {
      const firestore = yield* fresh;

      const first = yield* firestore.streamDoc(hello).pipe(Stream.take(1), Stream.runCollect);

      expect(Array.map(first, DocumentSnapshot.isMissing)).toEqual([true]);
      expect(listeners.detached).toBe(1);
    }).pipe(Effect.provide(layer)),
  );

  it.effect("fails with a FirestoreError when Firestore drops the listener", () =>
    Effect.gen(function* () {
      const firestore = yield* fresh;

      const cause = new Error("dropped");
      listeners.failWith = cause;

      const error = yield* Effect.flip(Stream.runDrain(firestore.streamDoc(hello)));

      expect(error).toBeInstanceOf(Firestore.FirestoreError);
      expect(error.message).toContain(hello.path);
      expect(error.cause).toBe(cause);
    }).pipe(Effect.provide(layer)),
  );
});

describe("ClientFirestore streams, Snapshot Metadata", () => {
  it.effect("streamDoc emits each snapshot with the metadata it arrived with", () =>
    Effect.gen(function* () {
      yield* fresh;
      const firestore = yield* ClientFirestore.ClientFirestore;
      const snapshots = yield* listening(firestore.streamDoc(hello));

      const missing = yield* Queue.take(snapshots);
      expect(missing._tag).toBe("Missing");
      expect(missing.metadata).toEqual({ fromCache: false, hasPendingWrites: false });

      yield* firestore.setDoc(hello, { title: "Hello", views: 1 });
      const written = yield* Queue.take(snapshots);
      expect(written._tag).toBe("Existing");
      expect(written.metadata).toEqual({ fromCache: false, hasPendingWrites: true });
    }).pipe(Effect.scoped, Effect.provide(layer)),
  );

  it.effect("streamDocs emits each snapshot with the metadata of the read and its documents", () =>
    Effect.gen(function* () {
      yield* fresh;
      const firestore = yield* ClientFirestore.ClientFirestore;
      const snapshots = yield* listening(firestore.streamDocs(Posts.collection()));

      const empty = yield* Queue.take(snapshots);
      expect(empty.docs).toEqual([]);
      expect(empty.metadata).toEqual({ fromCache: false, hasPendingWrites: false });

      yield* firestore.setDoc(hello, { title: "Hello", views: 1 });
      const written = yield* Queue.take(snapshots);
      expect(written.metadata).toEqual({ fromCache: false, hasPendingWrites: true });
      expect(Array.map(written.docs, (doc) => doc.metadata)).toEqual([
        { fromCache: false, hasPendingWrites: true },
      ]);
    }).pipe(Effect.scoped, Effect.provide(layer)),
  );
});
