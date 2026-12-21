import { defaultToleranceMs } from "../config/thresholds.ts";

interface Pair {
  actualMs: number;
  detectedMs: number;
  offsetMs: number;
}

interface Plan {
  count: number;
  cost: number;
  last?: { pair: Pair; previous: Plan };
}

function better(a: Plan, b: Plan) {
  if (a.count !== b.count) return a.count > b.count ? a : b;
  return a.cost <= b.cost ? a : b;
}

function validateTimes(times: readonly number[], allowEqual: boolean) {
  for (let i = 0; i < times.length; i++) {
    if (!Number.isFinite(times[i]) || times[i] < 0 ||
        (i > 0 && (times[i] < times[i - 1] || (!allowEqual && times[i] === times[i - 1])))) {
      throw new Error("Expected ordered, non-negative event times");
    }
  }
}

export function matchEvents(actual: readonly number[], detected: readonly number[],
  toleranceMs = defaultToleranceMs) {
  if (!Number.isFinite(toleranceMs) || toleranceMs < 0) throw new Error("Invalid tolerance");
  validateTimes(actual, false);
  validateTimes(detected, true);

  // Each prefix can skip either event or pair both. Maximise matches first, then
  // minimise total absolute timing error. Nearest-first can steal a later match.
  const row = new Array<Plan>(detected.length + 1).fill({ count: 0, cost: 0 });
  for (const actualMs of actual) {
    let diagonal = row[0];
    for (let j = 1; j < row.length; j++) {
      const above = row[j];
      let best = better(above, row[j - 1]);
      const detectedMs = detected[j - 1];
      const offsetMs = detectedMs - actualMs;
      if (Math.abs(offsetMs) <= toleranceMs) {
        best = better(best, {
          count: diagonal.count + 1,
          cost: diagonal.cost + Math.abs(offsetMs),
          last: { pair: { actualMs, detectedMs, offsetMs }, previous: diagonal },
        });
      }
      row[j] = best;
      diagonal = above;
    }
  }
  const pairs: Pair[] = [];
  let plan = row[detected.length];
  while (plan.last) {
    pairs.push(plan.last.pair);
    plan = plan.last.previous;
  }
  pairs.reverse();

  // Consume repeated detection times individually so duplicates remain false positives.
  function unmatched(times: readonly number[], key: "actualMs" | "detectedMs") {
    const remaining: number[] = [];
    let index = 0;
    for (const time of times) {
      if (time === pairs[index]?.[key]) index++;
      else remaining.push(time);
    }
    return remaining;
  }
  return { pairs, missedMs: unmatched(actual, "actualMs"), extraMs: unmatched(detected, "detectedMs") };
}
