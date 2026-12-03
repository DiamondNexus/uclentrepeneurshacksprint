import './api-shim';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@/styles.css';
import { Wayfinder } from '@/components/wayfinder/Wayfinder';
import { Toaster } from '@/components/ui/sonner';

const queryClient = new QueryClient();
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <Wayfinder />
      <Toaster theme="dark" />
    </QueryClientProvider>
  </StrictMode>,
);
