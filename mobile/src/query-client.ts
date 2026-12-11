// One QueryClient for the whole app; the provider in app/_layout.tsx uses
// this instance. Import it for cache calls outside components, for example
// queryClient.invalidateQueries or setQueryData in websocket or push
// handlers; inside components useQueryClient() returns this same instance.
import { QueryClient } from "@tanstack/react-query";

import { ApiError } from "@/src/api";

// Retry only what can succeed on a second try: no response (offline, timeout, server waking up) or a 5xx.
// A 4xx (not allowed, not found, validation) fails at once so the screen shows the message immediately.
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (count, error) => count < 2 && (!(error instanceof ApiError) || error.status === 0 || error.status >= 500),
      retryDelay: (attempt) => Math.min(1500 * 2 ** attempt, 8000),
    },
    mutations: { retry: false },
  },
});
