'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Button } from './button';
import { cn } from '@/lib/utils';

export interface DropdownMenuItem {
  id: string;
  label: string;
  onSelect: () => void;
  destructive?: boolean;
  disabled?: boolean;
}

export interface DropdownMenuProps {
  label: string;
  items: readonly DropdownMenuItem[];
  className?: string;
}

export function DropdownMenu({ label, items, className }: DropdownMenuProps) {
  const triggerId = useId();
  const menuId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  const syncFallbackPosition = () => {
    const trigger = triggerRef.current;
    const popover = popoverRef.current;
    if (!trigger || !popover) return;
    if (typeof CSS !== 'undefined' && CSS.supports('position-area: block-end')) {
      return;
    }
    const rect = trigger.getBoundingClientRect();
    popover.style.position = 'fixed';
    popover.style.inset = 'auto';
    popover.style.margin = '0';
    popover.style.top = `${Math.min(window.innerHeight - 160, rect.bottom + 6)}px`;
    popover.style.left = `${Math.max(8, Math.min(window.innerWidth - 200, rect.left))}px`;
  };

  useEffect(() => {
    const trigger = triggerRef.current;
    const popover = popoverRef.current;
    if (!popover) return;

    const anchorToken = `--menu-${menuId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
    trigger?.style.setProperty('anchor-name', anchorToken);
    popover.style.setProperty('position-anchor', anchorToken);

    const handleToggle = (event: Event) => {
      const nextOpen =
        'newState' in event
          ? (event as Event & { newState?: string }).newState === 'open'
          : popover.matches(':popover-open');
      setOpen(nextOpen);
      if (nextOpen) {
        syncFallbackPosition();
      }
    };

    popover.addEventListener('toggle', handleToggle);
    return () => popover.removeEventListener('toggle', handleToggle);
  }, [menuId]);

  const toggleMenu = () => {
    const popover = popoverRef.current;
    if (!popover) return;
    if (typeof Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'popover') !== 'undefined') {
      popover.togglePopover();
      return;
    }
    const isOpen = popover.classList.toggle(':popover-open');
    setOpen(isOpen);
    if (isOpen) syncFallbackPosition();
  };

  const closeMenu = (restoreFocus = true) => {
    const popover = popoverRef.current;
    if (
      popover &&
      typeof Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'popover') !== 'undefined' &&
      popover.matches(':popover-open')
    ) {
      popover.hidePopover();
    } else if (popover) {
      popover.classList.remove(':popover-open');
      setOpen(false);
    }
    if (restoreFocus) {
      triggerRef.current?.focus();
    }
  };

  const handleMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const buttons = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]:not(:disabled)') ??
        [],
    );
    if (buttons.length === 0) return;

    const activeIdx = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      buttons[(activeIdx + 1) % buttons.length]?.focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      buttons[(activeIdx - 1 + buttons.length) % buttons.length]?.focus();
    } else if (event.key === 'Home') {
      event.preventDefault();
      buttons[0]?.focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      buttons[buttons.length - 1]?.focus();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      closeMenu(true);
    }
  };

  return (
    <div className={cn('relative inline-block', className)}>
      <Button
        ref={triggerRef}
        id={triggerId}
        variant="outline"
        size="sm"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={toggleMenu}
      >
        <span>{label}</span>
        <ChevronDown aria-hidden="true" className="h-4 w-4" />
      </Button>

      <div
        ref={popoverRef}
        id={menuId}
        popover="auto"
        className="anchored-menu-popover min-w-44 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg"
      >
        <div
          ref={menuRef}
          role="menu"
          aria-labelledby={triggerId}
          onKeyDown={handleMenuKeyDown}
          className="flex flex-col"
        >
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              onClick={() => {
                closeMenu(false);
                item.onSelect();
              }}
              className={cn(
                'flex w-full items-center rounded-lg px-3 py-2 text-left text-sm transition-colors disabled:opacity-50',
                item.destructive
                  ? 'text-rose-700 hover:bg-rose-50 focus:bg-rose-50'
                  : 'text-slate-700 hover:bg-slate-100 focus:bg-slate-100',
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
