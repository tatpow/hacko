import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex max-w-full min-w-0 items-center gap-1 rounded-[4px] border px-2 py-0.5 text-[11px] font-medium leading-tight break-words',
  {
    variants: {
      variant: {
        default: 'border-primary/40 bg-primary/15 text-primary',
        secondary: 'border-border bg-muted text-muted-foreground',
        outline: 'border-border bg-transparent text-muted-foreground',
        emerald: 'border-chart-4/35 bg-chart-4/10 text-chart-4',
        cyan: 'border-chart-3/35 bg-chart-3/10 text-chart-3',
        urgent: 'border-chart-5/40 bg-chart-5/12 text-chart-5',
        destructive: 'border-destructive/40 bg-destructive/12 text-destructive',
      },
    },
    defaultVariants: {
      variant: 'secondary',
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
