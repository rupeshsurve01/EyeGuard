function ratio(numerator: number, denominator: number) {
  return denominator === 0 ? null : numerator / denominator;
}

// Blink events have no meaningful true-negative count. Presence labels do.
export function classification(tp: number, fp: number, fn: number, tn?: number) {
  const counts = tn === undefined ? [tp, fp, fn] : [tp, fp, fn, tn];
  if (!counts.every(n => Number.isSafeInteger(n) && n >= 0)) throw new Error("Invalid event count");
  return {
    tp, fp, fn, tn,
    precision: ratio(tp, tp + fp),
    recall: ratio(tp, tp + fn),
    f1: ratio(2 * tp, 2 * tp + fp + fn),
    accuracy: tn === undefined ? null : ratio(tp + tn, tp + tn + fp + fn),
  };
}

// Signed errors are estimate minus reference. Null means the estimate was unavailable.
export function errorStats(errors: readonly (number | null)[]) {
  let measured = 0, sum = 0, absolute = 0, squares = 0, max = 0;
  for (const error of errors) {
    if (error === null) continue;
    if (!Number.isFinite(error)) throw new Error("Invalid error value");
    measured++;
    sum += error;
    absolute += Math.abs(error);
    squares += error * error;
    max = Math.max(max, Math.abs(error));
  }
  return {
    measured,
    coverage: ratio(measured, errors.length),
    bias: ratio(sum, measured),
    mae: ratio(absolute, measured),
    rmse: measured ? Math.sqrt(squares / measured) : null,
    maxAbsolute: measured ? max : null,
  };
}
