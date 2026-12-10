import { Array, Effect, Result } from "effect";
import { Firestore } from "@visiolab/effect-firebase/firestore";
import { FirebaseError } from "firebase/app";
import * as Client from "firebase/firestore";
import * as App from "../../app/App.ts";
import type * as ClientFirestore from "../ClientFirestore.ts";
import * as firestoreValue from "./firestoreValue.ts";
import * as snapshotMetadata from "./snapshotMetadata.ts";

/** @internal */
export const TypeId = "~@visiolab/effect-firebase-client/firestore/ClientFirestore";

const open = (app: App.App, options: ClientFirestore.Options | undefined): Client.Firestore => {
  const databaseId = options?.databaseId;
  const firestore =
    options?.localCache === undefined
      ? databaseId === undefined
        ? Client.getFirestore(app)
        : Client.getFirestore(app, databaseId)
      : Client.initializeFirestore(app, { localCache: options.localCache }, databaseId);
  if (options?.emulator !== undefined) {
    Client.connectFirestoreEmulator(firestore, options.emulator.host, options.emulator.port);
  }
  return firestore;
};

/** @internal */
export const openDatabase = Effect.fnUntraced(function* (options?: ClientFirestore.Options) {
  const app = yield* App.App;
  return open(app, options);
});

const firestoreError = (message: string) => (cause: unknown) =>
  new Firestore.FirestoreError({
    message,
    code: cause instanceof FirebaseError ? cause.code : undefined,
    cause,
  });

const call = <A>(
  message: string,
  f: () => PromiseLike<A> | A,
): Effect.Effect<A, Firestore.FirestoreError> =>
  Effect.tryPromise({
    try: () => Promise.resolve(f()),
    catch: firestoreError(message),
  });

const dataOf = (
  path: string,
  snapshot: Client.DocumentSnapshot,
): Result.Result<Firestore.DocumentData | undefined, Firestore.FirestoreError> =>
  firestoreValue.readDocument(
    path,
    snapshot.data({ serverTimestamps: "estimate" }),
  ) as Result.Result<Firestore.DocumentData | undefined, Firestore.FirestoreError>;

type Extra = ReturnType<typeof snapshotMetadata.extraOf>;

const documentReadOf = (
  snapshot: Client.DocumentSnapshot,
): Result.Result<Firestore.DocumentRead<Extra>, Firestore.FirestoreError> =>
  Result.map(dataOf(snapshot.ref.path, snapshot), (data) => ({
    data,
    extra: snapshotMetadata.extraOf(snapshot.metadata),
  }));

const queryReadOf = (
  query: Client.QuerySnapshot,
): Result.Result<Firestore.QueryRead<Extra>, Firestore.FirestoreError> =>
  Result.map(
    Result.all(
      Array.map(query.docs, (snapshot) =>
        Result.map(dataOf(snapshot.ref.path, snapshot), (data) => ({
          path: snapshot.ref.path,
          data: data as Firestore.DocumentData,
          extra: snapshotMetadata.extraOf(snapshot.metadata),
        })),
      ),
    ),
    (docs) => ({ docs, extra: snapshotMetadata.extraOf(query.metadata) }),
  );

const queryOf = (
  firestore: Client.Firestore,
  selector: Firestore.CollectionSelector,
): { readonly query: Client.Query; readonly name: string } =>
  selector._tag === "CollectionGroup"
    ? {
        query: Client.collectionGroup(firestore, selector.id),
        name: `the collection group "${selector.id}"`,
      }
    : {
        query: Client.collection(firestore, selector.path),
        name: `the collection "${selector.path}"`,
      };

interface Reads {
  readonly getDoc: (ref: Client.DocumentReference) => Promise<Client.DocumentSnapshot>;
  readonly getDocs: (query: Client.Query) => Promise<Client.QuerySnapshot>;
}

const reads: Record<ClientFirestore.ReadSource, Reads> = {
  default: { getDoc: Client.getDoc, getDocs: Client.getDocs },
  server: { getDoc: Client.getDocFromServer, getDocs: Client.getDocsFromServer },
  cache: { getDoc: Client.getDocFromCache, getDocs: Client.getDocsFromCache },
};

const readsFrom = (options: ClientFirestore.ReadOptions | undefined): Reads =>
  reads[options?.source ?? "default"];

const snapshotListenOptions = (
  options: ClientFirestore.ListenOptions | undefined,
): Client.SnapshotListenOptions => ({
  ...(options?.includeMetadataChanges === undefined
    ? {}
    : { includeMetadataChanges: options.includeMetadataChanges }),
  ...(options?.source === undefined ? {} : { source: options.source }),
});

/** @internal */
export const fromDatabase = (
  firestore: Client.Firestore,
): ClientFirestore.ClientFirestore & Firestore.Firestore => {
  const docOf = (path: string) => Client.doc(firestore, path);
  const toClient = (data: Firestore.DocumentData) =>
    firestoreValue.toClient(data, firestore) as Client.DocumentData;

  const made = Firestore.make({
    getDoc: (path, options: ClientFirestore.ReadOptions | undefined) =>
      Effect.flatMap(
        call(`Failed to read the document "${path}"`, () => readsFrom(options).getDoc(docOf(path))),
        (snapshot) => Effect.fromResult(documentReadOf(snapshot)),
      ),

    getDocs: (selector, options: ClientFirestore.ReadOptions | undefined) => {
      const { query, name } = queryOf(firestore, selector);
      return Effect.flatMap(
        call(`Failed to read ${name}`, () => readsFrom(options).getDocs(query)),
        (snapshot) => Effect.fromResult(queryReadOf(snapshot)),
      );
    },

    setDoc: (path, data) =>
      call(`Failed to write the document "${path}"`, () =>
        Client.setDoc(docOf(path), toClient(data)),
      ),

    updateDoc: (path, data) =>
      call(`Failed to update the document "${path}"`, () =>
        Client.updateDoc(docOf(path), toClient(data)),
      ),

    deleteDoc: (path) =>
      call(`Failed to delete the document "${path}"`, () => Client.deleteDoc(docOf(path))),

    addDoc: (path, data) =>
      Effect.map(
        call(`Failed to add a document to "${path}"`, () =>
          Client.addDoc(Client.collection(firestore, path), toClient(data)),
        ),
        (added) => added.id,
      ),

    streamDoc: (path, options: ClientFirestore.ListenOptions | undefined) =>
      Firestore.streamFromListener({
        subscribe: (onNext, onError) =>
          Client.onSnapshot(docOf(path), snapshotListenOptions(options), onNext, onError),
        onError: firestoreError(`Failed to listen to the document "${path}"`),
        map: documentReadOf,
      }),

    streamDocs: (selector, options: ClientFirestore.ListenOptions | undefined) => {
      const { query, name } = queryOf(firestore, selector);
      return Firestore.streamFromListener({
        subscribe: (onNext, onError) =>
          Client.onSnapshot(query, snapshotListenOptions(options), onNext, onError),
        onError: firestoreError(`Failed to listen to ${name}`),
        map: queryReadOf,
      });
    },

    runTransaction: Firestore.transactionFromCallback({
      run: (callback, options) => Client.runTransaction(firestore, callback, options),
      operations: (tx: Client.Transaction) => ({
        getDoc: (path) =>
          Effect.flatMap(
            call(`Failed to read the document "${path}"`, () => tx.get(docOf(path))),
            (snapshot) =>
              Effect.fromResult(Result.map(dataOf(path, snapshot), (data) => ({ data }))),
          ),
        setDoc: (path, data) =>
          call(`Failed to write the document "${path}"`, () => {
            tx.set(docOf(path), toClient(data));
          }),
        updateDoc: (path, data) =>
          call(`Failed to update the document "${path}"`, () => {
            tx.update(docOf(path), toClient(data));
          }),
        deleteDoc: (path) =>
          call(`Failed to delete the document "${path}"`, () => {
            tx.delete(docOf(path));
          }),
      }),
      onError: firestoreError("Failed to run a transaction"),
    }),
  });

  const service: ClientFirestore.ClientFirestore & Firestore.Firestore = Object.assign(made, {
    [TypeId]: TypeId,
    instance: firestore,
  } as const);
  return service;
};
