import { QueryClient } from '@tanstack/react-query';

function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  if (failureCount >= 1) return false;
  if (error instanceof Error) {
    const msg = error.message;
    // Do not retry auth, permission, validation, or not-found errors
    if (
      msg.includes('অনুমোদিত সেশন') ||
      msg.includes('অনুমতি নেই') ||
      msg.includes('পুনরায় লগইন') ||
      msg.includes('পাওয়া যায়নি') ||
      msg.includes('সঠিক নয়')
    ) {
      return false;
    }
  }
  return true;
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 2,
      gcTime: 1000 * 60 * 15,
      retry: shouldRetryQuery,
      retryDelay: (attemptIndex) => Math.min(1000 * 2 ** attemptIndex, 4000),
      refetchOnWindowFocus: false,
    },
    mutations: {
      retry: 0,
    },
  },
});
