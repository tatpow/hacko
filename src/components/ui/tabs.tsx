import { cn } from '@/lib/utils';

interface TabOption<T extends string> {
  value: T;
  label: string;
}

interface TabsProps<T extends string> {
  value: T;
  onChange: (value: T) => void;
  options: TabOption<T>[];
  className?: string;
  compact?: boolean;
}

export function Tabs<T extends string>({ value, onChange, options, className, compact }: TabsProps<T>) {
  return (
    <div
      className={cn(
        'inline-flex w-full items-center rounded-md border border-border bg-muted/60 p-0.5',
        className
      )}
    >
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          onClick={() => onChange(opt.value)}
          className={cn(
            'flex-1 min-w-0 rounded-[5px] font-medium transition-colors text-center leading-tight whitespace-normal break-words cursor-pointer',
            compact ? 'px-2 py-1.5 text-[11px]' : 'px-2 py-2 text-[11px] sm:text-xs min-h-[36px]',
            value === opt.value
              ? 'bg-card text-foreground border border-border shadow-2xs'
              : 'border border-transparent text-muted-foreground hover:text-foreground'
          )}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}
