import { ExternalLink } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

interface ExternalLinkConfirmProps {
  url: string | null;
  onCancel: () => void;
  onConfirm: (url: string) => void;
}

function cleanDisplayUrl(raw: string): string {
  return String(raw || '')
    .replace(/&amp;/gi, '&')
    .replace(/&amp;/gi, '&')
    .trim()
    .replace(/^http:\/\//i, 'https://');
}

export function ExternalLinkConfirm({ url, onCancel, onConfirm }: ExternalLinkConfirmProps) {
  if (!url) return null;
  const safeUrl = cleanDisplayUrl(url);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-[2px] p-4 animate-backdrop-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ext-link-title"
      onClick={onCancel}
    >
      <Card
        className="w-full max-w-md overflow-hidden border-border bg-card shadow-xl animate-modal-in safe-bottom"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="border-b border-border bg-muted/30 px-4 py-3">
          <h2 id="ext-link-title" className="text-sm font-semibold text-foreground">
            Переход на внешний сайт
          </h2>
        </div>

        <div className="p-4 space-y-3">
          <p className="text-xs leading-relaxed text-muted-foreground">
            Вы точно хотите перейти по этой ссылке?
          </p>
          <div className="rounded-md border border-border bg-muted/40 p-2.5 font-mono text-[11px] leading-snug text-foreground break-all select-all">
            {safeUrl}
          </div>
          <div className="grid grid-cols-2 gap-2 pt-1">
            <Button variant="outline" size="touch" onClick={onCancel}>
              Отмена
            </Button>
            <Button size="touch" onClick={() => onConfirm(safeUrl)}>
              <ExternalLink className="h-4 w-4 shrink-0" />
              Перейти
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
