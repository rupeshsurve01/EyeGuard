import type { PrivacyChoices } from "./privacy";
import type { StartupMode } from "../startup";

export type SetupDraft = {
  camera: boolean;
  history: boolean;
  notifications: boolean;
  launch: boolean;
};

export type SetupResult = { choices: PrivacyChoices; notifications?: boolean };

export function initialSetup(notifications: boolean): SetupDraft {
  return { camera: true, history: true, notifications, launch: false };
}

export function launchesAtSignIn(mode: StartupMode | null) {
  return mode === "window" || mode === "tray";
}

// No device access or automatic camera consent during setup. Only a camera
// successfully opened on the dashboard can be approved later in Settings.
export async function finishSetup(
  draft: SetupDraft | null,
  current: StartupMode | null,
  register: (enabled: boolean) => Promise<StartupMode>,
): Promise<SetupResult> {
  if (!draft) return { choices: { camera: false, retention: 0 } };
  if (current !== null && draft.launch !== launchesAtSignIn(current)) {
    const actual = await register(draft.launch);
    if (launchesAtSignIn(actual) !== draft.launch) throw new Error("Startup change failed");
  }
  return {
    choices: { camera: draft.camera, retention: draft.history ? -1 : 0 },
    notifications: draft.notifications,
  };
}
