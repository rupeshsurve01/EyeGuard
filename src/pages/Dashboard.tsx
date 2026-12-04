import StatCard from "../components/StatCard";
import WellnessCard from "../components/WellnessCard";
import { useActivityMonitor } from "../hooks/useActivityMonitor";
import { ACTIVITY_CONFIG } from "../config/activity";
import type { Reminder } from "../config/reminders";

type DashboardProps = {
  activity: ReturnType<typeof useActivityMonitor>;
  reminders: Reminder[];
};

function Dashboard({ activity, reminders }: DashboardProps) {
  const { idleSeconds, isActive, activeSeconds, sessionSeconds } = activity;
  const hydrationEnabled =
    reminders.find((reminder) => reminder.id === 2)?.enabled ?? false;
  const stretchBreakEnabled =
    reminders.find((reminder) => reminder.id === 3)?.enabled ?? false;

  const formatDuration = (seconds: number) => {
    const totalSeconds = Math.floor(seconds);

    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const remainingSeconds = totalSeconds % 60;

    if (hours > 0) {
      return `${hours}h ${minutes}m`;
    }

    if (minutes > 0) {
      return `${minutes}m ${remainingSeconds}s`;
    }

    return `${remainingSeconds}s`;
  };

  const secondsUntilBreak = Math.max(
    0,
    ACTIVITY_CONFIG.eyeBreakIntervalSeconds - sessionSeconds,
  );

  const eyeBreakEnabled =
    reminders.find((reminder) => reminder.id === 1)?.enabled ?? false;

  return (
    <div className="space-y-6">
      {/* Welcome Section */}
      <div>
        <p className="text-sm font-medium text-blue-400">Welcome back 👋</p>

        <h1 className="mt-1 text-3xl font-bold text-white">
          Your screen wellness today
        </h1>

        <p className="mt-2 text-slate-400">
          Keep your eyes healthy and take regular breaks while working.
        </p>
      </div>
      <div className="mt-4 flex items-center gap-3">
        <div
          className={`h-3 w-3 rounded-full ${
            isActive ? "bg-green-400" : "bg-yellow-400"
          }`}
        />

        <span className="text-sm text-slate-300">
          {isActive ? "Active" : "Idle"} · Idle for {idleSeconds}s
        </span>
      </div>

      {/* Statistics Cards */}

      <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
        <StatCard
          icon="🖥️"
          label="Active Time"
          value={formatDuration(activeSeconds)}
          description="Active time while EyeGuard is open"
          status="This session"
          statusClass="bg-blue-500/10 text-blue-400"
          hoverClass="hover:border-blue-500/40"
          iconClass="bg-blue-500/10"
        />

        <StatCard
          icon="☕"
          label="Breaks Taken"
          value="—"
          description="Break tracking coming soon"
          status="Not tracked"
          statusClass="bg-slate-700/50 text-slate-300"
          hoverClass="hover:border-green-500/40"
          iconClass="bg-green-500/10"
        />

        <StatCard
          icon="⏱️"
          label="Next Break"
          value={
            !eyeBreakEnabled
              ? "Disabled"
              : secondsUntilBreak === 0
                ? "Take a break"
                : formatDuration(secondsUntilBreak)
          }
          status={
            !eyeBreakEnabled
              ? "Off"
              : secondsUntilBreak === 0
                ? "Due now"
                : "Upcoming"
          }
          description="Based on continuous active time"
          statusClass="bg-yellow-500/10 text-yellow-400"
          hoverClass="hover:border-yellow-500/40"
          iconClass="bg-yellow-500/10"
        />
      </div>

      <div className="mt-2 text-sm text-slate-400">
        Continuous session: {formatDuration(sessionSeconds)}
      </div>

      {/* Wellness Status */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        {eyeBreakEnabled && (
          <WellnessCard
            icon="???"
            title="20-20-20 Rule"
            description="Regular eye-rest reminders"
            nextReminder={
              secondsUntilBreak === 0
                ? "Take a break now"
                : `In ${formatDuration(secondsUntilBreak)}`
            }
            interval="20 minutes"
            iconClass="bg-blue-500/10"
          />
        )}

        {hydrationEnabled && (
          <WellnessCard
            icon="??"
            title="Hydration Reminder"
            description="Stay hydrated while working"
            nextReminder="Scheduling coming soon"
            interval="30 minutes"
            iconClass="bg-cyan-500/10"
          />
        )}

        {stretchBreakEnabled && (
          <WellnessCard
            icon="🧘"
            title="Stretch Break"
            description="Stand up and stretch your body."
            nextReminder="Scheduling coming soon"
            interval="60 minutes"
            iconClass="bg-purple-500/10"
          />
        )}
      </div>
    </div>
  );
}

export default Dashboard;
