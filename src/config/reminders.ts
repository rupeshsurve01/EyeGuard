export interface Reminder {
  id: number;
  title: string;
  description: string;
  interval: number;
  unit: string;
  enabled: boolean;
}

export const INITIAL_REMINDERS: Reminder[] = [
  {
    id: 1,
    title: "20-20-20 Rule",
    description: "Look at something 20 feet away for 20 seconds.",
    interval: 20,
    unit: "minutes",
    enabled: true,
  },
  {
    id: 2,
    title: "Hydration",
    description: "Take a moment to drink some water.",
    interval: 30,
    unit: "minutes",
    enabled: true,
  },
  {
    id: 3,
    title: "Stretch Break",
    description: "Stand up and stretch your body.",
    interval: 60,
    unit: "minutes",
    enabled: false,
  },
];