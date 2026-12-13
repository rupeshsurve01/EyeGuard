// Engineering goals only. Ratios are fractions in [0, 1].
export const defaultToleranceMs = 150;
export const targets = {
  blinkPrecision: { min: 0.95 },
  blinkRecall: { min: 0.95 },
  blinkF1: { min: 0.95 },
  distanceMaeCm: { max: 5 },
  presenceAccuracy: { min: 0.98 },
  absenceInferenceReduction: { min: 0.60 },
  recoveryMs: { max: 1000 },
  externalCameraBytes: { max: 0 },
} as const;

export function assess(value: number | null, target: { min: number } | { max: number }) {
  if (value === null) return "unmeasured";
  if (!Number.isFinite(value)) throw new Error("Invalid measurement");
  const passed = "min" in target ? value >= target.min : value <= target.max;
  return passed ? "pass" : "fail";
}
