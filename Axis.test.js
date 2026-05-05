import { describe, it, expect } from 'vitest';
import {
    linearTicks,
    logTicks,
    timeTicks,
    thinLabels,
    formatNumber,
    formatCurrency,
    formatTime,
    TIME_UNIT
} from './Axis.js';

const decode = (buf, n) => String.fromCharCode(...buf.subarray(0, n));

describe('@zakkster/lite-axis', () => {

    // ────────────────────────────────────────────────────────────────────
    // linearTicks
    // ────────────────────────────────────────────────────────────────────
    describe('linearTicks', () => {
        it('generates extended ticks rounded to nice numbers', () => {
            const out = new Float64Array(10);
            const count = linearTicks(12, 87, 5, out, 'extend');
            expect(count).toBe(6);
            expect(Array.from(out.subarray(0, count))).toEqual([0, 20, 40, 60, 80, 100]);
        });

        it('strictly bounds inside [min, max] when mode=inside', () => {
            const out = new Float64Array(10);
            const count = linearTicks(12, 87, 5, out, 'inside');
            expect(count).toBe(4);
            expect(out[0]).toBe(20);
            expect(out[count - 1]).toBe(80);
        });

        it('defaults to extend mode when mode argument is omitted', () => {
            const out = new Float64Array(10);
            const a = linearTicks(12, 87, 5, out);
            const a_ticks = Array.from(out.subarray(0, a));
            const b = linearTicks(12, 87, 5, out, 'extend');
            const b_ticks = Array.from(out.subarray(0, b));
            expect(a_ticks).toEqual(b_ticks);
        });

        it('handles negative ranges symmetrically', () => {
            const out = new Float64Array(10);
            const count = linearTicks(-50, 50, 5, out, 'extend');
            expect(Array.from(out.subarray(0, count))).toEqual([-60, -40, -20, 0, 20, 40, 60]);
        });

        it('cleans up floating-point artifacts (no 0.30000000000000004)', () => {
            const out = new Float64Array(10);
            const count = linearTicks(0, 0.5, 5, out, 'extend');
            const ticks = Array.from(out.subarray(0, count));
            // Each tick should be exactly representable to 1 decimal, not e.g. 0.30000000000000004
            for (const t of ticks) {
                expect(t).toBe(Math.round(t * 10) / 10);
            }
            expect(ticks).toEqual([0, 0.1, 0.2, 0.3, 0.4, 0.5]);
        });

        it('swaps reversed bounds internally', () => {
            const out = new Float64Array(10);
            const a = linearTicks(0, 100, 5, out);
            const a_ticks = Array.from(out.subarray(0, a));
            const b = linearTicks(100, 0, 5, out);
            const b_ticks = Array.from(out.subarray(0, b));
            expect(a_ticks).toEqual(b_ticks);
        });

        it('emits a single tick when min === max', () => {
            const out = new Float64Array(10);
            const count = linearTicks(42, 42, 5, out);
            expect(count).toBe(1);
            expect(out[0]).toBe(42);
        });

        it('emits a single tick when target < 2', () => {
            const out = new Float64Array(10);
            const count = linearTicks(0, 100, 1, out);
            expect(count).toBe(1);
            expect(out[0]).toBe(0); // min
        });

        it('returns 0 when out buffer is empty and bounds are degenerate', () => {
            const out = new Float64Array(0);
            const count = linearTicks(42, 42, 5, out);
            expect(count).toBe(0);
        });

        it('truncates silently when out buffer is too small', () => {
            const out = new Float64Array(3);
            const count = linearTicks(0, 100, 10, out);
            expect(count).toBe(3);
        });

        it('treats non-finite bounds as degenerate', () => {
            const out = new Float64Array(10);
            const a = linearTicks(NaN, 100, 5, out);
            expect(a).toBe(1); // emits the (NaN) min and stops
            const b = linearTicks(0, Infinity, 5, out);
            expect(b).toBe(1);
        });
    });

    // ────────────────────────────────────────────────────────────────────
    // logTicks
    // ────────────────────────────────────────────────────────────────────
    describe('logTicks', () => {
        it('emits decade boundaries when minor=false', () => {
            const out = new Float64Array(10);
            const count = logTicks(0.5, 1500, 5, out, false);
            expect(count).toBe(4);
            expect(Array.from(out.subarray(0, count))).toEqual([1, 10, 100, 1000]);
        });

        it('emits 2× and 5× sub-ticks when minor=true and decades fit', () => {
            const out = new Float64Array(20);
            const count = logTicks(10, 100, 10, out, true);
            expect(Array.from(out.subarray(0, count))).toEqual([10, 20, 50, 100]);
        });

        it('sparse-skips decades when target is below decade count', () => {
            const out = new Float64Array(20);
            // 11 decades (1 to 1e10), target=5 → skip every 2 decades
            const count = logTicks(1, 1e10, 5, out, false);
            const ticks = Array.from(out.subarray(0, count));
            expect(ticks).toEqual([1, 100, 10000, 1000000, 100000000, 10000000000]);
        });

        it('silently ignores minor flag when sparse-skipping', () => {
            const out = new Float64Array(20);
            const a = logTicks(1, 1e10, 5, out, false);
            const a_ticks = Array.from(out.subarray(0, a));
            const b = logTicks(1, 1e10, 5, out, true);
            const b_ticks = Array.from(out.subarray(0, b));
            expect(b_ticks).toEqual(a_ticks);
        });

        it('returns 0 when min <= 0', () => {
            const out = new Float64Array(10);
            expect(logTicks(0, 100, 5, out)).toBe(0);
            expect(logTicks(-10, 100, 5, out)).toBe(0);
        });

        it('returns 0 when bounds are non-finite', () => {
            const out = new Float64Array(10);
            expect(logTicks(NaN, 100, 5, out)).toBe(0);
            expect(logTicks(1, Infinity, 5, out)).toBe(0);
        });

        it('swaps reversed bounds internally', () => {
            const out = new Float64Array(10);
            const a = logTicks(1, 1000, 5, out);
            const a_ticks = Array.from(out.subarray(0, a));
            const b = logTicks(1000, 1, 5, out);
            const b_ticks = Array.from(out.subarray(0, b));
            expect(b_ticks).toEqual(a_ticks);
        });

        it('handles exact decade boundaries cleanly', () => {
            const out = new Float64Array(10);
            const count = logTicks(1, 1000, 5, out, false);
            expect(Array.from(out.subarray(0, count))).toEqual([1, 10, 100, 1000]);
        });

        it('handles sub-decimal decades', () => {
            const out = new Float64Array(10);
            const count = logTicks(0.001, 1, 5, out, false);
            expect(Array.from(out.subarray(0, count))).toEqual([0.001, 0.01, 0.1, 1]);
        });
    });

    // ────────────────────────────────────────────────────────────────────
    // timeTicks
    // ────────────────────────────────────────────────────────────────────
    describe('timeTicks', () => {
        it('picks SECOND interval for a short span', () => {
            const out = new Float64Array(10);
            const res = timeTicks(0, 5000, 5, out);
            expect(res.unit).toBe(TIME_UNIT.SECOND);
            expect(out[0]).toBe(0);
            expect(out[1]).toBe(1000);
        });

        it('picks HOUR interval for a 6h span', () => {
            const out = new Float64Array(10);
            const res = timeTicks(0, 6 * 3600 * 1000, 6, out);
            expect(res.unit).toBe(TIME_UNIT.HOUR);
            expect(res.count).toBe(7);
        });

        it('picks DAY interval for a multi-day span', () => {
            const out = new Float64Array(20);
            const dayMs = 24 * 3600 * 1000;
            const minMs = Date.UTC(2024, 0, 1);
            const res = timeTicks(minMs, minMs + 5 * dayMs, 5, out);
            expect(res.unit).toBe(TIME_UNIT.DAY);
            expect(res.count).toBe(6);
        });

        it('handles calendar boundaries for months', () => {
            const out = new Float64Array(10);
            const minMs = Date.UTC(2024, 0, 1);
            const maxMs = Date.UTC(2024, 6, 1);
            const res = timeTicks(minMs, maxMs, 6, out);
            expect(res.unit).toBe(TIME_UNIT.MONTH);
            expect(res.count).toBe(7);
        });

        it('picks YEAR interval for a multi-decade span', () => {
            const out = new Float64Array(20);
            const minMs = Date.UTC(1990, 0, 1);
            const maxMs = Date.UTC(2030, 0, 1);
            const res = timeTicks(minMs, maxMs, 5, out);
            expect(res.unit).toBe(TIME_UNIT.YEAR);
            expect(res.count).toBeGreaterThan(0);
            // Each tick should land on Jan 1
            for (let i = 0; i < res.count; i++) {
                const d = new Date(out[i]);
                expect(d.getUTCMonth()).toBe(0);
                expect(d.getUTCDate()).toBe(1);
            }
        });

        it('emits a single tick when minMs === maxMs', () => {
            const out = new Float64Array(10);
            const res = timeTicks(1000, 1000, 5, out);
            expect(res.count).toBe(1);
            expect(out[0]).toBe(1000);
        });

        it('treats non-finite bounds as degenerate (single fallback tick)', () => {
            const out = new Float64Array(10);
            const res = timeTicks(NaN, 1000, 5, out);
            expect(res.count).toBe(1);
        });

        it('swaps reversed bounds internally', () => {
            const out = new Float64Array(10);
            const a = timeTicks(0, 5000, 5, out);
            const aCount = a.count;
            const aTicks = Array.from(out.subarray(0, aCount));
            const b = timeTicks(5000, 0, 5, out);
            expect(b.count).toBe(aCount);
            expect(Array.from(out.subarray(0, b.count))).toEqual(aTicks);
        });

        it('returns the same shared object across calls (mutation contract)', () => {
            const out = new Float64Array(10);
            const r1 = timeTicks(0, 5000, 5, out);
            const r2 = timeTicks(0, 6 * 3600 * 1000, 6, out);
            expect(r1).toBe(r2); // identity — shared object
            // r1's fields now reflect the second call (documented behavior)
            expect(r1.unit).toBe(TIME_UNIT.HOUR);
        });
    });

    // ────────────────────────────────────────────────────────────────────
    // thinLabels
    // ────────────────────────────────────────────────────────────────────
    describe('thinLabels', () => {
        it('culls overlapping labels regardless of pixel direction', () => {
            const ticks = new Float64Array([10, 20, 30, 40]);
            const pixels = new Float64Array([400, 380, 320, 310]); // descending
            const out = new Int32Array(4);
            const count = thinLabels(ticks, 4, pixels, 50, out);
            expect(count).toBe(2);
            expect(out[0]).toBe(0);
            expect(out[1]).toBe(2);
        });

        it('keeps all labels when spacing is comfortable', () => {
            const ticks = new Float64Array([1, 2, 3, 4]);
            const pixels = new Float64Array([0, 100, 200, 300]);
            const out = new Int32Array(4);
            const count = thinLabels(ticks, 4, pixels, 50, out);
            expect(count).toBe(4);
            expect(Array.from(out.subarray(0, 4))).toEqual([0, 1, 2, 3]);
        });

        it('keeps only the first label when everything overlaps', () => {
            const ticks = new Float64Array([1, 2, 3, 4]);
            const pixels = new Float64Array([0, 1, 2, 3]);
            const out = new Int32Array(4);
            const count = thinLabels(ticks, 4, pixels, 50, out);
            expect(count).toBe(1);
            expect(out[0]).toBe(0);
        });

        it('returns 0 when count is 0', () => {
            const out = new Int32Array(4);
            expect(thinLabels(new Float64Array(0), 0, new Float64Array(0), 10, out)).toBe(0);
        });

        it('keeps the only tick when count is 1', () => {
            const ticks = new Float64Array([5]);
            const pixels = new Float64Array([100]);
            const out = new Int32Array(4);
            expect(thinLabels(ticks, 1, pixels, 50, out)).toBe(1);
            expect(out[0]).toBe(0);
        });

        it('returns 0 when pixels.length < count (contract violation)', () => {
            const ticks = new Float64Array([1, 2, 3, 4]);
            const pixels = new Float64Array([0, 50]); // too short
            const out = new Int32Array(4);
            expect(thinLabels(ticks, 4, pixels, 30, out)).toBe(0);
        });

        it('returns 0 when outIndices is empty', () => {
            const ticks = new Float64Array([1, 2]);
            const pixels = new Float64Array([0, 100]);
            const out = new Int32Array(0);
            expect(thinLabels(ticks, 2, pixels, 30, out)).toBe(0);
        });

        it('stops writing when outIndices fills up mid-walk', () => {
            const ticks = new Float64Array([1, 2, 3, 4]);
            const pixels = new Float64Array([0, 100, 200, 300]);
            const out = new Int32Array(2); // only room for 2
            const count = thinLabels(ticks, 4, pixels, 50, out);
            expect(count).toBe(2);
            expect(out[0]).toBe(0);
            expect(out[1]).toBe(1);
        });
    });

    // ────────────────────────────────────────────────────────────────────
    // formatNumber
    // ────────────────────────────────────────────────────────────────────
    describe('formatNumber', () => {
        it('formats integers', () => {
            const out = new Uint8Array(10);
            const n = formatNumber(42, 0, out, 0);
            expect(decode(out, n)).toBe('42');
        });

        it('formats negative numbers with a minus sign', () => {
            const out = new Uint8Array(10);
            const n = formatNumber(-12.56, 1, out, 0);
            expect(decode(out, n)).toBe('-12.6');
        });

        it('formats zero with decimals', () => {
            const out = new Uint8Array(10);
            const n = formatNumber(0, 2, out, 0);
            expect(decode(out, n)).toBe('0.00');
        });

        it('rounds carry-over correctly (99.999 → "100.00")', () => {
            const out = new Uint8Array(10);
            const n = formatNumber(99.999, 2, out, 0);
            expect(decode(out, n)).toBe('100.00');
        });

        it('rounds negative carry-over correctly', () => {
            const out = new Uint8Array(10);
            const n = formatNumber(-0.05, 1, out, 0);
            // Math.round(0.5) → 1, so -0.05 → -0.1
            expect(decode(out, n)).toBe('-0.1');
        });

        it('writes leading zeros in the decimal part', () => {
            const out = new Uint8Array(10);
            const n = formatNumber(7.005, 3, out, 0);
            expect(decode(out, n)).toBe('7.005');
        });

        it('returns 0 on NaN', () => {
            const out = new Uint8Array(10);
            expect(formatNumber(NaN, 2, out, 0)).toBe(0);
        });

        it('returns 0 on Infinity and -Infinity', () => {
            const out = new Uint8Array(10);
            expect(formatNumber(Infinity, 2, out, 0)).toBe(0);
            expect(formatNumber(-Infinity, 2, out, 0)).toBe(0);
        });

        it('writes at the requested offset', () => {
            const out = new Uint8Array(10);
            out.fill(35); // '#' marker
            const n = formatNumber(42, 0, out, 3);
            expect(n).toBe(2);
            expect(decode(out, 5)).toBe('###42');
        });

        it('returns 0 when the buffer is exhausted before any digit fits', () => {
            const out = new Uint8Array(0);
            expect(formatNumber(42, 0, out, 0)).toBe(0);
        });
    });

    // ────────────────────────────────────────────────────────────────────
    // formatCurrency
    // ────────────────────────────────────────────────────────────────────
    describe('formatCurrency', () => {
        it('formats with a $ prefix', () => {
            const out = new Uint8Array(10);
            const n = formatCurrency(42, 36, 0, out, 0);
            expect(decode(out, n)).toBe('$42');
        });

        it('formats decimals after the symbol', () => {
            const out = new Uint8Array(10);
            const n = formatCurrency(1234.5, 36, 2, out, 0);
            expect(decode(out, n)).toBe('$1234.50');
        });

        it('accepts arbitrary single-byte symbols', () => {
            // 35 = '#', 64 = '@'
            const out = new Uint8Array(10);
            expect(decode(out, formatCurrency(7, 35, 0, out, 0))).toBe('#7');
            expect(decode(out, formatCurrency(7, 64, 0, out, 0))).toBe('@7');
        });

        it('returns 0 on NaN and signals "do not render"', () => {
            const out = new Uint8Array(10);
            const n = formatCurrency(NaN, 36, 2, out, 0);
            expect(n).toBe(0);
            // Documented: symbol byte may have leaked into out[0]; caller MUST
            // respect the return value and not render.
        });

        it('returns 0 when the buffer is exhausted before the symbol fits', () => {
            const out = new Uint8Array(0);
            expect(formatCurrency(42, 36, 0, out, 0)).toBe(0);
        });
    });

    // ────────────────────────────────────────────────────────────────────
    // formatTime
    // ────────────────────────────────────────────────────────────────────
    describe('formatTime', () => {
        // 14:30:45 UTC, March 15 2024
        const ms = Date.UTC(2024, 2, 15, 14, 30, 45);

        it('formats SECOND/MILLISECOND as HH:MM:SS', () => {
            const out = new Uint8Array(10);
            expect(decode(out, formatTime(ms, TIME_UNIT.SECOND, out, 0))).toBe('14:30:45');
            expect(decode(out, formatTime(ms, TIME_UNIT.MILLISECOND, out, 0))).toBe('14:30:45');
        });

        it('formats MINUTE/HOUR as HH:MM', () => {
            const out = new Uint8Array(10);
            expect(decode(out, formatTime(ms, TIME_UNIT.MINUTE, out, 0))).toBe('14:30');
            expect(decode(out, formatTime(ms, TIME_UNIT.HOUR, out, 0))).toBe('14:30');
        });

        it('formats DAY/WEEK as MM/DD with zero padding', () => {
            const out = new Uint8Array(10);
            expect(decode(out, formatTime(ms, TIME_UNIT.DAY, out, 0))).toBe('03/15');
            expect(decode(out, formatTime(ms, TIME_UNIT.WEEK, out, 0))).toBe('03/15');
        });

        it('formats MONTH as "MMM YY"', () => {
            const out = new Uint8Array(10);
            expect(decode(out, formatTime(ms, TIME_UNIT.MONTH, out, 0))).toBe('Mar 24');
        });

        it('formats YEAR as 4 digits', () => {
            const out = new Uint8Array(10);
            expect(decode(out, formatTime(ms, TIME_UNIT.YEAR, out, 0))).toBe('2024');
        });

        it('formats correctly for every month name', () => {
            const expected = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
                              'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
            const out = new Uint8Array(10);
            for (let m = 0; m < 12; m++) {
                const t = Date.UTC(2024, m, 1);
                const n = formatTime(t, TIME_UNIT.MONTH, out, 0);
                expect(decode(out, n).slice(0, 3)).toBe(expected[m]);
            }
        });

        it('writes at the requested offset', () => {
            const out = new Uint8Array(20);
            out.fill(35); // '#'
            const n = formatTime(ms, TIME_UNIT.MINUTE, out, 3);
            expect(decode(out, 3 + n)).toBe('###14:30');
        });

        it('succeeds when the buffer is exactly the right size for MONTH (regression)', () => {
            // Regression test for MONTH off-by-one: previously failed when
            // out.length === offset + 6. After fix, exactly-sized buffer works.
            const out = new Uint8Array(6);
            const n = formatTime(ms, TIME_UNIT.MONTH, out, 0);
            expect(n).toBe(6);
            expect(decode(out, n)).toBe('Mar 24');
        });

        it('succeeds when MONTH is written at a tight offset', () => {
            const out = new Uint8Array(10);
            const n = formatTime(ms, TIME_UNIT.MONTH, out, 4);
            expect(n).toBe(6);
            expect(decode(out.subarray(4), n)).toBe('Mar 24');
        });

        it('succeeds when YEAR buffer is exactly 4 bytes', () => {
            const out = new Uint8Array(4);
            const n = formatTime(ms, TIME_UNIT.YEAR, out, 0);
            expect(n).toBe(4);
            expect(decode(out, n)).toBe('2024');
        });

        it('returns 0 on NaN ms', () => {
            const out = new Uint8Array(10);
            expect(formatTime(NaN, TIME_UNIT.MINUTE, out, 0)).toBe(0);
        });

        it('returns 0 on unknown unit', () => {
            const out = new Uint8Array(10);
            expect(formatTime(ms, 99, out, 0)).toBe(0);
        });

        it('zero-pads single-digit hours/minutes/days', () => {
            const t = Date.UTC(2024, 0, 5, 3, 7, 9);
            const out = new Uint8Array(10);
            expect(decode(out, formatTime(t, TIME_UNIT.SECOND, out, 0))).toBe('03:07:09');
            expect(decode(out, formatTime(t, TIME_UNIT.MINUTE, out, 0))).toBe('03:07');
            expect(decode(out, formatTime(t, TIME_UNIT.DAY, out, 0))).toBe('01/05');
        });
    });

    // ────────────────────────────────────────────────────────────────────
    // TIME_UNIT enum
    // ────────────────────────────────────────────────────────────────────
    describe('TIME_UNIT', () => {
        it('exposes the expected enum values in ascending order', () => {
            expect(TIME_UNIT.MILLISECOND).toBe(0);
            expect(TIME_UNIT.SECOND).toBe(1);
            expect(TIME_UNIT.MINUTE).toBe(2);
            expect(TIME_UNIT.HOUR).toBe(3);
            expect(TIME_UNIT.DAY).toBe(4);
            expect(TIME_UNIT.WEEK).toBe(5);
            expect(TIME_UNIT.MONTH).toBe(6);
            expect(TIME_UNIT.YEAR).toBe(7);
        });
    });

    // ────────────────────────────────────────────────────────────────────
    // Integration: tick → format pipeline
    // ────────────────────────────────────────────────────────────────────
    describe('integration: tick → format pipeline', () => {
        it('produces renderable labels end-to-end for a time axis', () => {
            const out = new Float64Array(20);
            const buf = new Uint8Array(16);
            const minMs = Date.UTC(2024, 0, 1);
            const maxMs = Date.UTC(2024, 6, 1);
            const res = timeTicks(minMs, maxMs, 6, out);

            const labels = [];
            for (let i = 0; i < res.count; i++) {
                const n = formatTime(out[i], res.unit, buf, 0);
                expect(n).toBeGreaterThan(0);
                labels.push(decode(buf, n));
            }
            // First label should be Jan, last should be Jul.
            expect(labels[0].startsWith('Jan')).toBe(true);
            expect(labels[labels.length - 1].startsWith('Jul')).toBe(true);
        });

        it('thins overlapping linear-axis labels for a tight viewport', () => {
            const ticks = new Float64Array(20);
            const px = new Float64Array(20);
            const idx = new Int32Array(20);
            const n = linearTicks(0, 100, 11, ticks);
            // Map 0..100 to a 200px wide axis (10 ticks at 20px apart)
            for (let i = 0; i < n; i++) px[i] = (ticks[i] / 100) * 200;
            // Require 50px between labels
            const kept = thinLabels(ticks, n, px, 50, idx);
            // Expect at most ceil(200/50) + 1 = 5 labels kept
            expect(kept).toBeLessThanOrEqual(5);
            // First tick is always kept
            expect(idx[0]).toBe(0);
        });
    });
});
