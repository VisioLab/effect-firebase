/**
 * Errors of Callables: Firebase's error codes, and built-in errors that carry
 * them.
 *
 * @stability unstable
 * @since 0.3.0
 */
import { Schema } from "effect";

/**
 * Firebase's error codes, as `firebase-functions` and the client SDK name
 * them, without `ok`.
 *
 * @stability unstable
 * @category schemas
 * @since 0.3.0
 */
export const ErrorCode = Schema.Literals([
  "cancelled",
  "unknown",
  "invalid-argument",
  "deadline-exceeded",
  "not-found",
  "already-exists",
  "permission-denied",
  "resource-exhausted",
  "failed-precondition",
  "aborted",
  "out-of-range",
  "unimplemented",
  "internal",
  "unavailable",
  "data-loss",
  "unauthenticated",
]);

/**
 * One of Firebase's error codes, such as `not-found`.
 *
 * @stability unstable
 * @category models
 * @since 0.3.0
 */
export type ErrorCode = typeof ErrorCode.Type;

declare module "effect/Schema" {
  namespace Annotations {
    interface Annotations {
      /**
       * The Firebase error code a Callable answers with when it fails with
       * this error. Set it with `CallableError.errorCode` or in a
       * `TaggedError`'s annotations.
       */
      readonly callableErrorCode?: ErrorCode | undefined;
    }
  }
}

/**
 * The resource the call asks for doesn't exist. Its code is `not-found`.
 *
 * @example Failing with a built-in error
 * ```ts
 * import { Effect, Schema } from "effect";
 * import { Rpc, RpcGroup } from "effect/rpc";
 * import { CallableError } from "@visiolab/effect-firebase/functions";
 *
 * const Users = RpcGroup.make(
 *   Rpc.make("get", {
 *     payload: { id: Schema.String },
 *     success: Schema.String,
 *     error: CallableError.NotFound,
 *   }),
 * ).prefix("users-");
 *
 * const UsersLive = Users.toLayer({
 *   "users-get": ({ id }) => Effect.fail(new CallableError.NotFound({ message: `No user ${id}` })),
 * });
 * ```
 *
 * @stability unstable
 * @category built-in errors
 * @since 0.3.0
 */
export class NotFound extends Schema.TaggedError<NotFound, { readonly brand: unique symbol }>()(
  "NotFound",
  { message: Schema.optional(Schema.String) },
  { callableErrorCode: "not-found" },
) {}

/**
 * The caller may not do what the call asks. Its code is `permission-denied`.
 *
 * @see {@link Unauthenticated} for a caller who isn't signed in
 *
 * @stability unstable
 * @category built-in errors
 * @since 0.3.0
 */
export class PermissionDenied extends Schema.TaggedError<
  PermissionDenied,
  { readonly brand: unique symbol }
>()(
  "PermissionDenied",
  { message: Schema.optional(Schema.String) },
  { callableErrorCode: "permission-denied" },
) {}

/**
 * The caller isn't signed in. Its code is `unauthenticated`.
 *
 * @see {@link PermissionDenied} for a signed-in caller who may not do this
 *
 * @stability unstable
 * @category built-in errors
 * @since 0.3.0
 */
export class Unauthenticated extends Schema.TaggedError<
  Unauthenticated,
  { readonly brand: unique symbol }
>()(
  "Unauthenticated",
  { message: Schema.optional(Schema.String) },
  { callableErrorCode: "unauthenticated" },
) {}

/**
 * The Payload is well-formed but its values are wrong. Its code is
 * `invalid-argument`.
 *
 * **Details**
 *
 * A Payload that doesn't decode is answered with `invalid-argument` already,
 * without this error. Use it for checks the Payload's schema can't express.
 *
 * @see {@link FailedPrecondition} for a valid Payload the current state rejects
 *
 * @stability unstable
 * @category built-in errors
 * @since 0.3.0
 */
export class InvalidArgument extends Schema.TaggedError<
  InvalidArgument,
  { readonly brand: unique symbol }
>()(
  "InvalidArgument",
  { message: Schema.optional(Schema.String) },
  { callableErrorCode: "invalid-argument" },
) {}

/**
 * What the call would create exists already. Its code is `already-exists`.
 *
 * @stability unstable
 * @category built-in errors
 * @since 0.3.0
 */
export class AlreadyExists extends Schema.TaggedError<
  AlreadyExists,
  { readonly brand: unique symbol }
>()(
  "AlreadyExists",
  { message: Schema.optional(Schema.String) },
  { callableErrorCode: "already-exists" },
) {}

/**
 * The system isn't in the state the call needs. Its code is
 * `failed-precondition`.
 *
 * @see {@link InvalidArgument} for a Payload that is wrong whatever the state
 *
 * @stability unstable
 * @category built-in errors
 * @since 0.3.0
 */
export class FailedPrecondition extends Schema.TaggedError<
  FailedPrecondition,
  { readonly brand: unique symbol }
>()(
  "FailedPrecondition",
  { message: Schema.optional(Schema.String) },
  { callableErrorCode: "failed-precondition" },
) {}

/**
 * A quota or rate limit ran out. Its code is `resource-exhausted`.
 *
 * @stability unstable
 * @category built-in errors
 * @since 0.3.0
 */
export class ResourceExhausted extends Schema.TaggedError<
  ResourceExhausted,
  { readonly brand: unique symbol }
>()(
  "ResourceExhausted",
  { message: Schema.optional(Schema.String) },
  { callableErrorCode: "resource-exhausted" },
) {}

/**
 * The service can't answer right now, and the call may succeed if retried.
 * Its code is `unavailable`.
 *
 * @stability unstable
 * @category built-in errors
 * @since 0.3.0
 */
export class Unavailable extends Schema.TaggedError<
  Unavailable,
  { readonly brand: unique symbol }
>()(
  "Unavailable",
  { message: Schema.optional(Schema.String) },
  { callableErrorCode: "unavailable" },
) {}

/**
 * Gives an error schema the Firebase error code a Callable answers with when
 * it fails with that error.
 *
 * **When to use**
 *
 * Use to give a code to an error schema you don't own. For an error class of
 * your own, set `callableErrorCode` in its annotations instead, so every
 * Callable that declares it uses the same code.
 *
 * **Details**
 *
 * An error schema without a code is sent as `internal`. The code matters only
 * to native Firebase SDK clients: `CallableClient` decodes an error by its
 * `_tag`, whatever its code.
 *
 * @example Giving codes to error schemas
 * ```ts
 * import { Schema } from "effect";
 * import { Rpc } from "effect/rpc";
 * import { CallableError } from "@visiolab/effect-firebase/functions";
 *
 * class NameTaken extends Schema.TaggedError<NameTaken>()(
 *   "NameTaken",
 *   { name: Schema.String },
 *   { callableErrorCode: "already-exists" },
 * ) {}
 *
 * class Banned extends Schema.TaggedError<Banned>()("Banned", {}) {}
 *
 * const Register = Rpc.make("register", {
 *   payload: { name: Schema.String },
 *   error: Schema.Union([NameTaken, Banned.pipe(CallableError.errorCode("permission-denied"))]),
 * });
 * ```
 *
 * @stability unstable
 * @category errors
 * @since 0.3.0
 */
export const errorCode =
  (code: ErrorCode) =>
  <S extends Schema.Top>(self: S): S["Rebuild"] =>
    self.annotate({ callableErrorCode: code });
