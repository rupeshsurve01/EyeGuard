// Creating a WebView does not mean its React listener is ready. Subscribe first
// and let simultaneous reminders share the same startup, including its failure.
export function createReminderGate(
  subscribe: (ready: () => void) => Promise<() => void>,
  createIfMissing: () => Promise<boolean>,
  timeoutMs = 8000,
) {
  let pending: Promise<void> | undefined;
  async function prepare() {
    let ready!: () => void;
    const mounted = new Promise<void>(resolve => { ready = resolve; });
    const unsubscribe = await subscribe(ready);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Reminder window timed out")), timeoutMs);
      });
      await Promise.race([createIfMissing().then(created => created ? mounted : undefined), timeout]);
    } finally {
      clearTimeout(timer);
      unsubscribe();
    }
  }
  return () => pending ??= prepare().finally(() => { pending = undefined; });
}
