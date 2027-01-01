import * as React from 'react';
import { cn } from '@/lib/utils';

interface SheetProps {
  children: React.ReactNode;
  className?: string;
}

export function Sheet({ children, className }: SheetProps) {
  return (
    <div
      className={cn(
        'fixed inset-0 z-40 flex flex-col bg-background text-foreground overflow-hidden animate-sheet-in',
        className
      )}
    >
      {children}
    </div>
  );
}
