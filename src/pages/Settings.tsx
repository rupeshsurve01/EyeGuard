import { useState } from "react";

interface SettingsProps {
  notificationsEnabled: boolean;
  onToggleNotifications: () => void;
}

function Settings({ notificationsEnabled, onToggleNotifications }: SettingsProps) {
  const [startWithSystem, setStartWithSystem] = useState(false);
  const [webcamMonitoring, setWebcamMonitoring] = useState(false);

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
          <SettingRow
            title="Start with system"
            description="Launch EyeGuard automatically when your computer starts."
            enabled={startWithSystem}
            onToggle={() => setStartWithSystem(!startWithSystem)}
          />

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
            Control optional camera-based wellness features.
          </p>
        </div>

        <div className="divide-y divide-slate-800">
          <SettingRow
            title="Webcam monitoring"
            description="Allow EyeGuard to use your webcam for optional blink and posture detection."
            enabled={webcamMonitoring}
            onToggle={() => setWebcamMonitoring(!webcamMonitoring)}
          />
        </div>

        <div className="m-6 rounded-xl border border-yellow-500/20 bg-yellow-500/5 p-4">
          <p className="text-sm font-medium text-yellow-400">
            Privacy first
          </p>

          <p className="mt-1 text-sm leading-6 text-slate-400">
            Webcam monitoring is optional. EyeGuard should process
            camera data locally and should not record or upload
            camera footage.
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
  onToggle: () => void;
}

function SettingRow({
  title,
  description,
  enabled,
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
        onClick={onToggle}
        className={`relative h-6 w-11 shrink-0 rounded-full transition ${
          enabled ? "bg-blue-600" : "bg-slate-700"
        }`}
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
