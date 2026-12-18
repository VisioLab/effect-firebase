/** @internal */
import { Effect, Exit, Layer, Option, Predicate, Schema, type Scope } from "effect";
import { HttpBody, HttpClient, HttpClientError, HttpClientRequest } from "effect/http";
import { type Rpc, RpcClient, RpcClientError, RpcGroup, type RpcMessage } from "effect/rpc";
import * as Protocol from "./callableProtocol.ts";

type ExitEncoded = RpcMessage.ResponseExitEncoded["exit"];

const encodeExit = Schema.encodeSync(
  Protocol.codecFor(Schema.Exit(Schema.Unknown, Schema.Unknown, Schema.Defect())),
) as (exit: Exit.Exit<unknown, unknown>) => ExitEncoded;

const responseError = (code: string, message: string): ExitEncoded => {
  const defect = new Error(message, { cause: { code } });
  defect.name = "ResponseError";
  return encodeExit(Exit.die(defect));
};

const exitOfValue = (
  value: unknown,
  exitOf: (decoded: unknown) => Exit.Exit<unknown, unknown>,
): ExitEncoded =>
  Option.match(Protocol.unwrapNumbers(value), {
    onNone: () =>
      responseError("internal", "The answer holds a value that can't be decoded from JSON"),
    onSome: (decoded) => encodeExit(exitOf(decoded)),
  });

const exitOfError = (error: unknown): ExitEncoded => {
  if (Predicate.hasProperty(error, "details") && error.details !== undefined) {
    return exitOfValue(error.details, Exit.fail);
  }
  const code = Protocol.codeOfCanonicalStatus(
    Predicate.hasProperty(error, "status") ? error.status : undefined,
  );
  return responseError(
    code,
    Option.getOrElse(Protocol.stringMessage(error), () => code),
  );
};

const exitOfAnswer = (status: number, text: string): ExitEncoded => {
  const body = Protocol.parseJson(text);
  if (Predicate.hasProperty(body, "error")) return exitOfError(body.error);
  if (Predicate.hasProperty(body, "result")) return exitOfValue(body.result, Exit.succeed);
  return responseError(
    Protocol.codeOfHttpStatus(status),
    `The server answered ${status} with neither a result nor an error; check the Callable's URL`,
  );
};

const transportError = (error: HttpClientError.HttpClientError) =>
  new RpcClientError.RpcClientError({
    reason: HttpClientError.HttpClientErrorSchema.fromHttpClientError(error),
  });

const encodeError = (error: HttpBody.HttpBodyError) =>
  new RpcClientError.RpcClientError({
    reason: new RpcClientError.RpcClientDefect({
      message: "The Payload couldn't be sent as JSON",
      cause: error,
    }),
  });

/** @internal */
export const layer = (
  baseUrl: string,
): Layer.Layer<RpcClient.Protocol, never, HttpClient.HttpClient> =>
  Layer.effect(
    RpcClient.Protocol,
    Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient;
      return yield* RpcClient.Protocol.make((writeResponse) =>
        Effect.succeed({
          send: (clientId, request) => {
            if (!Predicate.isTagged(request, "Request")) return Effect.void;
            return HttpClientRequest.post(`${baseUrl}/${request.tag}`).pipe(
              HttpClientRequest.setHeaders(request.headers),
              HttpClientRequest.bodyJson({ data: request.payload }),
              Effect.mapError(encodeError),
              Effect.flatMap((post) =>
                client.execute(post).pipe(
                  Effect.flatMap((response) =>
                    Effect.map(response.text, (text) => exitOfAnswer(response.status, text)),
                  ),
                  Effect.mapError(transportError),
                ),
              ),
              Effect.flatMap((exit) =>
                writeResponse(clientId, { _tag: "Exit", requestId: request.id, exit }),
              ),
            );
          },
          supportsAck: false,
          supportsTransferables: false,
          codecFor: Protocol.codecFor,
        }),
      );
    }),
  );

/** @internal */
export type Handle<R extends Rpc.Any> = (
  payload: Rpc.PayloadConstructor<R>,
) => RpcClient.RpcClient.Result<R, RpcClientError.RpcClientError, false, false>;

/** @internal */
export const make: <R extends Rpc.Any>(
  callable: R,
) => Effect.Effect<Handle<R>, never, RpcClient.Protocol | Rpc.MiddlewareClient<R> | Scope.Scope> =
  Effect.fnUntraced(function* <R extends Rpc.Any>(callable: R) {
    const call = yield* RpcClient.make(RpcGroup.make(callable), { flatten: true });
    return ((payload: Rpc.PayloadConstructor<R>) =>
      call(callable._tag, payload as never)) as unknown as Handle<R>;
  });
