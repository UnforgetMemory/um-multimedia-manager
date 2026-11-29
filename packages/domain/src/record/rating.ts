/**
 * Rating Value Object
 *
 * Represents a user's rating for a media item on an **integer 0–10** scale.
 * A value of 0 means "unrated" / "no rating".
 *
 * @remarks
 * Immutable — every operation returns a new Rating instance.
 * 2026-10-11 设计裁定：评分是整数 0–10（原 0.5 步长约定退役；站点侧半星在换算
 * 时并入整数档——如豆瓣 4.5 星 → 9）。
 */
export class Rating {
  /** Maximum possible rating value. */
  static readonly MAX = 10;

  /** Minimum possible rating value (0 = unrated). */
  static readonly MIN = 0;

  /** Step size for valid ratings (integer granularity). */
  static readonly STEP = 1;

  /** Douban's star scale step (0.5 star) — 站点侧独立于此处的整数 10 分制。 */
  static readonly STAR_STEP = 0.5;

  /** Unrated sentinel. */
  static readonly UNRATED = new Rating(0);

  private readonly _value: number;

  private constructor(value: number) {
    this._value = value;
  }

  // ---- Factory ----

  /**
   * Create a Rating from a numeric value.
   * Returns null if the value is outside the valid range or
   * is not an integer.
   */
  static fromNumber(value: number): Rating | null {
    if (!Number.isFinite(value)) return null;
    if (value < Rating.MIN || value > Rating.MAX) return null;
    // Must align to STEP (integers: 0, 1, 2, … 10)
    if (Math.abs(value % Rating.STEP) > Number.EPSILON * 10) return null;
    return new Rating(value);
  }

  /**
   * Create a Rating from a number. Throws for invalid values.
   */
  static require(value: number): Rating {
    const rating = Rating.fromNumber(value);
    if (!rating) {
      throw new RangeError(
        `Invalid rating: ${value}. Must be between ${Rating.MIN} and ${Rating.MAX} in ${Rating.STEP} increments.`,
      );
    }
    return rating;
  }

  /**
   * Create a Rating from a Douban 5-star value (e.g. 4 stars → 8 / 10).
   *
   * Douban exposes user ratings on a 1–5 star scale (with 0.5 steps), while
   * this domain model stores **integer** 0–10 ratings. This factory performs
   * the ×2 conversion (0.5-star steps land on integers: 4.5 stars → 9) and
   * validates the input is within 1–5.
   *
   * Returns null when the input is outside 1–5 or not a finite number.
   */
  static fromStars(stars: number): Rating | null {
    if (!Number.isFinite(stars)) return null;
    if (stars <= 0 || stars > 5) return null;
    if (Math.abs(stars % Rating.STAR_STEP) > Number.EPSILON * 10) return null;
    return Rating.fromNumber(stars * 2);
  }

  // ---- Operations ----

  /**
   * Return a new Rating with the given value.
   * Returns null if the value is invalid.
   */
  withValue(value: number): Rating | null {
    return Rating.fromNumber(value);
  }

  /** Round to the nearest valid step. */
  round(): Rating {
    const rounded = Math.round(this._value / Rating.STEP) * Rating.STEP;
    const clamped = Math.max(Rating.MIN, Math.min(Rating.MAX, rounded));
    return new Rating(clamped);
  }

  // ---- Queries ----

  /** Numeric value. */
  get value(): number {
    return this._value;
  }

  /** True when no rating has been given. */
  get isUnrated(): boolean {
    return this._value === 0;
  }

  /** True when the user has given a rating (value > 0). */
  get isRated(): boolean {
    return this._value > 0;
  }

  /** Rating as a fraction of max (0.0 – 1.0). Useful for visualisations. */
  get fraction(): number {
    return this._value / Rating.MAX;
  }

  /** Star count on a 0–5 scale (used in some UIs). */
  get stars(): number {
    return this._value / 2;
  }

  /** Human-readable label, e.g. "8 / 10". */
  get label(): string {
    if (this._value === 0) return 'Unrated';
    return `${String(this._value)} / ${Rating.MAX}`;
  }

  // ---- Equality ----

  equals(other: Rating): boolean {
    return this._value === other._value;
  }

  toNumber(): number {
    return this._value;
  }

  toString(): string {
    return String(this._value);
  }

  toJSON(): number {
    return this._value;
  }
}
