import { cn } from '@/lib/utils';

export interface ToastMessage {
  id: number;
  text: string;
  tone?: 'default' | 'success' | 'error';
}

export function Toast({ toast }: { toast: ToastMessage | null }) {
  if (!toast) return null;
  return (
    <div className="pointer-events-none fixed left-0 right-0 bottom-20 z-50 flex justify-center px-4">
      <div
        className={cn(
          'rounded-md border px-3.5 py-2 text-xs font-medium shadow-md backdrop-blur-sm transition-all animate-toast-in',
          toast.tone === 'success' && 'border-chart-4/40 bg-card text-chart-4',
          toast.tone === 'error' && 'border-destructive/40 bg-card text-destructive',
          (!toast.tone || toast.tone === 'default') && 'border-border bg-card text-foreground'
        )}
      >
        {toast.text}
      </div>
    </div>
  );
}
