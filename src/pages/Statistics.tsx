function Statistics() {
  const weeklyData = [
    { day: "Mon", hours: 3.2 },
    { day: "Tue", hours: 4.1 },
    { day: "Wed", hours: 2.8 },
    { day: "Thu", hours: 5.2 },
    { day: "Fri", hours: 3.7 },
    { day: "Sat", hours: 2.4 },
    { day: "Sun", hours: 1.8 },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <p className="text-sm font-medium text-blue-400">
          Statistics
        </p>

        <h1 className="mt-1 text-3xl font-bold text-white">
          Your screen usage
        </h1>

        <p className="mt-2 text-slate-400">
          Review your screen time and wellness activity.
        </p>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
        <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
          <p className="text-sm text-slate-400">
            Weekly Screen Time
          </p>

          <h2 className="mt-2 text-3xl font-bold text-white">
            23h 12m
          </h2>

          <p className="mt-2 text-xs text-slate-500">
            Total active computer time
          </p>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
          <p className="text-sm text-slate-400">
            Average Daily Time
          </p>

          <h2 className="mt-2 text-3xl font-bold text-white">
            3h 19m
          </h2>

          <p className="mt-2 text-xs text-slate-500">
            Average active time per day
          </p>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
          <p className="text-sm text-slate-400">
            Breaks Taken
          </p>

          <h2 className="mt-2 text-3xl font-bold text-white">
            18
          </h2>

          <p className="mt-2 text-xs text-slate-500">
            Breaks completed this week
          </p>
        </div>
      </div>

      {/* Weekly Activity */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900 p-6">
        <div>
          <h2 className="text-lg font-semibold text-white">
            Weekly Screen Time
          </h2>

          <p className="mt-1 text-sm text-slate-400">
            Active computer usage for the last 7 days
          </p>
        </div>

        <div className="mt-8 flex h-64 items-end gap-4">
          {weeklyData.map((item) => (
            <div
              key={item.day}
              className="flex h-full flex-1 flex-col items-center justify-end gap-3"
            >
              <span className="text-xs text-slate-400">
                {item.hours}h
              </span>

              <div className="flex h-full w-full items-end">
                <div
                  className="w-full rounded-t-lg bg-blue-500/80 transition hover:bg-blue-400"
                  style={{
                    height: `${(item.hours / 6) * 100}%`,
                  }}
                  title={`${item.day}: ${item.hours} hours`}
                />
              </div>

              <span className="text-xs text-slate-500">
                {item.day}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default Statistics;