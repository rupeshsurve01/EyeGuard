const symbols = {
  Dashboard: <><rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/></>,
  Statistics: <path d="M4 20V12m8 8V4m8 16V8" strokeWidth="3"/>,
  Reminders: <path d="M18 9a6 6 0 0 0-12 0c0 5-2 6-2 8h16c0-2-2-3-2-8M10 20a2.5 2.5 0 0 0 4 0M12 2v1"/>,
  Settings: <><path d="M10 2h4l.7 2.6 2 .9 2.5-1.1 2.1 3.5-2 2v4l2 2-2.1 3.6-2.5-1-2 .9L14 22h-4l-.7-2.6-2-.9-2.5 1L2.7 16l2-2v-4l-2-2 2.1-3.6 2.5 1.1 2-.9Z"/><circle cx="12" cy="12" r="3.4"/></>,
  camera: <><rect x="2" y="5" width="13" height="14" rx="3"/><path d="m15 10 6-4v12l-6-4"/></>,
  stop: <rect x="5" y="5" width="14" height="14" rx="3" fill="currentColor"/>,
  eye: <><path d="M2 12q10-15 20 0-10 15-20 0Z"/><circle cx="12" cy="12" r="3.2"/></>,
  distance: <path d="M3 5v14M21 5v14M6 12h12m-9-3-3 3 3 3m6-6 3 3-3 3"/>,
  shield: <path d="M12 2 4 5v6q0 7 8 11 8-4 8-11V5ZM8.5 12l2.4 2.4 4.8-5"/>,
  clock: <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>,
  pulse: <path d="M2 12h5l3-8 4 16 3-8h5"/>,
  water: <path d="M12 2C9 7 5 10 5 14a7 7 0 0 0 14 0c0-4-4-7-7-12ZM9 14q0 2 2 3"/>,
  stretch: <><circle cx="12" cy="4.5" r="2"/><path d="m4 7 8 3 8-3M12 10v5l-5 6m5-6 5 6"/></>,
  plus: <path d="M5 12h14M12 5v14"/>,
  sliders: <><path d="M3 7h4m4 0h10M3 17h10m4 0h4"/><circle cx="9" cy="7" r="2.3"/><circle cx="15" cy="17" r="2.3"/></>,
  next: <path d="m9 5 7 7-7 7"/>,
};

export default function Icon({ name, size = 19 }: { name: keyof typeof symbols; size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{symbols[name]}</svg>;
}
