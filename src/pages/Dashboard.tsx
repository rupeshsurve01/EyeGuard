import StatCard from "../components/StatCard";
import WellnessCard from "../components/WellnessCard";
import ActivityChart from "../components/ActivityChart";
import { useEffect, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { useActivityMonitor } from "../hooks/useActivityMonitor";

function Dashboard() {
const {
  idleSeconds,
  isActive,
  activeSeconds,
  sessionSeconds,
} = useActivityMonitor();

  const activityData = [
    { time: "9 AM", value: 5 },
    { time: "10 AM", value: 45 },
    { time: "11 AM", value: 70 },
    { time: "12 PM", value: 35 },
    { time: "1 PM", value: 20 },
    { time: "2 PM", value: 60 },
    { time: "3 PM", value: 80 },
    { time: "4 PM", value: 50 },
  ];

  const checkIdleTime = async () => {
    if (!isTauri()) {
      console.log(
        "Idle detection is only available in the EyeGuard desktop app.",
      );
      return;
    }

    const idleSeconds = await invoke<number>("get_idle_time");

    console.log(`Idle time: ${idleSeconds} seconds`);
  };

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

  useEffect(() => {
    if (!isTauri()) {
      return;
    }

    const checkActivity = async () => {
      try {
        const idle = await invoke<number>("get_idle_time");

        setIdleSeconds(idle);

        // Consider the user idle after 60 seconds
        setIsActive(idle < 60);
      } catch (error) {
        console.error("Failed to get idle time:", error);
      }
    };

    checkActivity();

    const interval = setInterval(checkActivity, 1000);

    return () => clearInterval(interval);
  }, []);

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

      <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
        <StatCard
          icon="🖥️"
          label="Screen Time"
          value="2h 34m"
          description="Total active computer time"
          status="Today"
          statusClass="bg-blue-500/10 text-blue-400"
          hoverClass="hover:border-blue-500/40"
          iconClass="bg-blue-500/10"
        />

        <StatCard
          icon="☕"
          label="Breaks Taken"
          value="3"
          description="Breaks completed today"
          status="Good"
          statusClass="bg-green-500/10 text-green-400"
          hoverClass="hover:border-green-500/40"
          iconClass="bg-green-500/10"
        />

        <StatCard
          icon="⏱️"
          label="Next Break"
          value="12 min"
          description="Recommended break time"
          status="Soon"
          statusClass="bg-yellow-500/10 text-yellow-400"
          hoverClass="hover:border-yellow-500/40"
          iconClass="bg-yellow-500/10"
        />
      </div>

      {/* Today's Activity */}
      <ActivityChart data={activityData} />
      <div className="mt-2 text-sm text-slate-400">
        Active time: {activeSeconds}s
      </div>

      <div className="mt-2 text-sm text-slate-400">
  Continuous session: {formatDuration(sessionSeconds)}
</div>

      {/* Wellness Status */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <WellnessCard
          icon="👁️"
          title="20-20-20 Rule"
          description="Regular eye-rest reminders"
          nextReminder="In 12 minutes"
          interval="20 minutes"
          iconClass="bg-blue-500/10"
        />

        <WellnessCard
          icon="💧"
          title="Hydration Reminder"
          description="Stay hydrated while working"
          nextReminder="In 28 minutes"
          interval="30 minutes"
          iconClass="bg-cyan-500/10"
        />
      </div>
    </div>
  );
}

export default Dashboard;
