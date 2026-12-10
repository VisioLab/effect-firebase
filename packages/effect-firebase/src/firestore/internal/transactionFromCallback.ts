import { Cause, Effect, Exit, Function, Option } from "effect";
import type * as Firestore from "../Firestore.ts";
import { FirestoreError } from "./firestoreError.ts";

/**
 * What the callback throws when the body fails with anything but a
 * `FirestoreError` that carries its backend's cause.
 *
 * It carries no `code` on purpose: an SDK decides whether to retry by the code
 * of what it caught, and a body's own error that happens to carry one would
 * otherwise be retried as if Firestore had raised it.
 */
class BodyFailed {
  readonly cause: Cause.Cause<unknown>;
  constructor(cause: Cause.Cause<unknown>) {
    this.cause = cause;
  }
}

/**
 * What the callback throws for a body that failed with `cause`.
 *
 * A `FirestoreError` goes back as the SDK's own error behind it, so the SDK
 * decides by its own rules whether to retry it - a read answered with ABORTED
 * under contention, or an outage that passes - rather than by a copy of them
 * kept here. Anything else goes back as {@link BodyFailed}, which it never
 * retries.
 */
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

/** Runs `body` in a transaction through `options.run`, once per attempt. */
const runOver = <T, Operations extends Firestore.TransactionOperations, A, E>(
  options: Pick<
    Firestore.TransactionFromCallbackOptions<T, Operations>,
    "run" | "operations" | "onError"
  >,
  body: (operations: Operations) => Effect.Effect<A, E>,
  hookOptions: Firestore.TransactionHookOptions,
): Effect.Effect<A, E | FirestoreError> =>
  Effect.callback<A, E | FirestoreError>((resume, signal) => {
    // The last thing the body failed with, and what was thrown for it, so
    // that a failure the SDK hands back without retrying it comes back as
    // the body's own rather than wrapped.
    let failure: { readonly thrown: unknown; readonly cause: Cause.Cause<unknown> } | undefined;
    const callback = async (transaction: unknown): Promise<A> => {
      // The body has everything it needs provided, so it runs on a runtime
      // of its own here, inside the SDK's callback. `run` hands this the
      // SDK's transaction, which `operations` is typed by: `run`'s callback
      // is not, so that `T` is inferred from `operations` alone.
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
    // Interrupting the fiber aborts `signal`, which interrupts the body and
    // makes the callback reject, and so makes the SDK roll back - which is
    // waited for, so that nothing of the transaction is left running.
    return Effect.promise(() => running.then(Function.constVoid, Function.constVoid));
  });
