import type { FaceLandmarkerResult } from "@mediapipe/tasks-vision";
import { eyeGaps } from "./blinkCounter.ts";

// The live camera and offline replay use the same model and confidence settings.
export async function loadBlinkModel(baseUrl: string, cancelled: () => boolean) {
  const { FaceLandmarker, FilesetResolver } = await import("@mediapipe/tasks-vision");
  const base = baseUrl + "mediapipe";
  const files = await FilesetResolver.forVisionTasks(base + "/wasm");
  if (cancelled()) return;
  const model = await FaceLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: base + "/face_landmarker.task", delegate: "CPU" },
    runningMode: "VIDEO",
    numFaces: 1,
    outputFaceBlendshapes: true,
    outputFacialTransformationMatrixes: true,
    minFaceDetectionConfidence: 0.6,
    minFacePresenceConfidence: 0.6,
    minTrackingConfidence: 0.6,
  });
  if (cancelled()) {
    model.close();
    return;
  }
  return model;
}

export function readEyes(result: Pick<FaceLandmarkerResult, "faceLandmarks" | "faceBlendshapes"> &
    Partial<Pick<FaceLandmarkerResult, "facialTransformationMatrixes">>,
  width: number, height: number, tooDark: boolean) {
  const face = result.faceLandmarks[0];
  const scores = result.faceBlendshapes[0]?.categories;
  const left = scores?.find(score => score.categoryName === "eyeBlinkLeft")?.score ?? null;
  const right = scores?.find(score => score.categoryName === "eyeBlinkRight")?.score ?? null;
  const gaps = face ? eyeGaps(face, width, height) : undefined;
  // Reuse the same face direction as viewing distance. Only the change in
  // vertical angle matters, so the camera's mounting angle is irrelevant.
  const axis = result.facialTransformationMatrixes?.[0]?.data;
  const pitch = axis?.length === 16 && Math.hypot(axis[9], axis[10]) > 0
    ? Math.atan2(axis[9], axis[10]) : undefined;
  if (!face || left === null || right === null || tooDark) {
    return { usable: false as const, face, left, right, gaps };
  }
  return { usable: true as const, face, left, right, gaps, pitch };
}
