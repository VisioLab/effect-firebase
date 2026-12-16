/** @internal */
import { Array, type Effect, Predicate } from "effect";
import { HttpMiddleware, type HttpServerRequest, type HttpServerResponse } from "effect/http";

/** @internal */
export type CorsOrigin = boolean | string | RegExp | ReadonlyArray<string | RegExp>;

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
  origin: true | string | RegExp | Array.NonEmptyReadonlyArray<string | RegExp>,
): ReadonlyArray<string> | Predicate.Predicate<string> => {
  if (origin === true) return () => true;
  if (origin === "*") return [];
  if (Predicate.isString(origin)) return [origin];
  if (Predicate.isRegExp(origin)) return (requested) => origin.test(requested);
  if (origin.length === 1) return allowedOrigins(Array.headNonEmpty(origin));
  return (requested) => Array.some(origin, (allowed) => allows(allowed, requested));
};

const withoutCors: Middleware = (httpEffect) => httpEffect;

/** @internal */
export const cors = (origin: CorsOrigin): Middleware => {
  if (origin === false || origin === "") return withoutCors;
  if (Predicate.isString(origin) || Predicate.isBoolean(origin) || Predicate.isRegExp(origin)) {
    return HttpMiddleware.cors({
      allowedOrigins: allowedOrigins(origin),
      allowedMethods: ["POST"],
    });
  }
  return Array.isReadonlyArrayNonEmpty(origin)
    ? HttpMiddleware.cors({ allowedOrigins: allowedOrigins(origin), allowedMethods: ["POST"] })
    : withoutCors;
};
