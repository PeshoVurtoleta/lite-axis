/**
 * @zakkster/lite-axis — Zero-GC Tick Generation for Charts
 *
 * Given a numeric domain [min, max] and a target tick count, produces a
 * "nice" set of tick values that read as round numbers to humans (1, 2,
 * 5, 10, 25, 50, 100, ...). Three flavors:
 *
 *   - linearTicks(min, max, target, out) — for value/price axes
 *   - logTicks(min, max, target, out)    — for log-scale price axes
 *   - timeTicks(minMs, maxMs, target, out) — for time-series axes
 *
 * All three write into a caller-provided Float64Array and return the count
 * written. No allocations on the hot path.
 *
 * Plus three label formatters that write char codes into a caller-provided
 * Uint8Array for direct consumption by lite-bmfont's drawFast-style API:
 *
 *   - formatNumber(value, decimals, out, offset)
 *   - formatCurrency(value, symbol, decimals, out, offset)
 *   - formatTime(ms, unit, out, offset)
 *
 * Plus collision-aware label thinning:
 *
 *   - thinLabels(ticks, count, pixels, minPixelSpacing, out) — culls overlapping ticks
 *
 * Zero dependencies. Pure math. Designed to compose with @zakkster/lite-bmfont
 * and the @lite-canvas/* chart family.
 */

// ── Internal: nice-number rounding ──

/**
 * Round a number to a "nice" value in the 1/2/5/10 family.
 * @param {number} x         The value to round (must be > 0; returns 0 if x <= 0)
 * @param {boolean} round    If true, round to nearest; if false, round up
 * @returns {number} Nice value
 */
function niceNum(x, round) {
    // Negative input is undefined here. Zero returns zero. Tiny positives
    // (subnormals, < Number.EPSILON) flow through normally — Math.log10
    // handles them correctly down to ~1e-308.
    if (x <= 0) return 0;
    const exp = Math.floor(Math.log10(x));
    const f = x / Math.pow(10, exp);  // fraction in [1, 10)
    let nf;
    if (round) {
        if (f < 1.5) nf = 1;
        else if (f < 3) nf = 2;
        else if (f < 7) nf = 5;
        else nf = 10;
    } else {
        if (f <= 1) nf = 1;
        else if (f <= 2) nf = 2;
        else if (f <= 5) nf = 5;
        else nf = 10;
    }
    return nf * Math.pow(10, exp);
}

// ── Linear ticks ──

/**
 * Generate "nice" tick values for a linear axis.
 *
 * @param {number} min       Domain minimum
 * @param {number} max       Domain maximum
 * @param {number} target    Approximate desired tick count (typically 5–10)
 * @param {Float64Array} out Pre-allocated buffer for tick values
 * @param {'extend'|'inside'} [mode='extend']
 *     'extend' — round outward to nice numbers; ticks may exceed [min, max].
 *                Best for grid lines on charts. (default)
 *     'inside' — emit only ticks that fall within [min, max].
 *                Best when ticks must be axis-bounded.
 * @returns {number} Number of ticks written
 */
export function linearTicks(min, max, target, out, mode = 'extend') {
    if (min === max || !isFinite(min) || !isFinite(max) || target < 2) {
        if (out.length > 0) { out[0] = min; return 1; }
        return 0;
    }
    if (max < min) { const t = min; min = max; max = t; }

    const range = niceNum(max - min, false);
    const step = niceNum(range / (target - 1), true);
    const niceMin = Math.floor(min / step) * step;
    const niceMax = Math.ceil(max / step) * step;

    let count = 0;
    const epsilon = step * 1e-9;
    // Multiplicative iteration to avoid cumulative FP drift.
    // Each v is computed from index i, not from prior v.
    //
    // snapDecimals: clamp to step's order of magnitude + 2 extra digits.
    // The +2 keeps display precision finer than the step itself, which is what
    // cleans up artifacts like 0.30000000000000004 without losing 1-2 digits
    // of legitimate precision when the user wants sub-step values displayed.
    const snapDecimals = Math.max(0, -Math.floor(Math.log10(step)) + 2);
    const snapMult = Math.pow(10, snapDecimals);
    const totalSteps = Math.round((niceMax - niceMin) / step);
    for (let i = 0; i <= totalSteps; i++) {
        const v = niceMin + i * step;
        if (v > niceMax + epsilon) break;
        const snapped = Math.round(v * snapMult) / snapMult;
        if (mode === 'inside' && (snapped < min - epsilon || snapped > max + epsilon)) continue;
        if (count >= out.length) break;
        out[count++] = snapped;
    }
    return count;
}

// ── Log ticks ──

/**
 * Generate "nice" tick values for a base-10 logarithmic axis.
 * Always emits decade boundaries (10, 100, 1000, ...). Optionally
 * emits intra-decade ticks at 2× and 5× when there's room.
 *
 * NOTE: when the domain spans more decades than `target` allows, the function
 * sparse-skips decades. In that case the `minor` flag is silently ignored
 * (you can't have minor ticks within decades you're already skipping).
 *
 * @param {number} min       Domain minimum (must be > 0)
 * @param {number} max       Domain maximum (must be > 0)
 * @param {number} target    Approximate desired tick count
 * @param {Float64Array} out Pre-allocated buffer
 * @param {boolean} [minor]  If true, include 2× and 5× sub-ticks per decade
 *                           (only honored when not sparse-skipping decades)
 * @returns {number} Number of ticks written
 */
export function logTicks(min, max, target, out, minor = false) {
    if (min <= 0 || max <= 0 || !isFinite(min) || !isFinite(max)) return 0;
    if (max < min) { const t = min; min = max; max = t; }

    const logMin = Math.floor(Math.log10(min));
    const logMax = Math.ceil(Math.log10(max));
    const decades = logMax - logMin;

    let count = 0;
    // If target tick density is below decade count, sparse-skip
    const skipDecades = decades > target ? Math.ceil(decades / target) : 1;

    for (let exp = logMin; exp <= logMax; exp += skipDecades) {
        const base = Math.pow(10, exp);
        if (base >= min && base <= max) {
            if (count >= out.length) return count;
            out[count++] = base;
        }
        if (minor && skipDecades === 1) {
            for (const m of MINOR_LOG_MULTIPLIERS) {
                const v = base * m;
                if (v >= min && v <= max) {
                    if (count >= out.length) return count;
                    out[count++] = v;
                }
            }
        }
    }
    return count;
}

// Module-level constant; not allocated per call
const MINOR_LOG_MULTIPLIERS = [2, 5];

// ── Time ticks ──

const MS_SECOND = 1000;
const MS_MINUTE = 60 * MS_SECOND;
const MS_HOUR   = 60 * MS_MINUTE;
const MS_DAY    = 24 * MS_HOUR;
const MS_WEEK   = 7 * MS_DAY;
// Months and years are handled specially (variable length).

/**
 * Time unit identifiers. Returned via getter so callers can switch on them
 * to pick label format (e.g. "12:30" vs "Mar 5" vs "2024").
 */
export const TIME_UNIT = {
    MILLISECOND: 0,
    SECOND: 1,
    MINUTE: 2,
    HOUR: 3,
    DAY: 4,
    WEEK: 5,
    MONTH: 6,
    YEAR: 7,
};

// Pre-defined "nice" time intervals in ms (excluding month/year, handled below).
// Walked in ascending order; first interval whose tick count is <= target wins.
const TIME_INTERVALS = [
    { ms: 1,           unit: TIME_UNIT.MILLISECOND },
    { ms: 5,           unit: TIME_UNIT.MILLISECOND },
    { ms: 10,          unit: TIME_UNIT.MILLISECOND },
    { ms: 50,          unit: TIME_UNIT.MILLISECOND },
    { ms: 100,         unit: TIME_UNIT.MILLISECOND },
    { ms: 500,         unit: TIME_UNIT.MILLISECOND },
    { ms: MS_SECOND,           unit: TIME_UNIT.SECOND },
    { ms: 5 * MS_SECOND,       unit: TIME_UNIT.SECOND },
    { ms: 15 * MS_SECOND,      unit: TIME_UNIT.SECOND },
    { ms: 30 * MS_SECOND,      unit: TIME_UNIT.SECOND },
    { ms: MS_MINUTE,           unit: TIME_UNIT.MINUTE },
    { ms: 5 * MS_MINUTE,       unit: TIME_UNIT.MINUTE },
    { ms: 15 * MS_MINUTE,      unit: TIME_UNIT.MINUTE },
    { ms: 30 * MS_MINUTE,      unit: TIME_UNIT.MINUTE },
    { ms: MS_HOUR,             unit: TIME_UNIT.HOUR },
    { ms: 3 * MS_HOUR,         unit: TIME_UNIT.HOUR },
    { ms: 6 * MS_HOUR,         unit: TIME_UNIT.HOUR },
    { ms: 12 * MS_HOUR,        unit: TIME_UNIT.HOUR },
    { ms: MS_DAY,              unit: TIME_UNIT.DAY },
    { ms: 2 * MS_DAY,          unit: TIME_UNIT.DAY },
    { ms: MS_WEEK,             unit: TIME_UNIT.WEEK },
    { ms: 2 * MS_WEEK,         unit: TIME_UNIT.WEEK },
];

/**
 * Result struct for timeTicks. Mutated in-place to avoid allocation.
 */
const _timeTickResult = { unit: 0, count: 0 };

/**
 * Generate "nice" tick values for a time axis.
 *
 * Picks an appropriate interval (millisecond, second, minute, hour, day, week,
 * month, year) based on the time span and target tick count. Time stamps are
 * emitted as UTC milliseconds since epoch.
 *
 * IMPORTANT — TIMEZONE CONTRACT:
 *   This function operates STRICTLY in UTC. It does not consult the browser's
 *   locale or DST rules. For charts that need to display exchange-local time
 *   (NYSE EST, Tokyo JST, user's local time), apply the timezone offset at
 *   the chart facade BEFORE calling timeTicks/formatTime:
 *
 *     const tzOffsetMs = -5 * 3600_000;  // EST
 *     timeTicks(minMs + tzOffsetMs, maxMs + tzOffsetMs, target, out);
 *     formatTime(tickMs + tzOffsetMs, unit, charBuf, 0);
 *
 *   Then subtract the offset when mapping ticks back to data coordinates.
 *   This keeps the hot path zero-allocation (no Intl.DateTimeFormat) and
 *   avoids DST surprises (caller is responsible for DST-correct offsets).
 *
 * IMPORTANT — RESULT REUSE:
 *   Returns a SHARED module-level result object (mutated in place) to avoid
 *   per-call allocation. If you call timeTicks for two axes, READ THE FIELDS
 *   FROM THE FIRST RESULT before calling the second time, or copy them out:
 *
 *     const r1 = timeTicks(...);  const unit1 = r1.unit, count1 = r1.count;
 *     const r2 = timeTicks(...);  // r1 is now stale; use the saved primitives
 *
 *   For sub-month intervals this function is fully zero-allocation. For
 *   month/year intervals it uses one shared Date instance (reused across calls).
 *
 * @param {number} minMs     Domain minimum in UTC ms
 * @param {number} maxMs     Domain maximum in UTC ms
 * @param {number} target    Approximate desired tick count
 * @param {Float64Array} out Pre-allocated buffer
 * @returns {{unit: number, count: number}} Mutates and returns a shared
 *     module-level object — see RESULT REUSE caveat above.
 */
export function timeTicks(minMs, maxMs, target, out) {
    _timeTickResult.unit = 0;
    _timeTickResult.count = 0;

    if (minMs === maxMs || !isFinite(minMs) || !isFinite(maxMs) || target < 2) {
        if (out.length > 0) { out[0] = minMs; _timeTickResult.count = 1; }
        return _timeTickResult;
    }
    if (maxMs < minMs) { const t = minMs; minMs = maxMs; maxMs = t; }

    const span = maxMs - minMs;
    const idealStep = span / target;

    // Try sub-month intervals first
    for (let i = 0; i < TIME_INTERVALS.length; i++) {
        const interval = TIME_INTERVALS[i];
        if (interval.ms >= idealStep) {
            return _emitFixedIntervalTicks(minMs, maxMs, interval.ms, interval.unit, out);
        }
    }

    // Fall through to month/year. These require calendar math.
    const yearMs = MS_DAY * 365.25;
    if (idealStep < yearMs / 2) {
        return _emitMonthTicks(minMs, maxMs, idealStep, out);
    }
    return _emitYearTicks(minMs, maxMs, idealStep, out);
}

function _emitFixedIntervalTicks(minMs, maxMs, intervalMs, unit, out) {
    const niceMin = Math.ceil(minMs / intervalMs) * intervalMs;
    let count = 0;
    // Index-based loop: each v computed from i, never accumulates drift.
    // Required because intervalMs values like MS_WEEK*2 + integer math can
    // theoretically drift on extreme spans, and an additive loop with a
    // non-divisible step could spin forever in pathological inputs.
    for (let i = 0; ; i++) {
        const v = niceMin + i * intervalMs;
        if (v > maxMs) break;
        if (count >= out.length) break;
        out[count++] = v;
    }
    _timeTickResult.unit = unit;
    _timeTickResult.count = count;
    return _timeTickResult;
}

// Reused across month/year calls. Single allocation at module load.
const _scratchDate = new Date(0);

function _emitMonthTicks(minMs, maxMs, idealStep, out) {
    const monthMs = MS_DAY * 30;  // approximate, only used for step selection
    const monthStep = Math.max(1, Math.round(idealStep / monthMs));

    _scratchDate.setTime(minMs);
    _scratchDate.setUTCDate(1);
    _scratchDate.setUTCHours(0, 0, 0, 0);
    // Snap to monthStep boundary
    const m = _scratchDate.getUTCMonth();
    _scratchDate.setUTCMonth(Math.floor(m / monthStep) * monthStep);

    let count = 0;
    while (_scratchDate.getTime() <= maxMs && count < out.length) {
        const t = _scratchDate.getTime();
        if (t >= minMs) out[count++] = t;
        _scratchDate.setUTCMonth(_scratchDate.getUTCMonth() + monthStep);
    }
    _timeTickResult.unit = TIME_UNIT.MONTH;
    _timeTickResult.count = count;
    return _timeTickResult;
}

function _emitYearTicks(minMs, maxMs, idealStep, out) {
    const yearMs = MS_DAY * 365.25;
    const rawYearStep = idealStep / yearMs;
    // Round year step to a nice multiple
    const yearStep = niceNum(rawYearStep, true) || 1;

    _scratchDate.setTime(minMs);
    _scratchDate.setUTCMonth(0, 1);
    _scratchDate.setUTCHours(0, 0, 0, 0);
    const y = _scratchDate.getUTCFullYear();
    _scratchDate.setUTCFullYear(Math.floor(y / yearStep) * yearStep);

    let count = 0;
    while (_scratchDate.getTime() <= maxMs && count < out.length) {
        const t = _scratchDate.getTime();
        if (t >= minMs) out[count++] = t;
        _scratchDate.setUTCFullYear(_scratchDate.getUTCFullYear() + yearStep);
    }
    _timeTickResult.unit = TIME_UNIT.YEAR;
    _timeTickResult.count = count;
    return _timeTickResult;
}

// ── Label thinning ──

/**
 * Walk a tick array and cull ticks that would render too close together.
 * Greedy keep-from-left strategy: always keeps the first tick, then keeps
 * each subsequent tick only if it's at least minPixelSpacing pixels from
 * the previously kept tick.
 *
 * Dimension-agnostic: works for both X-axis (pixels increase left-to-right)
 * AND Y-axis (pixels decrease top-to-bottom in canvas coordinates). The
 * pixel-distance check uses Math.abs so direction of travel doesn't matter.
 *
 * Preconditions (caller's responsibility):
 *   - `ticks` and `pixels` are parallel arrays of the same logical length
 *   - `pixels.length >= count`
 *   - `ticks` is sorted ascending by value (does not need to be sorted by pixel)
 *
 * @param {Float64Array} ticks    Tick values (sorted ascending)
 * @param {number} count          Active tick count in `ticks` (and `pixels`)
 * @param {Float64Array} pixels   Pre-mapped pixel positions (parallel to ticks)
 * @param {number} minPixelSpacing  Minimum pixel gap between kept labels
 * @param {Int32Array} outIndices Pre-allocated buffer of indices into `ticks`
 * @returns {number} Number of indices written
 */
export function thinLabels(ticks, count, pixels, minPixelSpacing, outIndices) {
    if (count <= 0) return 0;
    if (pixels.length < count) return 0;          // contract violation
    if (outIndices.length === 0) return 0;
    let written = 0;
    outIndices[written++] = 0;
    let lastPx = pixels[0];
    for (let i = 1; i < count; i++) {
        // Math.abs makes this work regardless of pixel direction.
        // X-axis: pixels increase, delta is positive.
        // Y-axis: pixels decrease (canvas Y), delta is negative -> abs flips it.
        if (Math.abs(pixels[i] - lastPx) >= minPixelSpacing) {
            if (written >= outIndices.length) return written;
            outIndices[written++] = i;
            lastPx = pixels[i];
        }
    }
    return written;
}

// ── Char-code label formatters ──

const CODE_0       = 48;   // '0'
const CODE_DOT     = 46;   // '.'
const CODE_MINUS   = 45;   // '-'
const CODE_COMMA   = 44;   // ','
const CODE_SPACE   = 32;   // ' '
const CODE_COLON   = 58;   // ':'
const CODE_SLASH   = 47;   // '/'

/**
 * Format a number into char codes. Writes ASCII bytes into `out` starting at
 * `offset`. Returns number of bytes written.
 *
 * Handles: negative sign, integer & decimal parts, NaN/Infinity (writes nothing).
 *
 * Return semantics:
 *   - Returns 0 on failure (NaN, Infinity, buffer-exhausted before any digit written)
 *   - Returns bytes written on success
 *
 * @param {number} value
 * @param {number} decimals  0 for integer-only, 1 for "33.4", 2 for "33.40"
 * @param {Uint8Array} out   Pre-allocated char-code buffer
 * @param {number} offset    Starting index in `out`
 * @returns {number} Bytes written (0 if value is NaN/Infinity or buffer full)
 */
export function formatNumber(value, decimals, out, offset) {
    if (value !== value || value === Infinity || value === -Infinity) return 0;

    const start = offset;
    let v = value;
    if (v < 0) {
        if (offset >= out.length) return 0;
        out[offset++] = CODE_MINUS;
        v = -v;
    }

    // Round to required decimals before splitting
    const mult = Math.pow(10, decimals);
    const scaled = Math.round(v * mult);
    const intPart = Math.floor(scaled / mult);
    const decPart = scaled - intPart * mult;

    // Integer portion (write digits, then reverse the just-written segment)
    if (intPart === 0) {
        if (offset >= out.length) return offset - start;
        out[offset++] = CODE_0;
    } else {
        let temp = intPart;
        const tempStart = offset;
        while (temp > 0) {
            if (offset >= out.length) return offset - start;
            out[offset++] = CODE_0 + (temp % 10);
            temp = Math.floor(temp / 10);
        }
        // Reverse the digits we just wrote
        let lo = tempStart, hi = offset - 1;
        while (lo < hi) {
            const t = out[lo]; out[lo] = out[hi]; out[hi] = t;
            lo++; hi--;
        }
    }

    if (decimals > 0) {
        if (offset >= out.length) return offset - start;
        out[offset++] = CODE_DOT;
        // Decimal digits — write left-to-right with leading zeros
        let temp = decPart;
        let placeValue = mult / 10;
        for (let d = 0; d < decimals; d++) {
            if (offset >= out.length) return offset - start;
            const digit = Math.floor(temp / placeValue);
            out[offset++] = CODE_0 + digit;
            temp -= digit * placeValue;
            placeValue /= 10;
        }
    }
    return offset - start;
}

/**
 * Format a number with currency symbol prefix (zero-GC).
 * Returns 0 on failure (NaN/Infinity input or buffer-exhausted before digits written).
 *
 * NOTE: On failure, the symbol byte may still have been written to `out[offset]`.
 * The function returns 0 to indicate "nothing valid was produced" — callers
 * should respect the return value and not render. The stale symbol byte is
 * harmless: the buffer is caller-owned and will be overwritten by the next
 * successful format call.
 *
 * @param {number} value
 * @param {number} symbolCode  Char code for currency symbol (e.g. 36 for '$')
 * @param {number} decimals
 * @param {Uint8Array} out
 * @param {number} offset
 * @returns {number} Bytes written, including symbol; 0 on failure
 */
export function formatCurrency(value, symbolCode, decimals, out, offset) {
    if (offset >= out.length) return 0;
    out[offset] = symbolCode;
    const n = formatNumber(value, decimals, out, offset + 1);
    // If the number couldn't be written, treat the whole call as failed —
    // don't leave a lonely "$" in the buffer.
    if (n === 0) return 0;
    return n + 1;
}

/**
 * Format a UTC timestamp into char codes based on a unit hint.
 *
 * Unit ranges and formats:
 *   MILLISECOND/SECOND   → "HH:MM:SS"
 *   MINUTE/HOUR          → "HH:MM"
 *   DAY/WEEK             → "MM/DD"
 *   MONTH                → "MMM YY" (e.g. "Mar 24")
 *   YEAR                 → "YYYY"
 *
 * Uses the shared module-level _scratchDate to avoid allocation.
 *
 * @param {number} ms      UTC millisecond timestamp
 * @param {number} unit    TIME_UNIT.* enum
 * @param {Uint8Array} out
 * @param {number} offset
 * @returns {number} Bytes written
 */
export function formatTime(ms, unit, out, offset) {
    if (ms !== ms) return 0;
    _scratchDate.setTime(ms);
    const start = offset;

    switch (unit) {
        case TIME_UNIT.MILLISECOND:
        case TIME_UNIT.SECOND:
            offset = _writeTwoDigits(_scratchDate.getUTCHours(), out, offset);
            if (offset >= out.length) return offset - start;
            out[offset++] = CODE_COLON;
            offset = _writeTwoDigits(_scratchDate.getUTCMinutes(), out, offset);
            if (offset >= out.length) return offset - start;
            out[offset++] = CODE_COLON;
            offset = _writeTwoDigits(_scratchDate.getUTCSeconds(), out, offset);
            return offset - start;

        case TIME_UNIT.MINUTE:
        case TIME_UNIT.HOUR:
            offset = _writeTwoDigits(_scratchDate.getUTCHours(), out, offset);
            if (offset >= out.length) return offset - start;
            out[offset++] = CODE_COLON;
            offset = _writeTwoDigits(_scratchDate.getUTCMinutes(), out, offset);
            return offset - start;

        case TIME_UNIT.DAY:
        case TIME_UNIT.WEEK:
            offset = _writeTwoDigits(_scratchDate.getUTCMonth() + 1, out, offset);
            if (offset >= out.length) return offset - start;
            out[offset++] = CODE_SLASH;
            offset = _writeTwoDigits(_scratchDate.getUTCDate(), out, offset);
            return offset - start;

        case TIME_UNIT.MONTH: {
            const m = _scratchDate.getUTCMonth();
            const codes = MONTH_CODES;
            const o = m * 3;
            // 6 bytes total: "MMM YY". Need offset + 5 < out.length, i.e.
            // offset + 6 <= out.length. Use `>` (not `>=`) so a buffer
            // sized exactly right still succeeds. (YEAR uses the same
            // pattern — keep them consistent.)
            if (offset + 6 > out.length) return offset - start;
            out[offset++] = codes[o];
            out[offset++] = codes[o + 1];
            out[offset++] = codes[o + 2];
            out[offset++] = CODE_SPACE;
            const y = _scratchDate.getUTCFullYear() % 100;
            offset = _writeTwoDigits(y, out, offset);
            return offset - start;
        }

        case TIME_UNIT.YEAR: {
            const y = _scratchDate.getUTCFullYear();
            // Always emit 4 digits
            if (offset + 4 > out.length) return 0;
            out[offset++] = CODE_0 + Math.floor(y / 1000);
            out[offset++] = CODE_0 + Math.floor((y % 1000) / 100);
            out[offset++] = CODE_0 + Math.floor((y % 100) / 10);
            out[offset++] = CODE_0 + (y % 10);
            return offset - start;
        }
    }
    return 0;
}

function _writeTwoDigits(n, out, offset) {
    if (offset + 2 > out.length) return offset;
    out[offset++] = CODE_0 + Math.floor(n / 10);
    out[offset++] = CODE_0 + (n % 10);
    return offset;
}

// Static char codes for "Jan", "Feb", ..., "Dec" — 36 bytes total
const MONTH_CODES = new Uint8Array([
    74, 97, 110,   // Jan
    70, 101, 98,   // Feb
    77, 97, 114,   // Mar
    65, 112, 114,  // Apr
    77, 97, 121,   // May
    74, 117, 110,  // Jun
    74, 117, 108,  // Jul
    65, 117, 103,  // Aug
    83, 101, 112,  // Sep
    79, 99, 116,   // Oct
    78, 111, 118,  // Nov
    68, 101, 99,   // Dec
]);

export default {
    linearTicks,
    logTicks,
    timeTicks,
    thinLabels,
    formatNumber,
    formatCurrency,
    formatTime,
    TIME_UNIT,
};