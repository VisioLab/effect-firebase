/**
 * Property tests for the laws every Firestore data type's comparisons keep
 * (ADR 0006), so a type's `Equivalence`, `Order`, `Equal` and `Hash` can never
 * disagree.
 */
import { describe, expect, it } from "@effect/vitest";
import { Arbitrary, type Equivalence, Equal, Hash, type Order, Schema } from "effect";

/** What {@link comparisonLaws} checks a type's comparisons with. */
export type ComparisonLaws<A> = Comparisons<A> & (FromSchema<A> | WithoutSchema<A>);

interface Comparisons<A> {
  readonly equivalence: Equivalence.Equivalence<A>;
  readonly order: Order.Order<A>;
  /**
   * Values drawn from a few choices per field, so that two of them often tie
   * on one field and differ on another. Values from `schema` are spread too
   * widely to catch an `Equivalence` or `Order` that ignores a field.
   */
  readonly clustered: Arbitrary.Arbitrary<A>;
}

interface FromSchema<A> {
  /** The type's schema: generates values, and reads back copies through its JSON codec. */
  readonly schema: Schema.Codec<A, unknown>;
}

/** For a type with no schema, such as a collection reference. */
interface WithoutSchema<A> {
  /** Values spread widely, in place of the ones a schema would generate. */
  readonly arbitrary: Arbitrary.Arbitrary<A>;
  /** Builds a separate copy of a value the way the type is built again, such as from its ids. */
  readonly copy: (value: A) => A;
}

/**
 * Registers property tests checking that a type's comparisons agree:
 *
 * - a copy read back through the schema's JSON codec, or made by `copy` for a
 *   type with no schema, is `Equal`, equivalent, ordered as 0 and hashes the
 *   same;
 * - `equivalence(a, b)` holds exactly when `order(a, b) === 0`;
 * - `Equal.equals(a, b)` implies `equivalence(a, b)` and the same `Hash`;
 * - `order` is antisymmetric and transitive.
 *
 * Each law runs over values from `schema` (or `arbitrary`) and over values
 * from `clustered`.
 *
 * @example
 * comparisonLaws("Timestamp", {
 *   schema: FirestoreSchema.Timestamp,
 *   equivalence: Timestamp.Equivalence,
 *   order: Timestamp.Order,
 *   clustered: Arbitrary.map(Arbitrary.schema(Fields), ({ s, n }) => Timestamp.makeUnsafe(s, n)),
 * });
 */
export const comparisonLaws = <A>(name: string, laws: ComparisonLaws<A>): void => {
  const { equivalence, order, clustered } = laws;
  const { wide, copy, copied } =
    "schema" in laws
      ? {
          wide: ["from the schema", Arbitrary.schema(laws.schema)] as const,
          copy: (value: A): A => {
            const json = Schema.toCodecJson(laws.schema);
            return Schema.decodeSync(json)(Schema.encodeSync(json)(value));
          },
          copied: "read back through JSON",
        }
      : { wide: ["arbitrary", laws.arbitrary] as const, copy: laws.copy, copied: "built again" };

  describe(`${name} comparison laws`, () => {
    for (const [source, values] of [wide, ["clustered", clustered]] as const) {
      describe(source, () => {
        it.prop(`a copy ${copied} is the same value`, [values], ([a]) => {
          const b = copy(a);
          expect(Equal.equals(a, b)).toBe(true);
          expect(equivalence(a, b)).toBe(true);
          expect(order(a, b)).toBe(0);
          expect(Hash.hash(a)).toBe(Hash.hash(b));
        });

        it.prop("equivalence holds exactly when order is 0", [values, values], ([a, b]) => {
          expect(equivalence(a, b)).toBe(order(a, b) === 0);
        });

        it.prop("Equal implies equivalence and the same Hash", [values, values], ([a, b]) => {
          if (Equal.equals(a, b)) {
            expect(equivalence(a, b)).toBe(true);
            expect(Hash.hash(a)).toBe(Hash.hash(b));
          }
        });

        it.prop("order is antisymmetric", [values, values], ([a, b]) => {
          expect(order(a, b)).toBe(-order(b, a) || 0);
        });

        it.prop("order is transitive", [values, values, values], ([a, b, c]) => {
          if (order(a, b) <= 0 && order(b, c) <= 0) {
            expect(order(a, c)).toBeLessThanOrEqual(0);
          }
        });
      });
    }
  });
};
