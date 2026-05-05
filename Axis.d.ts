/**
 * Time-unit identifiers returned by `timeTicks` and consumed by `formatTime`.
 * Use the `TIME_UNIT` constant for readable comparisons:
 *
 *     if (res.unit === TIME_UNIT.MONTH) { ... }
 */
export type TimeUnit = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

/**
 * Const-asserted enum of time-unit identifiers.
 *
 *     MILLISECOND = 0  SECOND = 1  MINUTE = 2  HOUR = 3
 *     DAY         = 4  WEEK   = 5  MONTH  = 6  YEAR = 7
 */
export const TIME_UNIT: {
    readonly MILLISECOND: 0;
    readonly SECOND: 1;
    readonly MINUTE: 2;
    readonly HOUR: 3;
    readonly DAY: 4;
    readonly WEEK: 5;
    readonly MONTH: 6;
    readonly YEAR: 7;
};

/**
 * Result struct returned by `timeTicks`. NOTE: this is a shared, module-level
 * object that is mutated on every call. Read its fields (or copy them out)
 * before invoking `timeTicks` again.
 */
export interface TimeTicksResult {
    /** The chosen time unit — use to pick the format in `formatTime`. */
    unit: TimeUnit;
    /** Number of ticks written to the caller's `out` buffer. */
    count: number;
}

/**
 * Generate "nice" tick values for a linear axis (1 / 2 / 5 family).
 *
 * @param min     Domain minimum.
 * @param max     Domain maximum. Order of `min`/`max` does not matter — the
 *                function swaps them internally if reversed.
 * @param target  Approximate desired tick count (typically 5–10).
 * @param out     Pre-allocated buffer for tick values. Size it for at least
 *                `target + 2` to safely hold "extend" results.
 * @param mode    `'extend'` (default) rounds outward; ticks may slightly
 *                exceed `[min, max]`. Best for grid lines.
 *                `'inside'` emits only ticks that fall within `[min, max]`.
 * @returns Number of ticks written to `out`. In all degenerate cases —
 *          `min === max`, `target < 2`, or non-finite bounds — emits a
 *          single fallback tick (`min`) and returns `1`. Returns `0`
 *          only if `out.length === 0`.
 */
export function linearTicks(
    min: number,
    max: number,
    target: number,
    out: Float64Array,
    mode?: 'extend' | 'inside'
): number;

/**
 * Generate "nice" tick values for a base-10 logarithmic axis.
 *
 * Always emits decade boundaries (1, 10, 100, ...). When `minor` is true and
 * decades are not being sparse-skipped, also emits 2× and 5× sub-ticks per
 * decade. When the domain spans more decades than `target` allows, decades
 * are skipped and `minor` is silently ignored.
 *
 * @param min     Domain minimum (must be > 0).
 * @param max     Domain maximum (must be > 0).
 * @param target  Approximate desired tick count.
 * @param out     Pre-allocated buffer.
 * @param minor   Include 2× and 5× sub-ticks per decade. Default `false`.
 * @returns Number of ticks written. Returns `0` if `min <= 0`, `max <= 0`,
 *          or either bound is non-finite.
 */
export function logTicks(
    min: number,
    max: number,
    target: number,
    out: Float64Array,
    minor?: boolean
): number;

/**
 * Generate "nice" tick values for a time axis.
 *
 * IMPORTANT — strictly UTC. The function never consults the host locale or
 * DST rules. For locale/exchange-local time, apply the offset to `minMs` and
 * `maxMs` before calling, then subtract the offset when mapping ticks back
 * to data coordinates.
 *
 * IMPORTANT — the returned object is a shared module-level singleton mutated
 * in place. Read or copy its fields before calling `timeTicks` again.
 *
 * @param minMs   Domain minimum in UTC milliseconds since epoch.
 * @param maxMs   Domain maximum in UTC milliseconds since epoch.
 * @param target  Approximate desired tick count.
 * @param out     Pre-allocated buffer for tick values (UTC ms).
 * @returns The shared result object. In all degenerate cases —
 *          `minMs === maxMs`, `target < 2`, or non-finite bounds —
 *          a single fallback tick (`minMs`) is emitted and `count`
 *          will be `1`.
 */
export function timeTicks(
    minMs: number,
    maxMs: number,
    target: number,
    out: Float64Array
): TimeTicksResult;

/**
 * Cull overlapping ticks based on pixel distance. Dimension-agnostic — works
 * for X-axes (pixels increase) and Y-axes (pixels decrease) because the
 * spacing check uses absolute distance.
 *
 * Greedy keep-from-left: always keeps index 0, then keeps each subsequent
 * tick whose pixel position is at least `minPixelSpacing` away from the
 * last kept tick.
 *
 * Preconditions (caller's responsibility):
 *   - `ticks` and `pixels` are parallel arrays of the same logical length.
 *   - `pixels.length >= count`.
 *   - `ticks` is sorted ascending by value.
 *
 * @param ticks            Tick values (sorted ascending).
 * @param count            Active tick count.
 * @param pixels           Pre-mapped pixel positions (parallel to ticks).
 * @param minPixelSpacing  Minimum pixel gap between kept labels.
 * @param outIndices       Pre-allocated buffer to receive kept indices.
 * @returns Number of indices written. Returns `0` on contract violation
 *          (`count <= 0`, `pixels.length < count`, or `outIndices.length === 0`).
 */
export function thinLabels(
    ticks: Float64Array,
    count: number,
    pixels: Float64Array,
    minPixelSpacing: number,
    outIndices: Int32Array
): number;

/**
 * Format a number into ASCII char codes.
 *
 * Handles negative sign, integer part, and fractional part with rounding.
 * Returns `0` on `NaN`, `±Infinity`, or if the buffer is exhausted before
 * any digit is written.
 *
 * @param value     Numeric value to format.
 * @param decimals  Decimal precision (0 for integer, 2 for "12.34", etc.).
 * @param out       Pre-allocated char-code buffer.
 * @param offset    Starting index in `out`.
 * @returns Bytes written. `0` indicates failure.
 */
export function formatNumber(
    value: number,
    decimals: number,
    out: Uint8Array,
    offset: number
): number;

/**
 * Format a number with a single-byte currency-symbol prefix.
 *
 * NOTE: on failure, the symbol byte may have been written to `out[offset]`.
 * The function returns `0` to signal "nothing valid was produced" — callers
 * MUST respect the return value and not render. The stale byte is harmless;
 * the buffer is caller-owned and will be overwritten by the next successful
 * format call.
 *
 * @param value       Numeric value to format.
 * @param symbolCode  ASCII char code for the currency symbol (e.g. `36` for `$`).
 * @param decimals    Decimal precision.
 * @param out         Pre-allocated char-code buffer.
 * @param offset      Starting index in `out`.
 * @returns Bytes written, including the symbol. `0` indicates failure.
 */
export function formatCurrency(
    value: number,
    symbolCode: number,
    decimals: number,
    out: Uint8Array,
    offset: number
): number;

/**
 * Format a UTC timestamp into ASCII char codes based on a time-unit hint.
 *
 * Output formats by unit:
 *   MILLISECOND, SECOND  → "HH:MM:SS"   (8 bytes)
 *   MINUTE, HOUR         → "HH:MM"      (5 bytes)
 *   DAY, WEEK            → "MM/DD"      (5 bytes)
 *   MONTH                → "MMM YY"     (6 bytes, e.g. "Mar 24")
 *   YEAR                 → "YYYY"       (4 bytes; assumes year 0–9999)
 *
 * Returns `0` on `NaN` input, unrecognized `unit`, or buffer exhausted
 * before any byte is written. For HH:MM:SS / HH:MM / MM/DD formats, the
 * function may write a partial result if the buffer runs out mid-write —
 * size buffers for the full format above to avoid this.
 *
 * @param ms      UTC millisecond timestamp.
 * @param unit    `TIME_UNIT.*` enum value.
 * @param out     Pre-allocated char-code buffer.
 * @param offset  Starting index in `out`.
 * @returns Bytes written.
 */
export function formatTime(
    ms: number,
    unit: TimeUnit,
    out: Uint8Array,
    offset: number
): number;

declare const _default: {
    linearTicks: typeof linearTicks;
    logTicks: typeof logTicks;
    timeTicks: typeof timeTicks;
    thinLabels: typeof thinLabels;
    formatNumber: typeof formatNumber;
    formatCurrency: typeof formatCurrency;
    formatTime: typeof formatTime;
    TIME_UNIT: typeof TIME_UNIT;
};

export default _default;
