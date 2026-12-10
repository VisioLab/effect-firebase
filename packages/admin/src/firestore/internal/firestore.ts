import { Array, Context, Effect, Result } from "effect";
import { Firestore } from "@visiolab/effect-firebase/firestore";
import * as Admin from "firebase-admin/firestore";
import * as App from "../../app/App.ts";
import * as firebaseError from "../../internal/firebaseError.ts";
import type * as AdminFirestore from "../AdminFirestore.ts";
import * as firestoreValue from "./firestoreValue.ts";

/** @internal */
export const TypeId = "~@visiolab/effect-firebase-admin/firestore/AdminFirestore";

/** @internal */
export const TransactionTypeId =
  "~@visiolab/effect-firebase-admin/firestore/AdminFirestore/AdminTransaction";

const open = (app: App.App, options: AdminFirestore.Options | undefined): Admin.Firestore => {
  const databaseId = options?.databaseId;
  if (options?.preferRest === undefined) {
    return databaseId === undefined ? Admin.getFirestore(app) : Admin.getFirestore(app, databaseId);
  }
  const settings = { preferRest: options.preferRest };
  return databaseId === undefined
    ? Admin.initializeFirestore(app, settings)
    : Admin.initializeFirestore(app, settings, databaseId);
};

const firestoreError = (message: string) => (cause: unknown) =>
  new Firestore.FirestoreError({
    message,
    code: firebaseError.codeOf(cause),
    cause,
  });

/** @internal */
export const openDatabase = Effect.fnUntraced(function* (options?: AdminFirestore.Options) {
  const app = yield* App.App;
  return open(app, options);
});

const call = <A>(message: string, f: () => PromiseLike<A> | A) =>
  Effect.tryPromise({ try: () => Promise.resolve(f()), catch: firestoreError(message) });

const dataOf = (
  path: string,
  data: Admin.DocumentData | undefined,
): Result.Result<Firestore.DocumentData | undefined, Firestore.FirestoreError> =>
  firestoreValue.readDocument(path, data) as Result.Result<
    Firestore.DocumentData | undefined,
    Firestore.FirestoreError
  >;

const documentReadOf = (
  path: string,
  snapshot: Admin.DocumentSnapshot,
): Result.Result<Firestore.DocumentRead, Firestore.FirestoreError> =>
  Result.map(dataOf(path, snapshot.data()), (data) => ({ data }));

const queryReadOf = (
  query: Admin.QuerySnapshot,
): Result.Result<Firestore.QueryRead, Firestore.FirestoreError> =>
  Result.map(
    Result.all(
      Array.map(query.docs, (snapshot) =>
        Result.map(dataOf(snapshot.ref.path, snapshot.data()), (data) => ({
          path: snapshot.ref.path,
          data: data as Firestore.DocumentData,
        })),
      ),
    ),
    (docs) => ({ docs }),
  );

const queryOf = (firestore: Admin.Firestore, selector: Firestore.CollectionSelector) =>
  selector._tag === "CollectionGroup"
    ? {
        query: (): Admin.Query => firestore.collectionGroup(selector.id),
        name: `the collection group "${selector.id}"`,
      }
    : {
        query: (): Admin.Query => firestore.collection(selector.path),
        name: `the collection "${selector.path}"`,
      };

const getDocs =
  (firestore: Admin.Firestore, get: (query: Admin.Query) => Promise<Admin.QuerySnapshot>) =>
  (selector: Firestore.CollectionSelector) => {
    const { query, name } = queryOf(firestore, selector);
    return Effect.flatMap(
      call(`Failed to read ${name}`, () => get(query())),
      (snapshot) => Effect.fromResult(queryReadOf(snapshot)),
    );
  };

const transactionOperations = (
  firestore: Admin.Firestore,
  tx: Admin.Transaction,
): Required<Firestore.TransactionOperations> => ({
  getDoc: (path) =>
    Effect.flatMap(
      call(`Failed to read the document "${path}"`, () => tx.get(firestore.doc(path))),
      (snapshot) => Effect.fromResult(documentReadOf(path, snapshot)),
    ),
  getDocs: getDocs(firestore, (query) => tx.get(query)),
  setDoc: (path, data) =>
    call(`Failed to write the document "${path}"`, () => {
      tx.set(firestore.doc(path), firestoreValue.toAdmin(data, firestore) as Admin.DocumentData);
    }),
  updateDoc: (path, data) =>
    call(`Failed to update the document "${path}"`, () => {
      tx.update(
        firestore.doc(path),
        firestoreValue.toAdmin(data, firestore) as Admin.UpdateData<Admin.DocumentData>,
      );
    }),
  deleteDoc: (path) =>
    call(`Failed to delete the document "${path}"`, () => {
      tx.delete(firestore.doc(path));
    }),
});

/** @internal */
export const fromDatabase = (
  firestore: Admin.Firestore,
  AdminTransaction: typeof AdminFirestore.AdminTransaction,
): AdminFirestore.AdminFirestore & Firestore.Firestore => {
  const toAdmin = (data: Firestore.DocumentData) => firestoreValue.toAdmin(data, firestore);

  const service = Firestore.make({
    getDoc: (path) =>
      Effect.flatMap(
        call(`Failed to read the document "${path}"`, () => firestore.doc(path).get()),
        (snapshot) => Effect.fromResult(documentReadOf(path, snapshot)),
      ),

    getDocs: getDocs(firestore, (query) => query.get()),

    setDoc: (path, data) =>
      Effect.asVoid(
        call(`Failed to write the document "${path}"`, () =>
          firestore.doc(path).set(toAdmin(data) as Admin.DocumentData),
        ),
      ),

    updateDoc: (path, data) =>
      Effect.asVoid(
        call(`Failed to update the document "${path}"`, () =>
          firestore.doc(path).update(toAdmin(data) as Admin.UpdateData<Admin.DocumentData>),
        ),
      ),

    deleteDoc: (path) =>
      Effect.asVoid(
        call(`Failed to delete the document "${path}"`, () => firestore.doc(path).delete()),
      ),

    addDoc: (path, data) =>
      Effect.map(
        call(`Failed to add a document to "${path}"`, () =>
          firestore.collection(path).add(toAdmin(data) as Admin.DocumentData),
        ),
        (added) => added.id,
      ),

    streamDoc: (path) =>
      Firestore.streamFromListener({
        subscribe: (onNext, onError) => firestore.doc(path).onSnapshot(onNext, onError),
        onError: firestoreError(`Failed to listen to the document "${path}"`),
        map: (snapshot: Admin.DocumentSnapshot) => documentReadOf(path, snapshot),
      }),

    streamDocs: (selector) => {
      const { query, name } = queryOf(firestore, selector);
      return Firestore.streamFromListener({
        subscribe: (onNext, onError) => query().onSnapshot(onNext, onError),
        onError: firestoreError(`Failed to listen to ${name}`),
        map: queryReadOf,
      });
    },

    runTransaction: Firestore.transactionFromCallback({
      run: (callback, options) => firestore.runTransaction(callback, options),
      operations: (tx: Admin.Transaction) => transactionOperations(firestore, tx),
      onError: firestoreError("Failed to run a transaction"),
      context: (transaction) =>
        Context.make(
          AdminTransaction,
          Object.assign(transaction, { [TransactionTypeId]: TransactionTypeId } as const),
        ),
    }),
  });

  const admin: AdminFirestore.AdminFirestore & Firestore.Firestore = Object.assign(service, {
    [TypeId]: TypeId,
    instance: firestore,
  } as const);
  return admin;
};
