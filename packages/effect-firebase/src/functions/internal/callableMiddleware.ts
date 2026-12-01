/** @internal */
import { Array, Context, type Effect, type Schema } from "effect";
import type { unhandled } from "effect/Types";

/** @internal */
export const TypeId = "~@visiolab/effect-firebase/functions/CallableMiddleware";

/**
 * A middleware's key as the chain reads it, with its types erased.
 *
 * @internal
 */
export interface Key extends Context.Key<never, Implementation> {
  readonly [TypeId]: typeof TypeId;
  readonly error: ReadonlySet<Schema.Top>;
}

/**
 * A middleware's implementation as the chain runs it. It may catch what
 * `effect` fails with, and fail with errors of its own, which the chain
 * doesn't know the types of.
 *
 * @internal
 */
export type Implementation = <E>(
  effect: Effect.Effect<unknown, E>,
  options: { readonly callable: unknown },
) => Effect.Effect<unknown, E | unhandled>;

/**
 * The middleware attached to a Callable, as a union, from its phantom
 * `~Middleware` field.
 *
 * @internal
 */
export type Attached<X> = X extends { readonly "~Middleware": infer M } ? M : never;

/**
 * What the middleware attached to a Callable still requires, from its phantom
 * `~MiddlewareServices` field.
 *
 * @internal
 */
export type AttachedServices<X> = X extends { readonly "~MiddlewareServices": infer R } ? R : never;

/**
 * Builds the class behind `CallableMiddleware.Service`. Its public type is
 * phantom-typed by the caller, so it is only asserted as `S` here.
 *
 * @internal
 */
export const Service = <S>(
  id: string,
  options?: { readonly error?: Schema.Top | ReadonlyArray<Schema.Top> | undefined },
): S => {
  class Service extends Context.Service<Service, Implementation>()(id) {}
  const error = options?.error;
  return Object.assign(Service, {
    [TypeId]: TypeId,
    error: new Set(error === undefined ? [] : Array.ensure(error)),
  }) as unknown as S;
};
