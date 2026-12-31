import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ui/ErrorBoundary.tsx';
import { installCapacitorOfflineFetchInterceptor } from './services/capacitorOfflineApi.ts';
import './index.css';

installCapacitorOfflineFetchInterceptor();

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
