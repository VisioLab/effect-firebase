/** @internal */
import { Array, pipe, Predicate, Schema, SchemaAST, String as String_ } from "effect";
import { type Rpc, RpcSerialization } from "effect/rpc";
import type * as CallableError from "../CallableError.ts";

/** @internal */
export const errorMembers = (rpc: Rpc.AnyWithProps): ReadonlyArray<SchemaAST.AST> => {
  const flatten = (ast: SchemaAST.AST): ReadonlyArray<SchemaAST.AST> =>
    SchemaAST.isUnion(ast) ? Array.flatMap(ast.types, flatten) : [ast];
  return pipe(
    Array.fromIterable(rpc.middlewares),
    Array.map((middleware) => middleware.error.ast),
    Array.prepend(rpc.errorSchema.ast),
    Array.flatMap(flatten),
    Array.filter((ast) => !SchemaAST.isNever(ast)),
  );
};

/** @internal */
export const errorCode = (ast: SchemaAST.AST): CallableError.ErrorCode =>
  SchemaAST.resolve(ast)?.callableErrorCode ?? "internal";

/** @internal */
export const errorMessage = (details: unknown): string => {
  if (Predicate.hasProperty(details, "message") && Predicate.isString(details.message)) {
    return details.message;
  }
  return Predicate.hasProperty(details, "_tag") && Predicate.isString(details._tag)
    ? details._tag
    : "INTERNAL";
};

/** @internal */
export const httpStatus: Record<CallableError.ErrorCode, number> = {
  cancelled: 499,
  unknown: 500,
  "invalid-argument": 400,
  "deadline-exceeded": 504,
  "not-found": 404,
  "already-exists": 409,
  "permission-denied": 403,
  unauthenticated: 401,
  "resource-exhausted": 429,
  "failed-precondition": 400,
  aborted: 409,
  "out-of-range": 400,
  unimplemented: 501,
  internal: 500,
  unavailable: 503,
  "data-loss": 500,
};

/** @internal */
export const canonicalStatus = (code: CallableError.ErrorCode): string =>
  String_.toUpperCase(String_.replaceAll(code, "-", "_"));

/** @internal */
export interface ErrorBody {
  readonly status: string;
  readonly message: string;
  readonly details?: unknown;
}

/** @internal */
export type ResponseBody = { readonly result: unknown } | { readonly error: ErrorBody };

/** @internal */
export const errorBody = (code: CallableError.ErrorCode, message: string): ResponseBody => ({
  error: { status: canonicalStatus(code), message },
});

/** @internal */
export const codecFor = Schema.toCodecJson as RpcSerialization.CodecFor;

const textDecoder = new TextDecoder();

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

/** @internal */
export const hasData = (body: unknown): body is { readonly data: unknown } =>
  Predicate.hasProperty(body, "data");

/** @internal */
export const serialization = RpcSerialization.RpcSerialization.of({
  contentType: "application/json",
  includesFraming: false,
  supportsControlMessages: false,
  codecFor,
  makeUnsafe: () => ({
    decode: (data) => [
      {
        _tag: "Request",
        id: 0,
        tag: "",
        payload: parseJson(typeof data === "string" ? data : textDecoder.decode(data)),
        headers: [],
      },
    ],
    encode: (responses) => JSON.stringify(Array.isArray(responses) ? responses[0] : responses),
  }),
});
