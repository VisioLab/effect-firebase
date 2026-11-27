import { describe, expect, it } from "@effect/vitest";
import { Effect, Equal, Fiber, Layer, Schema } from "effect";
import {
  Collection,
  DocumentSnapshot,
  FieldValue,
  FirestoreModel,
  FirestoreSchema,
  Timestamp,
} from "@visiolab/effect-firebase/firestore";
import { Firestore } from "@visiolab/effect-firebase/firestore/Firestore";
import {
  collection,
  disableNetwork,
  doc,
  type DocumentReference,
  DocumentReference as SdkDocumentReference,
  type DocumentSnapshot as SdkDocumentSnapshot,
  enableNetwork,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from "firebase/firestore";
import * as App from "../../src/app/App.ts";
import * as ClientFirestore from "../../src/firestore/ClientFirestore.ts";
import * as ClientFirestoreValue from "../../src/firestore/ClientFirestoreValue.ts";
import { emulator, fresh } from "./emulator.ts";

const projectId = "demo-client-converter";

// A named app keeps each run independent of whatever the default app is, and of
// the apps the other suites register.
const layer = ClientFirestore.layer({ emulator }).pipe(
  Layer.provideMerge(App.layer({ projectId }, "converter")),
);

class Post extends FirestoreModel.Class<Post>("Post")({
  title: Schema.String,
  views: Schema.Finite,
}) {}

const Posts = Collection.make("posts", Post);

class Member extends FirestoreModel.Class<Member>("Member")({ name: Schema.String }) {}

const Members = Collection.make("members", Member);

class Team extends FirestoreModel.Class<Team>("Team")({
  owner: FirestoreSchema.DocumentReference(Members),
}) {}

const Teams = Collection.make("teams", Team);

class Note extends FirestoreModel.Class<Note>("Note")({
  body: Schema.String,
  createdAt: FirestoreModel.Timestamp(FirestoreSchema.Timestamp),
}) {}

const Notes = Collection.make("notes", Note);

/**
 * What `run` throws, synchronously or as a rejection. A `run` that throws
 * nothing is a defect.
 */
const thrown = (run: () => unknown) =>
  Effect.promise(async () => {
    try {
      await run();
    } catch (error) {
      return error;
    }
    throw new Error("Expected it to throw");
  });

/** The first snapshot a listener on `ref` hears. */
const firstSnapshot = <T>(ref: DocumentReference<T>) =>
  Effect.promise(
    () =>
      new Promise<SdkDocumentSnapshot<T>>((resolve, reject) => {
        const unsubscribe = onSnapshot(
          ref,
          (snapshot) => {
            unsubscribe();
            resolve(snapshot);
          },
          reject,
        );
      }),
  );

describe("toConverter", () => {
  it.effect("reads a document through the SDK into the model's read type", () =>
    Effect.gen(function* () {
      const { instance } = yield* fresh(projectId);
      yield* Effect.promise(() =>
        setDoc(doc(instance, "posts/hello"), { title: "Hello", views: 3 }),
      );

      const snapshot = yield* Effect.promise(() =>
        getDoc(
          doc(instance, "posts/hello").withConverter(
            ClientFirestoreValue.toConverter(instance, Posts),
          ),
        ),
      );

      const post = snapshot.data();
      expect(post).toBeInstanceOf(Post);
      expect(post).toEqual(new Post({ title: "Hello", views: 3 }));
    }).pipe(Effect.provide(layer)),
  );

  it.effect("reads the documents a query returns into the model", () =>
    Effect.gen(function* () {
      const { instance } = yield* fresh(projectId);
      yield* Effect.promise(() => setDoc(doc(instance, "posts/a"), { title: "A", views: 1 }));
      yield* Effect.promise(() => setDoc(doc(instance, "posts/b"), { title: "B", views: 2 }));

      const snapshot = yield* Effect.promise(() =>
        getDocs(
          query(
            collection(instance, "posts").withConverter(
              ClientFirestoreValue.toConverter(instance, Posts),
            ),
            where("views", ">", 1),
          ),
        ),
      );

      expect(snapshot.docs.map((doc) => doc.data())).toEqual([new Post({ title: "B", views: 2 })]);
    }).pipe(Effect.provide(layer)),
  );

  it.effect("writes what the Firestore service reads back equal", () =>
    Effect.gen(function* () {
      const { instance } = yield* fresh(projectId);
      const post = new Post({ title: "Hello", views: 3 });

      yield* Effect.promise(() =>
        setDoc(
          doc(instance, "posts/hello").withConverter(
            ClientFirestoreValue.toConverter(instance, Posts),
          ),
          post,
        ),
      );

      const snapshot = yield* (yield* Firestore).getDoc(Posts.doc(Posts.id.make("hello")));
      expect(DocumentSnapshot.isExisting(snapshot)).toBe(true);
      if (DocumentSnapshot.isExisting(snapshot)) expect(yield* snapshot.data).toEqual(post);
    }).pipe(Effect.provide(layer)),
  );

  it.effect("round-trips a reference to another collection", () =>
    Effect.gen(function* () {
      const { instance } = yield* fresh(projectId);
      const converter = ClientFirestoreValue.toConverter(instance, Teams);
      const owner = Members.doc(Members.id.make("alice"));

      yield* Effect.promise(() =>
        setDoc(doc(instance, "teams/core").withConverter(converter), new Team({ owner })),
      );
      const raw = yield* Effect.promise(() => getDoc(doc(instance, "teams/core")));
      const read = yield* Effect.promise(() =>
        getDoc(doc(instance, "teams/core").withConverter(converter)),
      );

      // Written as the SDK's own reference, into the database it was handed.
      expect(raw.get("owner")).toBeInstanceOf(SdkDocumentReference);
      expect(Equal.equals(read.data()?.owner, owner)).toBe(true);
    }).pipe(Effect.provide(layer)),
  );

  // Live, because the write waits on the SDK's own connection rather than on
  // the test clock.
  it.live("estimates a pending server timestamp, so a latency-compensated snapshot decodes", () =>
    Effect.gen(function* () {
      const client = yield* fresh(projectId);
      const firestore = yield* Firestore;
      const note = Notes.doc(Notes.id.make("note"));
      const ref = doc(client.instance, note.path).withConverter(
        ClientFirestoreValue.toConverter(client.instance, Notes),
      );

      // Offline, the write stays pending, so its timestamp has no value yet.
      yield* Effect.promise(() => disableNetwork(client.instance));
      const write = yield* Effect.forkChild(
        firestore.setDoc(note, { body: "pending", createdAt: FieldValue.serverTimestamp }),
      );
      // Lets the write reach the SDK, which queues it ahead of the listener.
      yield* Effect.yieldNow;

      const snapshot = yield* firstSnapshot(ref).pipe(
        Effect.ensuring(Effect.promise(() => enableNetwork(client.instance))),
      );
      yield* Fiber.join(write);

      expect(snapshot.metadata.hasPendingWrites).toBe(true);
      const data = snapshot.data();
      expect(data?.body).toBe("pending");
      expect(Timestamp.isTimestamp(data?.createdAt)).toBe(true);
      // The caller's own choice wins: left `null`, the timestamp does not decode.
      expect(yield* thrown(() => snapshot.data({ serverTimestamps: "none" }))).toMatchObject({
        _tag: "SchemaError",
      });
    }).pipe(Effect.provide(layer)),
  );

  it.effect("throws the SchemaError of a document that does not match the model", () =>
    Effect.gen(function* () {
      const { instance } = yield* fresh(projectId);
      yield* Effect.promise(() => setDoc(doc(instance, "posts/bad"), { title: 1, views: 3 }));
      const snapshot = yield* Effect.promise(() =>
        getDoc(
          doc(instance, "posts/bad").withConverter(
            ClientFirestoreValue.toConverter(instance, Posts),
          ),
        ),
      );

      expect(yield* thrown(() => snapshot.data())).toMatchObject({ _tag: "SchemaError" });
    }).pipe(Effect.provide(layer)),
  );

  it.effect("refuses a document of another collection", () =>
    Effect.gen(function* () {
      const { instance } = yield* fresh(projectId);
      yield* Effect.promise(() => setDoc(doc(instance, "members/alice"), { title: "A", views: 1 }));
      const snapshot = yield* Effect.promise(() =>
        getDoc(
          doc(instance, "members/alice").withConverter(
            ClientFirestoreValue.toConverter(instance, Posts),
          ),
        ),
      );

      expect(yield* thrown(() => snapshot.data())).toMatchObject({
        _tag: "UndefinedCollectionError",
        path: "members/alice",
        collectionId: "posts",
      });
    }).pipe(Effect.provide(layer)),
  );

  it.effect("refuses a merge set", () =>
    Effect.gen(function* () {
      const { instance } = yield* fresh(projectId);
      const ref = doc(instance, "posts/hello").withConverter(
        ClientFirestoreValue.toConverter(instance, Posts),
      );

      const error = yield* thrown(() => setDoc(ref, { views: 4 }, { merge: true }));
      expect(String(error)).toMatch(/refuses a set with `merge` or `mergeFields`/);
    }).pipe(Effect.provide(layer)),
  );

  it.effect("refuses an SDK sentinel, which is no model value", () =>
    Effect.gen(function* () {
      const { instance } = yield* fresh(projectId);
      const ref = doc(instance, "posts/hello").withConverter(
        ClientFirestoreValue.toConverter(instance, Posts),
      );
      // What `WithFieldValue<Post>` lets through: a post with a sentinel for a
      // field. The class's constructor would refuse it, so it is built past that.
      const post: Post = Object.assign(Object.create(Post.prototype), {
        title: serverTimestamp(),
        views: 1,
      });

      expect(yield* thrown(() => setDoc(ref, post))).toMatchObject({ _tag: "SchemaError" });
    }).pipe(Effect.provide(layer)),
  );
});
