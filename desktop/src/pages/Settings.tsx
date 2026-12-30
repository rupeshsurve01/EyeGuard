import { useEffect, useState, useSyncExternalStore } from "react";
import { appearance } from "../appearance";
import { HistoryControls, usePrivacy } from "../components/Privacy";
import { invoke, isTauri } from "@tauri-apps/api/core";

interface SettingsProps {
  notificationsEnabled: boolean;
  onToggleNotifications: () => void;
}

function Settings({ notificationsEnabled, onToggleNotifications }: SettingsProps) {
  const { choices, update } = usePrivacy();
  const [startup, setStartup] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [startupError, setStartupError] = useState("");

  useEffect(() => {
    if (!isTauri()) return;
    let active = true;
    void invoke<boolean>("start_with_system", { enabled: null }).then(
      value => { if (active) setStartup(value); },
      error => { if (active) setStartupError(String(error)); },
    );
    return () => { active = false; };
  }, []);

  async function toggleStartup() {
    if (startup === null || saving) return;
    setSaving(true);
    setStartupError("");
    try {
      setStartup(await invoke<boolean>("start_with_system", { enabled: !startup }));
    } catch (error) {
      setStartupError(String(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <header className="page-head">
        <div><h1>Settings</h1><p>Choose how BlinkSentry looks and works on this PC.</p></div>
      </header>
      <div className="options-list">
      <AppearancePicker />
      <section className="surface settings-group">
        <h2>General</h2>
        <div className="divide-y divide-slate-800">
          {isTauri() && (
            <div>
              <SettingRow
                title="Start with system"
                description="Open BlinkSentry when you sign in to Windows. The camera stays off. Windows Startup Apps can override this setting."
                enabled={startup === true}
                disabled={startup === null || saving}
                onToggle={toggleStartup}
              />
              {startupError && <p className="px-6 pb-4 text-sm" role="status">{startupError}</p>}
            </div>
          )}

          <SettingRow
            title="Desktop notifications"
            description="Show quiet reminders over other apps for five seconds. You can click through them."
            enabled={notificationsEnabled}
            onToggle={onToggleNotifications}
          />
        </div>
      </section>
      <section className="surface settings-group">
        <h2>Privacy</h2>
        <div className="border-b border-slate-800">
          <SettingRow
            title="Camera features"
            description="Count blinks and estimate distance on this PC. You start the camera manually. Turning this off stops it."
            enabled={choices.camera}
            onToggle={() => update({ ...choices, camera: !choices.camera })}
          />
        </div>
        <HistoryControls />
      </section>
      <section className="surface">
        <h2 className="sr-only">About BlinkSentry</h2>
        <div className="brand"><img className="brand-eye" src="/blinksentry.png" alt="" />BlinkSentry</div>

        <div className="mt-4 space-y-2 text-sm text-slate-400">
          <p>
            Version <span className="text-slate-300">0.1.0</span>
          </p>

          <p>
            Blink monitoring, viewing distance estimates and break reminders, all on this PC.
          </p>
        </div>
      </section>
      </div>
    </div>
  );
}

function AppearancePicker() {
  const { mode, temporary } = useSyncExternalStore(appearance.subscribe, appearance.snapshot);
  return (
    <section className="surface appearance">
      <div>
        <h2 id="appearance-title">Appearance</h2>
        <p className="hint" id="appearance-hint">
          {temporary ? "This choice couldn’t be saved. It applies until you quit."
            : "System follows your Windows colour mode."}
        </p>
      </div>
      <div className="theme-options" role="radiogroup" aria-labelledby="appearance-title"
        aria-describedby="appearance-hint">
        {(["system", "light", "dark"] as const).map(option => (
          <label key={option}>
            <input type="radio" name="appearance" value={option} checked={mode === option}
              onChange={() => appearance.select(option)} />
            <span aria-hidden="true" className="theme-preview" data-mode={option}>
              <span className="mini-window" />
            </span>
            <span>{option === "system" ? "System" : option === "light" ? "Light" : "Dark"}</span>
          </label>
        ))}
      </div>
    </section>
  );
}

interface SettingRowProps {
  title: string;
  description: string;
  enabled: boolean;
  disabled?: boolean;
  onToggle: () => void;
}

function SettingRow({
  title,
  description,
  enabled,
  disabled,
  onToggle,
}: SettingRowProps) {
  return (
    <div className="setting-row flex items-center justify-between gap-6">
      <div>
        <h3 className="font-semibold">
          {title}
        </h3>

        <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-400">
          {description}
        </p>
      </div>

      <button
        disabled={disabled}
        onClick={onToggle}
        className="switch"
        role="switch" aria-checked={enabled}
        aria-label={`Toggle ${title}`}
      />
    </div>
  );
}

export default Settings;
