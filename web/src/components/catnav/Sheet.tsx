'use client';

import { useEffect, useRef, type ReactNode } from 'react';

/**
 * A layer over the page: a bottom sheet on a phone, or, with `anchored`, a
 * panel hung under its trigger from md up. Closes on Escape, on a click
 * outside and on any link inside it (every choice in it is a link).
 */
export function Sheet({
  open,
  onClose,
  title,
  closeLabel,
  anchored = false,
  mobileOnly = false,
  className = '',
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  closeLabel: string;
  /** From md up, an absolute panel under the nearest positioned ancestor. */
  anchored?: boolean;
  /** Only below md (with its backdrop); from md up the same choices are on the page. */
  mobileOnly?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    const onDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      // The trigger toggles on its own; a click on it is not "outside".
      if (box.current && !box.current.contains(t) && !t.closest('[data-sheet-trigger]')) onClose();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    box.current?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [open, onClose]);

  if (!open) return null;
  return (
    <>
      {/* Phone backdrop; the anchored desktop panel has none. */}
      <div aria-hidden="true" className={`fixed inset-0 z-40 bg-black/40 ${anchored || mobileOnly ? 'md:hidden' : ''}`} />
      <div
        ref={box}
        role="dialog"
        aria-label={typeof title === 'string' ? title : undefined}
        aria-modal="false"
        tabIndex={-1}
        onClick={(e) => (e.target as HTMLElement).closest('a') && onClose()}
        className={`fixed inset-x-0 bottom-0 z-50 flex max-h-[80vh] flex-col rounded-t-[14px] bg-sr-surface shadow-sr-pop outline-none ${
          anchored
            ? 'md:absolute md:inset-x-0 md:bottom-auto md:top-full md:mt-2 md:max-h-[70vh] md:rounded-md md:border md:border-rule'
            : ''
        } ${mobileOnly ? 'md:hidden' : ''} ${className}`}
      >
        <div className={`mx-auto mt-2 h-1 w-9 shrink-0 rounded-full bg-rule ${anchored ? 'md:hidden' : ''}`} aria-hidden="true" />
        <div className="flex shrink-0 items-baseline gap-3 border-b border-rule px-4 py-3 md:px-5">
          <div className="min-w-0 flex-1">{title}</div>
          <button type="button" onClick={onClose} className="min-h-11 shrink-0 text-sr-small text-ink-3 hover:text-ink md:min-h-0">
            {closeLabel}
          </button>
        </div>
        <div className="min-h-0 overflow-y-auto px-4 pb-5 md:px-5">{children}</div>
      </div>
    </>
  );
}
