import { Cause, Effect, Queue, Result, Stream } from "effect";
import type * as Firestore from "../Firestore.ts";
import type { FirestoreError } from "./firestoreError.ts";

/** @internal */
export const streamFromListener = <S, A>(
  options: Firestore.StreamFromListenerOptions<S, A>,
): Stream.Stream<A, FirestoreError> =>
  Stream.callback<A, FirestoreError>(
    (queue) =>
      Effect.acquireRelease(
        Effect.sync(() =>
          options.subscribe(
            (snapshot) => {
              const element = options.map(snapshot);
              if (Result.isSuccess(element)) Queue.offerUnsafe(queue, element.success);
              else Queue.failCauseUnsafe(queue, Cause.fail(element.failure));
            },
            (error) => Queue.failCauseUnsafe(queue, Cause.fail(options.onError(error))),
          ),
        ),
        (unsubscribe) => Effect.sync(unsubscribe),
      ),
    { bufferSize: 1, strategy: "sliding" },
  );
