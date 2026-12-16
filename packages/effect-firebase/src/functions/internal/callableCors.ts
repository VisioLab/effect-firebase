/** @internal */
import { Array, type Effect, Predicate, Tuple } from "effect";
import { HttpMiddleware, type HttpServerRequest, type HttpServerResponse } from "effect/http";
import type * as CallableServer from "../CallableServer.ts";

/** @internal */
export type CorsOrigin = NonNullable<CallableServer.Options["cors"]>;

/** @internal */
export type Middleware = <E, R>(
  httpEffect: Effect.Effect<HttpServerResponse.HttpServerResponse, E, R>,
) => Effect.Effect<
  HttpServerResponse.HttpServerResponse,
  E,
  R | HttpServerRequest.HttpServerRequest
>;

const allows = (allowed: string | RegExp, origin: string) =>
  Predicate.isString(allowed) ? allowed === origin : allowed.test(origin);

const allowedOrigins = (
  origin: true | string | RegExp | ReadonlyArray<string | RegExp>,
): ReadonlyArray<string> | Predicate.Predicate<string> => {
  if (origin === true) return () => true;
  if (origin === "*") return [];
  if (Predicate.isString(origin)) return [origin];
  if (Predicate.isRegExp(origin)) return (requested) => origin.test(requested);
  if (Tuple.isTupleOf(origin, 1)) return allowedOrigins(origin[0]);
  return (requested) => Array.some(origin, (allowed) => allows(allowed, requested));
};

const withoutCors: Middleware = (httpEffect) => httpEffect;

/** @internal */
export const cors = (origin: CorsOrigin): Middleware =>
  origin === false || origin === ""
    ? withoutCors
    : HttpMiddleware.cors({ allowedOrigins: allowedOrigins(origin), allowedMethods: ["POST"] });
