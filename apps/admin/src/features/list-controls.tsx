// Controls of the server-paged lists (outlets, SKU, list entries): debounced search and paging.
import { useEffect, useState } from "react";
import { NextIcon, PreviousIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";

export const PAGE_SIZE = 50;

/** Search waits for a pause in typing: one request per word, not per key. */
export const SEARCH_DELAY_MS = 300;

export function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

/** Previous / next over `total` rows by `PAGE_SIZE`; nothing while one page holds them all. */
export function Pager({
  offset,
  total,
  onChange,
}: {
  offset: number;
  total: number;
  onChange: (offset: number) => void;
}) {
  const t = useT();
  if (total <= PAGE_SIZE) return null;
  return (
    <div className="flex items-center gap-3 text-sm">
      <Button
        size="sm"
        variant="outline"
        disabled={offset === 0}
        onClick={() => onChange(Math.max(0, offset - PAGE_SIZE))}
      >
        <PreviousIcon className="size-4" />
        {t.common.previous}
      </Button>
      <span>{t.common.range(offset + 1, Math.min(offset + PAGE_SIZE, total), total)}</span>
      <Button
        size="sm"
        variant="outline"
        disabled={offset + PAGE_SIZE >= total}
        onClick={() => onChange(offset + PAGE_SIZE)}
      >
        {t.common.next}
        <NextIcon className="size-4" />
      </Button>
    </div>
  );
}
