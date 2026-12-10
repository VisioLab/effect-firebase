import {
  Array as Array_,
  Effect,
  Option,
  Predicate,
  Record as Record_,
  Schema,
  SchemaAST,
  SchemaGetter,
  SchemaIssue,
  Result,
  SchemaParser,
  String as String_,
  Tuple,
  pipe,
} from "effect";
import { VariantSchema } from "effect/schema";
import type * as FirestoreModel from "../FirestoreModel.ts";
import type * as FirestoreSchema from "../FirestoreSchema.ts";
import * as fieldValue from "./fieldValue.ts";
import * as firestoreSchema from "./firestoreSchema.ts";
import * as firestoreValue from "./firestoreValue.ts";
import * as firestoreValueWalk from "./firestoreValueWalk.ts";
import * as patch from "./patch.ts";

const Variants = VariantSchema.make({
  variants: ["read", "create", "update"],
  defaultVariant: "read",
});

/** @internal */
export const Field = Variants.Field;

/** @internal */
export const FieldOnly = Variants.FieldOnly;

/** @internal */
export const FieldExcept = Variants.FieldExcept;

/** @internal */
export const Struct = Variants.Struct;

/** @internal */
export const fieldEvolve = Variants.fieldEvolve;

/** @internal */
export const extract = Variants.extract;

/** @internal */
export const UnionTypeId = "~@visiolab/effect-firebase/firestore/FirestoreModel/Union";

const FieldTypeId = "~effect/schema/VariantSchema/Field";

type AnyStruct = VariantSchema.Struct<VariantSchema.Struct.Fields>;

type Members = ReadonlyArray<AnyStruct>;

/** @internal */
export const fields = <A extends VariantSchema.Struct<any>>(
  self: A,
): A[typeof VariantSchema.TypeId] => VariantSchema.fields(self);

/** @internal */
export const RecordTypeId = "~@visiolab/effect-firebase/firestore/FirestoreModel/Record";

interface Shape {
  readonly fields: { readonly [key: string]: Shape };
  readonly rest: { readonly value: Shape | undefined } | undefined;
}

interface Rest<A> {
  readonly key: Schema.Top;
  readonly value: A;
}

type Path = ReadonlyArray<string | Schema.Top>;

interface Paths {
  readonly known: Record<string, Schema.Top>;
  readonly patterns: Map<string, Schema.Top>;
}

const emptyPaths = (): Paths => ({ known: {}, patterns: new Map() });

const assertFieldName = (key: string): void => {
  if (pipe(key, String_.includes("."))) {
    throw new Error(`Invalid Firestore field name "${key}": it must not contain "."`);
  }
};

const unaddressable = (key: string): string | undefined =>
  key === ""
    ? "must not be empty"
    : pipe(key, String_.includes("."))
      ? 'must not contain "."'
      : undefined;

const Segment = Schema.String.check(Schema.isPattern(/^[^.]+$/));

const where = (path: Path): string =>
  pipe(
    path,
    Array_.map((segment) => (Schema.isSchema(segment) ? "*" : segment)),
    Array_.join("."),
  );

const template = <A>(path: Path, key: (schema: Schema.Top, i: number) => A): Array<string | A> => {
  const parts: Array<string | A> = [];
  let literal = "";
  Array_.forEach(path, (segment, i) => {
    if (i > 0) {
      literal += ".";
    }
    if (Schema.isSchema(segment)) {
      if (literal !== "") {
        parts.push(literal);
      }
      parts.push(key(segment, i));
      literal = "";
    } else {
      literal += segment;
    }
  });
  if (literal !== "") {
    parts.push(literal);
  }
  return parts;
};

const PathKey = (path: Path): Schema.Top => {
  const encoded = template(path, (key, i) =>
    Schema.String.check(
      Schema.makeFilter((segment: string) => {
        const reason = unaddressable(segment);
        return reason === undefined
          ? undefined
          : `Invalid Firestore field name "${segment}" in "${where(path.slice(0, i))}": it ${reason}`;
      }),
    ).pipe(Schema.decodeTo(key as Schema.Codec<unknown, string>)),
  );
  const decoded = template(path, (key) => (recordKeys(key).rest ? Segment : Schema.toType(key)));
  const parser = Schema.TemplateLiteralParser(encoded as any) as unknown as Schema.Codec<
    ReadonlyArray<unknown>,
    string
  >;
  return parser.pipe(
    Schema.decodeTo(Schema.TemplateLiteral(decoded as any) as Schema.Codec<string, string>, {
      decode: SchemaGetter.transform((parts) => pipe(parts, Array_.map(String), Array_.join(""))),
      encode: SchemaGetter.transform((key) => {
        const segments = String_.split(key, ".");
        return template(path, (_, i) => segments[i]);
      }),
    }),
  );
};

const addPath = (paths: Paths, path: Path, schema: Schema.Top): void => {
  if (Array_.every(path, Predicate.isString)) {
    paths.known[Array_.join(path, ".")] = Schema.optionalKey(schema);
  } else if (!paths.patterns.has(where(path))) {
    paths.patterns.set(
      where(path),
      Schema.Record(PathKey(path) as Schema.Record.Key, withoutOptionalKey(schema)),
    );
  }
};

const schemaAt = (
  schemas: unknown,
  variant: "read" | "create" | "update",
): Schema.Top | undefined => {
  if (!Predicate.hasProperty(schemas, variant)) {
    return undefined;
  }
  const schema = schemas[variant];
  return Schema.isSchema(schema) ? schema : undefined;
};

const variantSchema = (
  field: unknown,
  variant: "read" | "create" | "update",
): Schema.Top | undefined =>
  VariantSchema.isStruct(field)
    ? (extract(field, variant) as Schema.Top)
    : VariantSchema.isField(field)
      ? schemaAt(field.schemas, variant)
      : (field as Schema.Top);

const updateSchema = (field: unknown): Schema.Top | undefined =>
  VariantSchema.isStruct(field) ? undefined : variantSchema(field, "update");

const replaceContext = (
  SchemaAST as unknown as {
    readonly replaceContext: <A extends SchemaAST.AST>(ast: A, context: SchemaAST.Context) => A;
  }
).replaceContext;

const withoutConstructorDefault = (schema: Schema.Top): Schema.Top => {
  const context = schema.ast.context;
  if (context?.constructorDefault === undefined) {
    return schema;
  }
  return Schema.make(
    replaceContext(
      schema.ast,
      new SchemaAST.Context(context.isOptional, context.isMutable, undefined, context.annotations),
    ),
  );
};

const withoutOptionalKey = (schema: Schema.Top): Schema.Top => {
  const context = schema.ast.context;
  if (context?.isOptional !== true) {
    return schema;
  }
  return Schema.make(
    replaceContext(
      schema.ast,
      new SchemaAST.Context(
        false,
        context.isMutable,
        context.constructorDefault,
        context.annotations,
      ),
    ),
  );
};

const recordKeys = (key: Schema.Top): { readonly known: Array<string>; readonly rest: boolean } => {
  const ast = Schema.Record(key as Schema.Record.Key, Schema.Unknown).ast;
  const known = Array_.map(ast.propertySignatures, ({ name }) => {
    if (typeof name === "symbol") {
      throw new Error(`Invalid Firestore field name ${String(name)}: it must be a string`);
    }
    const segment = String(name);
    const reason = unaddressable(segment);
    if (reason !== undefined) {
      throw new Error(`Invalid Firestore field name "${segment}": it ${reason}`);
    }
    return segment;
  });
  const rest = ast.indexSignatures.length > 0;
  if (rest && known.length > 0) {
    throw new Error(
      `Invalid Record key: it names ${pipe(
        known,
        Array_.map((k) => `"${k}"`),
        Array_.join(", "),
      )} besides keys only the data names, which an update cannot tell apart`,
    );
  }
  return { known, rest };
};

interface Node {
  readonly fields: VariantSchema.Struct.Fields;
  readonly members?: Members | undefined;
  readonly key: Schema.Top | undefined;
  readonly rest: Rest<unknown> | undefined;
  readonly create: () => Schema.Top | undefined;
  readonly optional: boolean;
  readonly writable: boolean;
}

const recordNode = (
  key: Schema.Top,
  value: unknown,
  create: () => Schema.Top | undefined,
  optional: boolean,
): Node => {
  const keys = recordKeys(key);
  return {
    fields: pipe(
      keys.known,
      Array_.map((k) => Tuple.make(k, value)),
      Record_.fromEntries,
    ) as VariantSchema.Struct.Fields,
    key: keys.rest ? undefined : key,
    rest: keys.rest ? { key, value } : undefined,
    create,
    optional,
    writable: nodeOf(value)?.writable ?? updateSchema(value) !== undefined,
  };
};

const isOptional = (field: unknown): field is { readonly field: unknown } =>
  Predicate.hasProperty(field, "~optionality") && field["~optionality"] === "optional";

const nodeOf = (field: unknown, optional = false): Node | undefined => {
  if (isOptional(field)) {
    return nodeOf(field.field, true);
  }
  if (Predicate.hasProperty(field, UnionTypeId)) {
    return unionNode(field[UnionTypeId] as Members, optional);
  }
  if (Predicate.hasProperty(field, RecordTypeId)) {
    const { key, value } = field[RecordTypeId] as Rest<unknown>;
    return recordNode(key, value, () => variantSchema(field, "create"), optional);
  }
  if (VariantSchema.isStruct(field)) {
    return {
      fields: VariantSchema.fields<AnyStruct>(field),
      key: undefined,
      rest: undefined,
      create: () => extract(field, "create") as Schema.Top,
      optional,
      writable: true,
    };
  }
  return undefined;
};

const isReplaceable = (fields: VariantSchema.Struct.Fields): boolean =>
  pipe(
    Record_.values(fields),
    Array_.every((field) => {
      const node = nodeOf(field);
      return node === undefined
        ? variantSchema(field, "create") !== undefined && updateSchema(field) !== undefined
        : isNodeReplaceable(node);
    }),
  );

const isNodeReplaceable = (node: Node): boolean =>
  node.members !== undefined
    ? Array_.every(node.members, isMemberReplaceable)
    : isReplaceable(node.fields) &&
      (node.rest === undefined ||
        isReplaceable({ _: node.rest.value } as VariantSchema.Struct.Fields));

const isMemberReplaceable = (member: AnyStruct): boolean => isReplaceable(fields(member));

const unionCreate = (members: Members): Schema.Top =>
  Schema.Union(Array_.map(members, (member) => extract(member, "create") as Schema.Top));

const unionNode = (members: Members, optional: boolean): Node => ({
  fields: {},
  members,
  key: undefined,
  rest: undefined,
  create: () => unionCreate(members),
  optional,
  writable:
    optional ||
    Array_.some(members, isMemberReplaceable) ||
    hasSharedField(Array_.map(members, fields)),
});

const ReplaceSchema = (creates: ReadonlyArray<Schema.Top>): Schema.Top =>
  Schema.declareConstructor<any, any>()(
    creates,
    (creates) => (input, ast, options) => {
      if (!patch.isReplace(input)) {
        return Effect.fail(new SchemaIssue.InvalidType(ast, input, options));
      }
      return Effect.forEach(creates, (create) => create.makeEffect(input.value, options)).pipe(
        Effect.mapBothEager({
          onSuccess: ([made]) => patch.replace(made),
          onFailure: (issue) => new SchemaIssue.Pointer(["value"], issue),
        }),
      );
    },
    { expected: "a struct written whole" },
  );

const StructPatchSchema = (fields: Schema.Top): Schema.Top =>
  Schema.declareConstructor<any, any>()(
    [fields],
    ([fields]) =>
      (input, ast, options) =>
        patch.isReplace(input) || fieldValue.isDeleteField(input)
          ? Effect.fail(new SchemaIssue.InvalidType(ast, input, options))
          : SchemaParser.decodeUnknownEffect(fields)(input, options),
    { expected: "a patch of a struct" },
  );

const build = (
  fields: VariantSchema.Struct.Fields,
  path: Path,
  paths: Paths,
  mode: FirestoreModel.UpdateMode,
  recordKey?: Schema.Top,
): { readonly patch: Schema.Top; readonly shape: Shape } => {
  const schemas: Record<string, Schema.Top> = {};
  const shapes: Record<string, Shape> = {};
  for (const key of Record_.keys(fields)) {
    assertFieldName(key);
    const field = fields[key];
    const at = Array_.append(path, recordKey ?? key);
    const node = nodeOf(field);
    if (node !== undefined) {
      if (node.writable) {
        const built = buildNode(node, at, paths, mode);
        schemas[key] = Schema.optionalKey(built.schema);
        shapes[key] = built.shape;
      }
    } else {
      const update = updateSchema(field);
      if (update !== undefined) {
        const schema = withoutConstructorDefault(update);
        schemas[key] = Schema.optionalKey(schema);
        addPath(paths, at, schema);
      }
    }
  }
  return { patch: Schema.Struct(schemas), shape: { fields: shapes, rest: undefined } };
};

const buildNode = (
  node: Node,
  path: Path,
  paths: Paths,
  mode: FirestoreModel.UpdateMode,
): { readonly schema: Schema.Top; readonly shape: Shape } => {
  if (node.members !== undefined) {
    return buildUnion(node, node.members, path, paths, mode);
  }
  const inner =
    node.rest === undefined
      ? build(node.fields, path, paths, mode, node.key)
      : buildRest(node.rest, path, paths, mode);
  const create = isNodeReplaceable(node) ? node.create() : undefined;
  const takes: Array<Schema.Top> = [];
  if (!node.optional || mode === "unchecked" || node.rest !== undefined) {
    takes.push(StructPatchSchema(inner.patch));
  }
  if (create !== undefined) {
    takes.push(ReplaceSchema([create]));
  }
  if (node.optional) {
    takes.push(firestoreSchema.DeleteField);
  }
  const written = node.optional
    ? create === undefined
      ? firestoreSchema.DeleteField
      : firestoreSchema.DeleteFieldOr(create)
    : create;
  if (written !== undefined) {
    addPath(paths, path, written);
  }
  return {
    schema: Tuple.isTupleOf(takes, 1) ? takes[0] : Schema.Union(takes),
    shape: inner.shape,
  };
};

const buildUnion = (
  node: Node,
  members: Members,
  path: Path,
  paths: Paths,
  mode: FirestoreModel.UpdateMode,
): { readonly schema: Schema.Top; readonly shape: Shape } => {
  const replaceable = Array_.filter(members, isMemberReplaceable);
  const create = replaceable.length === 0 ? undefined : unionCreate(replaceable);
  const shared = buildShared(Array_.map(members, fields), path, paths, mode);
  const takes: Array<Schema.Top> = [];
  if (shared.keys.length > 0 && (!node.optional || mode === "unchecked")) {
    takes.push(shared.patch);
  }
  if (create !== undefined) {
    takes.push(ReplaceSchema([create]));
  }
  if (node.optional) {
    takes.push(firestoreSchema.DeleteField);
  }
  const written = node.optional
    ? create === undefined
      ? firestoreSchema.DeleteField
      : firestoreSchema.DeleteFieldOr(create)
    : create;
  if (written !== undefined) {
    addPath(paths, path, written);
  }
  return {
    schema: Tuple.isTupleOf(takes, 1) ? takes[0] : Schema.Union(takes),
    shape: shared.shape,
  };
};

const unwrap = (field: unknown): unknown => (isOptional(field) ? field.field : field);

const constituents = (ast: SchemaAST.AST): ReadonlyArray<SchemaAST.AST> =>
  SchemaAST.isUnion(ast) ? Array_.flatMap(ast.types, constituents) : [ast];

const declarationId = (ast: SchemaAST.Declaration): unknown =>
  (ast.annotations?.representation as { readonly id?: unknown } | undefined)?.id;

const keywordOf = (literal: unknown): string =>
  typeof literal === "string"
    ? "String"
    : typeof literal === "number"
      ? "Number"
      : typeof literal === "boolean"
        ? "Boolean"
        : "BigInt";

const isSubtype = (a: SchemaAST.AST, b: SchemaAST.AST): boolean => {
  if (SchemaAST.isUnion(a)) {
    return Array_.every(a.types, (type) => isSubtype(type, b));
  }
  if (SchemaAST.isUnion(b)) {
    return Array_.some(b.types, (type) => isSubtype(a, type));
  }
  if (SchemaAST.isAny(b) || SchemaAST.isUnknown(b) || SchemaAST.isNever(a) || SchemaAST.isAny(a)) {
    return true;
  }
  if (SchemaAST.isSuspend(a) || SchemaAST.isSuspend(b)) {
    return true;
  }
  if (SchemaAST.isLiteral(a)) {
    return SchemaAST.isLiteral(b)
      ? a.literal === b.literal
      : SchemaAST.isEnum(b)
        ? Array_.some(b.enums, ([, value]) => value === a.literal)
        : SchemaAST.isTemplateLiteral(b)
          ? typeof a.literal === "string"
          : b._tag === keywordOf(a.literal);
  }
  if (SchemaAST.isEnum(a)) {
    return Array_.every(a.enums, ([, value]) => isSubtype(new SchemaAST.Literal(value), b));
  }
  if (SchemaAST.isTemplateLiteral(a)) {
    return SchemaAST.isString(b) || SchemaAST.isTemplateLiteral(b);
  }
  if (SchemaAST.isUniqueSymbol(a)) {
    return SchemaAST.isSymbol(b) || (SchemaAST.isUniqueSymbol(b) && a.symbol === b.symbol);
  }
  if (SchemaAST.isUndefined(a) && SchemaAST.isVoid(b)) {
    return true;
  }
  if (SchemaAST.isObjectKeyword(b)) {
    return (
      SchemaAST.isObjectKeyword(a) ||
      SchemaAST.isObjects(a) ||
      SchemaAST.isArrays(a) ||
      SchemaAST.isDeclaration(a)
    );
  }
  if (SchemaAST.isDeclaration(a)) {
    if (SchemaAST.isDeclaration(b)) {
      const [ida, idb] = [declarationId(a), declarationId(b)];
      return (
        a === b ||
        ida === undefined ||
        idb === undefined ||
        (ida === idb &&
          a.typeParameters.length === b.typeParameters.length &&
          pipe(
            Array_.zip(a.typeParameters, b.typeParameters),
            Array_.every(([p, q]) => isSubtype(p, q)),
          ))
      );
    }
    return SchemaAST.isObjects(b);
  }
  if (SchemaAST.isObjects(a)) {
    if (SchemaAST.isDeclaration(b)) {
      return declarationId(b) === undefined;
    }
    if (!SchemaAST.isObjects(b)) {
      return false;
    }
    const own = new Map(Array_.map(a.propertySignatures, (p) => Tuple.make(p.name, p.type)));
    return (
      Array_.every(b.propertySignatures, (p) => {
        const type = own.get(p.name);
        return type === undefined
          ? SchemaAST.isOptional(p.type)
          : (SchemaAST.isOptional(p.type) || !SchemaAST.isOptional(type)) &&
              isSubtype(type, p.type);
      }) &&
      Array_.every(b.indexSignatures, (index) =>
        pipe(
          Array_.appendAll(a.propertySignatures, a.indexSignatures),
          Array_.every((p) => isSubtype(p.type, index.type)),
        ),
      )
    );
  }
  if (SchemaAST.isArrays(a)) {
    if (!SchemaAST.isArrays(b)) {
      return false;
    }
    if (b.elements.length === 0 && Tuple.isTupleOf(b.rest, 1)) {
      const [rest] = b.rest;
      return pipe(
        Array_.appendAll(a.elements, a.rest),
        Array_.every((type) => isSubtype(type, rest)),
      );
    }
    if (a.rest.length === 0 && b.rest.length === 0) {
      return (
        a.elements.length <= b.elements.length &&
        Array_.every(b.elements, (type, i) =>
          Option.match(Array_.get(a.elements, i), {
            onNone: () => SchemaAST.isOptional(type),
            onSome: (own) =>
              (SchemaAST.isOptional(type) || !SchemaAST.isOptional(own)) && isSubtype(own, type),
          }),
        )
      );
    }
    return (
      a.elements.length === b.elements.length &&
      a.rest.length === b.rest.length &&
      pipe(
        Array_.zip(Array_.appendAll(a.elements, a.rest), Array_.appendAll(b.elements, b.rest)),
        Array_.every(([x, y]) => isSubtype(x, y)),
      )
    );
  }
  return a._tag === b._tag;
};

const meet = (
  a: ReadonlyArray<SchemaAST.AST>,
  b: ReadonlyArray<SchemaAST.AST>,
): ReadonlyArray<SchemaAST.AST> => {
  const within = (types: ReadonlyArray<SchemaAST.AST>) => (type: SchemaAST.AST) =>
    Array_.some(types, (other) => isSubtype(type, other));
  return Array_.appendAll(Array_.filter(a, within(b)), Array_.filter(b, within(a)));
};

const haveValueInCommon = (schemas: Array_.NonEmptyReadonlyArray<Schema.Top>): boolean => {
  const types = Array_.map(schemas, (schema) => constituents(schema.ast));
  return (
    Array_.reduceRight(Array_.initNonEmpty(types), Array_.lastNonEmpty(types), (acc, each) =>
      meet(each, acc),
    ).length > 0
  );
};

const SharedValueSchema = (schemas: Array_.NonEmptyReadonlyArray<Schema.Top>): Schema.Top => {
  if (Tuple.isTupleOf(schemas, 1)) {
    return schemas[0];
  }
  const codecs = Array_.map(schemas, (schema) =>
    firestoreValue.toCodecFirestore(schema as Schema.Codec<unknown, unknown>),
  );
  return Array_.headNonEmpty(schemas).check(
    Schema.makeFilter(
      (value: unknown, _, options) => {
        let stored: unknown;
        for (const [i, codec] of codecs.entries()) {
          const result = SchemaParser.encodeUnknownResult(codec)(value, options);
          if (Result.isFailure(result)) {
            return result.failure;
          }
          if (i === 0) {
            stored = result.success;
          } else if (!firestoreValueWalk.equals(stored, result.success)) {
            return "Expected a value every member of the union stores the same way";
          }
        }
        return undefined;
      },
      { expected: "a value every member of the union takes and stores the same way" },
    ),
  );
};

const SharedPatchSchema = (fields: Schema.Top, keys: ReadonlyArray<string>): Schema.Top =>
  Schema.declareConstructor<any, any>()(
    [fields],
    ([fields]) =>
      (input, ast, options) => {
        if (patch.isReplace(input) || fieldValue.isDeleteField(input)) {
          return Effect.fail(new SchemaIssue.InvalidType(ast, input, options));
        }
        if (Predicate.isObject(input)) {
          const unknown = pipe(
            Record_.keys(input),
            Array_.findFirst((key) => !keys.includes(key)),
          );
          if (Option.isSome(unknown)) {
            return Effect.fail(
              new SchemaIssue.Pointer(
                [unknown.value],
                new SchemaIssue.UnexpectedKey(ast, input[unknown.value]),
              ),
            );
          }
        }
        return SchemaParser.decodeUnknownEffect(fields)(input, options);
      },
    { expected: "a patch of the Shared Fields of a union" },
  );

const buildShared = (
  memberFields: ReadonlyArray<VariantSchema.Struct.Fields>,
  path: Path,
  paths: Paths,
  mode: FirestoreModel.UpdateMode,
): { readonly patch: Schema.Top; readonly shape: Shape; readonly keys: ReadonlyArray<string> } => {
  const schemas: Record<string, Schema.Top> = {};
  const shapes: Record<string, Shape> = {};
  for (const key of keysOf(memberFields)) {
    assertFieldName(key);
    const holding = Array_.filter(memberFields, (f) => Record_.has(f, key));
    const taken = holding.length === memberFields.length || mode === "unchecked";
    const at = Array_.append(path, key);
    const atKey = Array_.map(holding, (f) => f[key]);
    if (Array_.every(atKey, isStructField)) {
      if (Array_.every(atKey, (field) => !isOptional(field))) {
        const inner = buildShared(Array_.map(atKey, structFields), at, paths, mode);
        if (taken && inner.keys.length > 0) {
          schemas[key] = Schema.optionalKey(inner.patch);
          shapes[key] = inner.shape;
        }
      } else if (Array_.every(atKey, isOptional)) {
        if (taken) {
          schemas[key] = Schema.optionalKey(firestoreSchema.DeleteField);
        }
        addPath(paths, at, firestoreSchema.DeleteField);
      }
    } else if (Array_.every(atKey, isUnionField)) {
      const built = buildSharedUnion(atKey, at, paths, mode);
      if (taken && built !== undefined) {
        schemas[key] = Schema.optionalKey(built.schema);
        shapes[key] = built.shape;
      }
    } else if (Array_.every(atKey, (field) => !isNodeField(field))) {
      const updates = Array_.map(atKey, updateSchema);
      if (
        Array_.every(updates, Predicate.isNotUndefined) &&
        Array_.isReadonlyArrayNonEmpty(updates) &&
        haveValueInCommon(updates)
      ) {
        const schema = SharedValueSchema(Array_.map(updates, withoutConstructorDefault));
        if (taken) {
          schemas[key] = Schema.optionalKey(schema);
        }
        addPath(paths, at, schema);
      }
    }
  }
  const keys = Record_.keys(schemas);
  return {
    patch: SharedPatchSchema(Schema.Struct(schemas), keys),
    shape: { fields: shapes, rest: undefined },
    keys,
  };
};

const keysOf = (memberFields: ReadonlyArray<VariantSchema.Struct.Fields>): ReadonlyArray<string> =>
  pipe(
    memberFields,
    Array_.flatMap((f) => Record_.keys(f)),
    Array_.dedupe,
  );

const isStructField = (field: unknown): boolean => VariantSchema.isStruct(unwrap(field));

const structFields = (field: unknown): VariantSchema.Struct.Fields =>
  fields(unwrap(field) as AnyStruct);

const isUnionField = (field: unknown): boolean => Predicate.hasProperty(unwrap(field), UnionTypeId);

const unionMembers = (field: unknown): Members => {
  const union = unwrap(field);
  return Predicate.hasProperty(union, UnionTypeId) ? (union[UnionTypeId] as Members) : [];
};

const isNodeField = (field: unknown): boolean =>
  isStructField(field) || isUnionField(field) || Predicate.hasProperty(unwrap(field), RecordTypeId);

const unionsMemberFields = (
  atKey: ReadonlyArray<unknown>,
): ReadonlyArray<VariantSchema.Struct.Fields> =>
  Array_.flatMap(atKey, (field) => Array_.map(unionMembers(field), fields));

const sharedReplacement = (
  atKey: ReadonlyArray<unknown>,
): Array_.NonEmptyReadonlyArray<Schema.Top> | undefined => {
  const creates: Array<Schema.Top> = [];
  for (const field of atKey) {
    const replaceable = Array_.filter(unionMembers(field), isMemberReplaceable);
    if (replaceable.length === 0) {
      return undefined;
    }
    creates.push(unionCreate(replaceable));
  }
  return Array_.isReadonlyArrayNonEmpty(creates) && haveValueInCommon(creates)
    ? creates
    : undefined;
};

const buildSharedUnion = (
  atKey: ReadonlyArray<unknown>,
  path: Path,
  paths: Paths,
  mode: FirestoreModel.UpdateMode,
): { readonly schema: Schema.Top; readonly shape: Shape } | undefined => {
  const optional = Array_.every(atKey, isOptional);
  const creates = sharedReplacement(atKey);
  const shared = buildShared(unionsMemberFields(atKey), path, paths, mode);
  const takes: Array<Schema.Top> = [];
  if (shared.keys.length > 0 && (mode === "unchecked" || !Array_.some(atKey, isOptional))) {
    takes.push(shared.patch);
  }
  if (creates !== undefined) {
    takes.push(ReplaceSchema(creates));
  }
  if (optional) {
    takes.push(firestoreSchema.DeleteField);
  }
  const whole = creates === undefined ? undefined : SharedValueSchema(creates);
  const written = optional
    ? whole === undefined
      ? firestoreSchema.DeleteField
      : firestoreSchema.DeleteFieldOr(whole)
    : whole;
  if (written !== undefined) {
    addPath(paths, path, written);
  }
  return takes.length === 0
    ? undefined
    : { schema: Tuple.isTupleOf(takes, 1) ? takes[0] : Schema.Union(takes), shape: shared.shape };
};

const hasSharedField = (memberFields: ReadonlyArray<VariantSchema.Struct.Fields>): boolean =>
  Array_.some(keysOf(memberFields), (key) => {
    const atKey = pipe(
      memberFields,
      Array_.filter((f) => Record_.has(f, key)),
      Array_.map((f) => f[key]),
    );
    if (Array_.every(atKey, isStructField)) {
      return Array_.every(atKey, (field) => !isOptional(field))
        ? hasSharedField(Array_.map(atKey, structFields))
        : Array_.every(atKey, isOptional);
    }
    if (Array_.every(atKey, isUnionField)) {
      return (
        Array_.every(atKey, isOptional) ||
        sharedReplacement(atKey) !== undefined ||
        hasSharedField(unionsMemberFields(atKey))
      );
    }
    if (Array_.every(atKey, (field) => !isNodeField(field))) {
      const updates = Array_.map(atKey, updateSchema);
      return (
        Array_.every(updates, Predicate.isNotUndefined) &&
        Array_.isReadonlyArrayNonEmpty(updates) &&
        haveValueInCommon(updates)
      );
    }
    return false;
  });

const buildRest = (
  rest: Rest<unknown>,
  path: Path,
  paths: Paths,
  mode: FirestoreModel.UpdateMode,
): { readonly patch: Schema.Top; readonly shape: Shape } => {
  const entryPath = Array_.append(path, rest.key);
  const node = nodeOf(rest.value, true);
  let entry: Schema.Top;
  let shape: Shape | undefined;
  if (node !== undefined) {
    const built = buildNode({ ...node, optional: true }, entryPath, paths, mode);
    entry = built.schema;
    shape = built.shape;
  } else {
    const update = updateSchema(rest.value);
    entry =
      update === undefined
        ? firestoreSchema.DeleteField
        : firestoreSchema.DeleteFieldOr(withoutConstructorDefault(withoutOptionalKey(update)));
    addPath(paths, entryPath, entry);
  }
  return {
    patch: Schema.Record(Schema.toType(rest.key) as Schema.Record.Key, entry),
    shape: { fields: {}, rest: { value: shape } },
  };
};

const flatten = (
  value: Record<string, unknown>,
  shape: Shape,
  prefix: string,
  out: Record<string, unknown>,
  options: SchemaAST.ParseOptions,
): Effect.Effect<Record<string, unknown>, SchemaIssue.Issue> =>
  Effect.gen(function* () {
    for (const key of Record_.keys(value)) {
      const inner = value[key];
      let child: Shape | undefined;
      if (shape.rest !== undefined) {
        const reason = unaddressable(key);
        if (reason !== undefined) {
          return yield* Effect.fail(
            new SchemaIssue.InvalidValue(
              {
                message: `Invalid Firestore field name "${key}" in "${pipe(prefix, String_.slice(0, -1))}": it ${reason}`,
              },
              key,
              options,
            ),
          );
        }
        child = shape.rest.value;
      } else if (Record_.has(shape.fields, key)) {
        child = shape.fields[key];
      }
      if (child === undefined || fieldValue.isDeleteField(inner)) {
        out[prefix + key] = inner;
      } else if (patch.isReplace(inner)) {
        out[prefix + key] = inner.value;
      } else {
        yield* flatten(inner as Record<string, unknown>, child, `${prefix}${key}.`, out, options);
      }
    }
    return out;
  });

const updateOf = (patch: Schema.Top, shape: Shape, paths: Paths): Schema.Top => {
  const known = Schema.Struct(paths.known);
  const patterns = Array_.fromIterable(paths.patterns.values());
  return (patterns.length === 0 ? known : Schema.StructWithRest(known, patterns as any)).pipe(
    Schema.decodeTo(Schema.toType(patch), {
      decode: SchemaGetter.forbidden(() => "An update is only ever written, never read back"),
      encode: SchemaGetter.transformEffect((value, options) =>
        flatten(value as Record<string, unknown>, shape, "", {}, options),
      ),
    }),
  );
};

const update = (
  fields: VariantSchema.Struct.Fields,
  mode: FirestoreModel.UpdateMode,
): Schema.Top => {
  const paths = emptyPaths();
  const { patch, shape } = build(fields, [], paths, mode);
  return updateOf(patch, shape, paths);
};

const unionUpdate = (members: Members, mode: FirestoreModel.UpdateMode): Schema.Top => {
  const paths = emptyPaths();
  const { patch, shape } = buildShared(Array_.map(members, fields), [], paths, mode);
  return updateOf(patch, shape, paths);
};

/** @internal */
export const Class =
  (identifier: string) =>
  (
    fields: VariantSchema.Struct.Fields,
    annotations?: Schema.Annotations.Declaration<any, any>,
  ): any => {
    const Base = Variants.Class<any>(identifier)(fields as any, annotations);
    class Model extends Base {}
    Object.defineProperty(Model, "update", {
      value: update(fields, "checked").annotate({
        id: `${identifier}.update`,
        title: `${identifier}.update`,
      }),
    });
    Object.defineProperty(Model, "updateUnchecked", {
      value: update(fields, "unchecked").annotate({
        id: `${identifier}.updateUnchecked`,
        title: `${identifier}.updateUnchecked`,
      }),
    });
    return Model;
  };

/** @internal */
export const Immutable = <S extends Schema.Top>(schema: S): FirestoreModel.Immutable<S> =>
  Field({ read: schema, create: schema });

/** @internal */
export const Timestamp = <S extends FirestoreSchema.TimeSchema>(
  schema: S,
): FirestoreModel.Timestamp<S> =>
  Field({
    read: schema,
    create: firestoreSchema.ServerTimestampOr(schema),
    update: firestoreSchema.ServerTimestampOr(schema),
  });

/** @internal */
export const Number = <S extends Schema.Codec<unknown, number, unknown, unknown>>(
  schema: S,
): FirestoreModel.Number<S> =>
  Field({
    read: schema,
    create: firestoreSchema.IncrementOr(schema),
    update: firestoreSchema.IncrementOr(schema),
  });

/** @internal */
export const Array = <S extends Schema.Top>(item: S): FirestoreModel.Array<S> =>
  Field({
    read: Schema.Array(item),
    create: Schema.Array(item),
    update: firestoreSchema.ArrayOr(item),
  });

const optionalField = fieldEvolve({
  read: Schema.optionalKey,
  create: Schema.optionalKey,
  update: (schema: Schema.Top) => Schema.optionalKey(firestoreSchema.DeleteFieldOr(schema)),
} as any) as (self: unknown) => unknown;

const nodeUpdate = (node: Node): Schema.Top =>
  Schema.optionalKey(buildNode(node, [], emptyPaths(), "unchecked").schema);

/** @internal */
export const Record = <K extends Schema.Record.Key, V extends FirestoreModel.Value>(
  key: K,
  value: V,
): FirestoreModel.Record<K, V> => {
  const { rest } = recordKeys(key);
  const of = (variant: "read" | "create"): Schema.Top | undefined => {
    const schema = variantSchema(value, variant);
    return schema && Schema.Record(key, rest ? withoutOptionalKey(schema) : schema);
  };
  const read = of("read");
  const create = of("create");
  const node = recordNode(key, value, () => create, false);
  return Object.assign(
    Field({
      ...(read && { read }),
      ...(create && { create }),
      ...(node.writable && { update: nodeUpdate(node) }),
    }),
    { [RecordTypeId]: { key, value } },
  ) as unknown as FirestoreModel.Record<K, V>;
};

/** @internal */
export const Union = (members: Members): any => {
  const read = Schema.Union((Variants.Union(members) as Schema.Union<any>).members);
  const node = unionNode(members, false);
  const schemas = {
    read,
    create: unionCreate(members),
    ...(node.writable && { update: nodeUpdate(node) }),
  };
  return Object.defineProperties(read, {
    [FieldTypeId]: { value: FieldTypeId },
    schemas: { value: schemas },
    read: {
      value: Schema.Union(Array_.map(members, (member) => extract(member, "read") as Schema.Top)),
    },
    create: { value: schemas.create },
    update: { value: unionUpdate(members, "checked") },
    updateUnchecked: { value: unionUpdate(members, "unchecked") },
    [UnionTypeId]: { value: members },
  });
};

const optionalNode = (self: unknown, node: Node): unknown => {
  const read = variantSchema(self, "read");
  const create = node.create();
  return Field({
    ...(read && { read: Schema.optionalKey(read) }),
    ...(create && { create: Schema.optionalKey(create) }),
    ...(node.writable && { update: nodeUpdate(node) }),
  });
};

/** @internal */
export const Optional = (self: FirestoreModel.Value): any => {
  if (isOptional(self)) {
    return self;
  }
  const node = nodeOf(self, true);
  return Object.assign(
    (node === undefined ? optionalField(self) : optionalNode(self, node)) as object,
    {
      "~optionality": "optional",
      field: self,
    },
  );
};
