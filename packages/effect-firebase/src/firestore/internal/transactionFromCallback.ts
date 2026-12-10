import { Cause, Effect, Exit, Function, Option } from "effect";
import type * as Firestore from "../Firestore.ts";
import { FirestoreError } from "./firestoreError.ts";

class BodyFailed {
  readonly cause: Cause.Cause<unknown>;
  constructor(cause: Cause.Cause<unknown>) {
    this.cause = cause;
  }
}

const thrownFor = (cause: Cause.Cause<unknown>): unknown => {
  const error = Option.getOrUndefined(Cause.findErrorOption(cause));
  return error instanceof FirestoreError && error.cause !== undefined
    ? error.cause
    : new BodyFailed(cause);
};

/** @internal */
export const transactionFromCallback = <
  T,
  Operations extends Firestore.TransactionOperations,
  TransactionServices = never,
>(
  options: Firestore.TransactionFromCallbackOptions<T, Operations, TransactionServices>,
): Firestore.RunTransaction<Operations, TransactionServices> => ({
  run: (body, hookOptions) => runOver(options, body, hookOptions),
  context: options.context,
});

const runOver = <T, Operations extends Firestore.TransactionOperations, A, E>(
  options: Pick<
    Firestore.TransactionFromCallbackOptions<T, Operations>,
    "run" | "operations" | "onError"
  >,
  body: (operations: Operations) => Effect.Effect<A, E>,
  hookOptions: Firestore.TransactionHookOptions,
): Effect.Effect<A, E | FirestoreError> =>
  Effect.callback<A, E | FirestoreError>((resume, signal) => {
    let failure: { readonly thrown: unknown; readonly cause: Cause.Cause<unknown> } | undefined;
    const callback = async (transaction: unknown): Promise<A> => {
      const operations = options.operations(transaction as T);
      const exit = await Effect.runPromiseExit(body(operations), { signal });
      if (Exit.isSuccess(exit)) return exit.value;
      const thrown = thrownFor(exit.cause);
      failure = { thrown, cause: exit.cause };
      throw thrown;
    };
    let running: Promise<A>;
    try {
      running = options.run(callback, hookOptions);
    } catch (cause) {
      running = Promise.reject(cause);
    }
    running.then(
      (value) => resume(Effect.succeed(value)),
      (cause) =>
        resume(
          failure !== undefined && cause === failure.thrown
            ? Effect.failCause(failure.cause as Cause.Cause<E>)
            : Effect.fail(options.onError(cause)),
        ),
    );
    return Effect.promise(() => running.then(Function.constVoid, Function.constVoid));
  });
