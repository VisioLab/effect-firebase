/** @internal */
import {
  Array,
  Option,
  pipe,
  Predicate,
  Record as Record_,
  Schema,
  SchemaAST,
  String as String_,
} from "effect";
import { type Rpc, RpcSerialization } from "effect/rpc";
import type * as CallableError from "../CallableError.ts";

/** @internal */
/** @internal */
export interface ErrorMember {
  readonly ast: SchemaAST.AST;
  readonly code: CallableError.ErrorCode;
}

const annotatedCode = (ast: SchemaAST.AST): Option.Option<CallableError.ErrorCode> =>
  Option.fromUndefinedOr(SchemaAST.resolve(ast)?.callableErrorCode);

const membersOf = (
  ast: SchemaAST.AST,
  unionCode: Option.Option<CallableError.ErrorCode>,
): ReadonlyArray<ErrorMember> => {
  const code = Option.orElse(annotatedCode(ast), () => unionCode);
  return SchemaAST.isUnion(ast)
    ? Array.flatMap(ast.types, (member) => membersOf(member, code))
    : [{ ast, code: Option.getOrElse(code, (): CallableError.ErrorCode => "internal") }];
};

/** @internal */
export const errorMembers = (rpc: Rpc.AnyWithProps): ReadonlyArray<ErrorMember> =>
  pipe(
    Array.fromIterable(rpc.middlewares),
    Array.map((middleware) => middleware.error.ast),
    Array.prepend(rpc.errorSchema.ast),
    Array.flatMap((ast) => membersOf(ast, Option.none())),
    Array.filter(({ ast }) => !SchemaAST.isNever(ast)),
  );

/** @internal */
export const stringMessage = (value: unknown): Option.Option<string> =>
  Predicate.hasProperty(value, "message") && Predicate.isString(value.message)
    ? Option.some(value.message)
    : Option.none();

/** @internal */
export const errorMessage = (details: unknown): string =>
  Option.getOrElse(stringMessage(details), () =>
    Predicate.hasProperty(details, "_tag") && Predicate.isString(details._tag)
      ? details._tag
      : "INTERNAL",
  );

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
export const codeOfCanonicalStatus = (status: unknown): CallableError.ErrorCode =>
  Option.getOrElse(
    Array.findFirst(Record_.keys(httpStatus), (code) => canonicalStatus(code) === status),
    (): CallableError.ErrorCode => "unknown",
  );

const codesOfHttpStatus: Record<string, CallableError.ErrorCode> = {
  400: "invalid-argument",
  401: "unauthenticated",
  403: "permission-denied",
  404: "not-found",
  409: "aborted",
  429: "resource-exhausted",
  499: "cancelled",
  500: "internal",
  501: "unimplemented",
  503: "unavailable",
  504: "deadline-exceeded",
};

/** @internal */
export const codeOfHttpStatus = (status: number): CallableError.ErrorCode =>
  status >= 200 && status < 300
    ? "internal"
    : Option.getOrElse(
        Record_.get(codesOfHttpStatus, String(status)),
        (): CallableError.ErrorCode => "unknown",
      );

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

/** @internal */
export const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

/** @internal */
export const isEnvelope = (body: unknown): body is { readonly data: unknown } =>
  Predicate.isObject(body) &&
  body["data"] !== undefined &&
  Array.every(Record_.keys(body), (key) => key === "data");

/** @internal */
export const isJsonContentType = (header: string | undefined): boolean =>
  pipe(header ?? "", String_.toLowerCase, String_.split(";"), Array.headNonEmpty, String_.trim) ===
  "application/json";

const numberTypes: ReadonlyArray<string> = [
  "type.googleapis.com/google.protobuf.Int64Value",
  "type.googleapis.com/google.protobuf.UInt64Value",
];

/** @internal */
export const unwrapNumbers = (data: unknown): Option.Option<unknown> => {
  if (Array.isArray(data)) return Option.all(Array.map(data, unwrapNumbers));
  if (!Predicate.isObject(data)) return Option.some(data);
  const type = data["@type"];
  if (Predicate.isTruthy(type)) {
    if (!Array.contains(numberTypes, type)) return Option.none();
    const value = Number.parseFloat(String(data["value"]));
    return Number.isNaN(value) ? Option.none() : Option.some(value);
  }
  return Option.all(Record_.map(data, unwrapNumbers));
};

/** @internal */
export const contentType = "application/json; charset=utf-8";

/** @internal */
export const serialization = RpcSerialization.RpcSerialization.of({
  contentType,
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
    encode: (responses) =>
      JSON.stringify(
        Array.isArray(responses) ? Option.getOrUndefined(Array.head(responses)) : responses,
      ),
  }),
});
