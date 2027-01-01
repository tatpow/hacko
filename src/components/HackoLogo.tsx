import { useState } from 'react';
import { Terminal } from 'lucide-react';
import { cn } from '@/lib/utils';

export function HackoLogo({ className }: { className?: string }) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        className={cn(
          'flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-primary/40 bg-primary/15 text-primary',
          className
        )}
      >
        <Terminal className="h-3.5 w-3.5" />
      </div>
    );
  }

  return (
    <img
      src="/hacko-logo.png"
      alt="Hacko"
      width={28}
      height={28}
      onError={() => setFailed(true)}
      className={cn(
        'h-7 w-7 shrink-0 rounded-full border border-border object-cover bg-card',
        className
      )}
    />
  );
}
