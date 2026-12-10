/** @internal */
import {
  Array as Array_,
  Cause,
  Effect,
  Exit,
  type Layer,
  Option,
  Record,
  String,
  pipe,
} from "effect";
import { HttpServerRequest } from "effect/http";
import { Callable, CallableError } from "@visiolab/effect-firebase/functions";
import type { CallableRequest, FunctionGroup } from "@visiolab/effect-firebase/functions";
import * as Https from "firebase-functions/v2/https";
import * as Member from "./member.ts";
import * as Runtime from "./runtime.ts";

const internalError = () => new Https.HttpsError("internal", "INTERNAL");

const toHttpServerRequest = (raw: Https.Request): HttpServerRequest.HttpServerRequest => {
  const headers: Array<[string, string]> = [];
  for (const [name, value] of Record.toEntries(raw.headers)) {
    if (value === undefined) continue;
    headers.push([name, Array_.isArray(value) ? Array_.join(value, ", ") : value]);
  }
  const method = String.toUpperCase(raw.method);
  const bytes = raw.rawBody;
  const init: RequestInit =
    method === "GET" || method === "HEAD"
      ? { method, headers }
      : {
          method,
          headers,
          body: new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(bytes);
              controller.close();
            },
          }),
          duplex: "half",
        };
  return HttpServerRequest.fromWeb(
    new Request(`${raw.protocol}://${raw.get("host") ?? "localhost"}${raw.originalUrl}`, init),
  ).modify({ remoteAddress: Option.fromNullishOr(raw.ip) });
};

const toCallableRequest = (request: Https.CallableRequest): CallableRequest.CallableRequest => ({
  auth: request.auth,
  app: request.app,
  instanceIdToken: request.instanceIdToken,
  data: request.data,
  rawRequest: toHttpServerRequest(request.rawRequest),
});

const answerOf = <E>(cause: Cause.Cause<E>): Option.Option<CallableError.ResponseError> =>
  pipe(
    Array_.findFirst(cause.reasons, Cause.isFailReason),
    Option.flatMap(({ error }) =>
      error instanceof CallableError.CallableError && error.reason._tag === "ResponseError"
        ? Option.some(error.reason)
        : Option.none(),
    ),
  );

const logUnexpected =
  (message: string) =>
  <E>(cause: Cause.Cause<E>) =>
    Option.isSome(answerOf(cause)) || Cause.hasInterruptsOnly(cause)
      ? Effect.void
      : Effect.logError(message, cause);

const toHttpsError = (cause: Cause.Cause<unknown>, aborted: boolean) => {
  const answer = answerOf(cause);
  if (Option.isSome(answer))
    return new Https.HttpsError(answer.value.code, answer.value.message, answer.value.details);
  if (Cause.hasInterruptsOnly(cause)) {
    return aborted
      ? new Https.HttpsError("cancelled", "CANCELLED")
      : new Https.HttpsError("unavailable", "UNAVAILABLE");
  }
  return internalError();
};

type Serve = (
  request: CallableRequest.CallableRequest,
) => Effect.Effect<unknown, CallableError.CallableError>;

/** @internal */
export type Export = Https.CallableFunction<unknown, Promise<unknown>>;

/** @internal */
export const deploy = <R, E>(
  group: FunctionGroup.Any | undefined,
  callable: Callable.Any,
  live: Layer.Layer<R, E>,
  options: Https.CallableOptions = {},
): Export => {
  const deployment = Member.call(group, callable, Callable.deployment);
  const serve = Member.serve<Serve, R>(group, callable, Callable.serve);
  const run = Runtime.make(live, {
    span: `CallableFunction.${deployment.name}`,
    attributes: deployment.attributes,
    onBuildFailure: logUnexpected("The Layer of a Callable failed to build"),
  });
  return Https.onCall<unknown, Promise<unknown>>(options, async (request, response) => {
    const signal = response?.signal;
    const callRequest = toCallableRequest(request);
    const exit = await run(
      serve.pipe(
        Effect.flatMap((run) => run(callRequest)),
        Effect.onError(logUnexpected("A Callable failed")),
      ),
      signal,
    );
    if (Exit.isSuccess(exit)) return exit.value;
    throw toHttpsError(exit.cause, signal?.aborted === true);
  });
};
