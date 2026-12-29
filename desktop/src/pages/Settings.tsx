import { useEffect, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";

interface SettingsProps {
  notificationsEnabled: boolean;
  onToggleNotifications: () => void;
}

function Settings({ notificationsEnabled, onToggleNotifications }: SettingsProps) {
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
    <div className="space-y-6">
      {/* Header */}
      <div>
        <p className="text-sm font-medium text-blue-400">
          Settings
        </p>

        <h1 className="mt-1 text-3xl font-bold text-white">
          EyeGuard settings
        </h1>

        <p className="mt-2 text-slate-400">
          Customize how EyeGuard works on your computer.
        </p>
      </div>

      {/* General */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900">
        <div className="border-b border-slate-800 p-6">
          <h2 className="text-lg font-semibold text-white">
            General
          </h2>

          <p className="mt-1 text-sm text-slate-400">
            Basic application preferences.
          </p>
        </div>

        <div className="divide-y divide-slate-800">
          {isTauri() && (
            <div>
              <SettingRow
                title="Start with system"
                description="Open EyeGuard when you sign in to Windows. The camera stays off. Windows Startup Apps can override this setting."
                enabled={startup === true}
                disabled={startup === null || saving}
                onToggle={toggleStartup}
              />
              {startupError && <p className="px-6 pb-4 text-sm" role="status">{startupError}</p>}
            </div>
          )}

          <SettingRow
            title="Desktop notifications"
            description="Show silent reminders over other apps. They fade away after five seconds and let clicks pass through."
            enabled={notificationsEnabled}
            onToggle={onToggleNotifications}
          />
        </div>
      </div>

      {/* Privacy */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900">
        <div className="border-b border-slate-800 p-6">
          <h2 className="text-lg font-semibold text-white">
            Privacy
          </h2>

          <p className="mt-1 text-sm text-slate-400">
            Use the sidebar to start or stop the camera from any page. Closing hides EyeGuard in the Windows system tray and keeps an active camera on. Locking Windows releases the camera. Unlocking starts a new session only if monitoring was running. Right-click the tray icon to stop the camera or quit.
          </p>
        </div>
        <div className="m-6 rounded-xl border border-yellow-500/20 bg-yellow-500/5 p-4">
          <p className="text-sm font-medium text-yellow-400">
            Privacy first
          </p>

          <p className="mt-1 text-sm leading-6 text-slate-400">
            EyeGuard processes frames locally. It does not record or upload video.
          </p>
        </div>
      </div>

      {/* About */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900 p-6">
        <h2 className="text-lg font-semibold text-white">
          About EyeGuard
        </h2>

        <div className="mt-4 space-y-2 text-sm text-slate-400">
          <p>
            Version <span className="text-slate-300">0.1.0</span>
          </p>

          <p>
            A privacy-focused desktop wellness application for
            healthier screen usage.
          </p>
        </div>
      </div>
    </div>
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
    <div className="flex items-center justify-between gap-6 p-6">
      <div>
        <h3 className="font-medium text-white">
          {title}
        </h3>

        <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-400">
          {description}
        </p>
      </div>

      <button
        disabled={disabled}
        onClick={onToggle}
        className={`relative h-6 w-11 shrink-0 rounded-full transition disabled:opacity-50 ${
          enabled ? "bg-blue-600" : "bg-slate-700"
        }`}
        role="switch" aria-checked={enabled}
        aria-label={`Toggle ${title}`}
      >
        <span
          className={`absolute top-1 h-4 w-4 rounded-full bg-white transition ${
            enabled ? "left-6" : "left-1"
          }`}
        />
      </button>
    </div>
  );
}

export default Settings;
