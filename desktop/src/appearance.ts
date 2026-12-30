import { createAppearance } from "./lib/appearance";

export const appearance = createAppearance(window);
if (import.meta.hot) import.meta.hot.dispose(appearance.dispose);
