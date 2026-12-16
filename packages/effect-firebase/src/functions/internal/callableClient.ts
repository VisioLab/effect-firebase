/** @internal */
import { Effect, Layer, Predicate } from "effect";
import { HttpBody, HttpClient, HttpClientError, HttpClientRequest } from "effect/http";
import { RpcClient, RpcClientError, RpcMessage } from "effect/rpc";
import * as Protocol from "./callableProtocol.ts";

const transportError = (error: HttpClientError.HttpClientError) =>
  new RpcClientError.RpcClientError({
    reason: HttpClientError.HttpClientErrorSchema.fromHttpClientError(error),
  });

const responseDefect = (message: string, cause: unknown) =>
  new RpcClientError.RpcClientError({
    reason: new RpcClientError.RpcClientDefect({ message, cause }),
  });

const toExit = (body: unknown): RpcMessage.ResponseExitEncoded["exit"] => {
  if (Predicate.hasProperty(body, "result")) {
    return { _tag: "Success", value: body.result };
  }
  const error = Predicate.hasProperty(body, "error") ? body.error : undefined;
  const status = Predicate.hasProperty(error, "status") ? String(error.status) : "INTERNAL";
  const message = Predicate.hasProperty(error, "message") ? String(error.message) : status;
  return {
    _tag: "Failure",
    cause: [{ _tag: "Die", defect: { name: "CallableError", message: `${status}: ${message}` } }],
  };
};

/** @internal */
export const layer = (
  baseUrl: string,
): Layer.Layer<RpcClient.Protocol, never, HttpClient.HttpClient> =>
  Layer.effect(RpcClient.Protocol)(
    Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient;
      return yield* RpcClient.Protocol.make((writeResponse) =>
        Effect.succeed({
          send: (clientId, request) => {
            if (request._tag !== "Request") return Effect.void;
            const post = HttpClientRequest.post(`${baseUrl}/${request.tag}`).pipe(
              HttpClientRequest.setHeaders(request.headers),
              HttpClientRequest.setBody(HttpBody.jsonUnsafe({ data: request.payload })),
            );
            return client.execute(post).pipe(
              Effect.flatMap((response) => response.json),
              Effect.mapError(transportError),
              Effect.flatMap((body) =>
                Predicate.hasProperty(body, "result") || Predicate.hasProperty(body, "error")
                  ? writeResponse(clientId, {
                      _tag: "Exit",
                      requestId: request.id,
                      exit: toExit(body),
                    })
                  : Effect.fail(
                      responseDefect("The Callable answered neither result nor error", body),
                    ),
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
