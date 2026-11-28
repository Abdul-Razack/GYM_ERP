'use client';

import React, { useId, useRef } from 'react';
import { cn } from '@/lib/utils';

export interface TabDefinition {
  id: string;
  label: string;
  badge?: string | number;
  content: React.ReactNode;
}

export interface TabsProps {
  ariaLabel: string;
  tabs: readonly TabDefinition[];
  activeTab: string;
  onTabChange: (tabId: string) => void;
  className?: string;
}

export function Tabs({ ariaLabel, tabs, activeTab, onTabChange, className }: TabsProps) {
  const baseId = useId();
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const activeIndex = Math.max(
    0,
    tabs.findIndex((t) => t.id === activeTab),
  );

  const selectByIndex = (nextIndex: number) => {
    const target = tabs[nextIndex];
    if (!target) return;
    onTabChange(target.id);
    const btn = tabRefs.current[nextIndex];
    btn?.focus();
    btn?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (tabs.length === 0) return;
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      selectByIndex((activeIndex + 1) % tabs.length);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      selectByIndex((activeIndex - 1 + tabs.length) % tabs.length);
    } else if (event.key === 'Home') {
      event.preventDefault();
      selectByIndex(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      selectByIndex(tabs.length - 1);
    }
  };

  return (
    <div className={cn('space-y-4', className)}>
      <div
        role="tablist"
        aria-label={ariaLabel}
        onKeyDown={handleKeyDown}
        className="flex flex-nowrap gap-1 overflow-x-auto border-b border-slate-200"
      >
        {tabs.map((tab, idx) => {
          const isSelected = tab.id === activeTab;
          const tabDomId = `${baseId}-tab-${tab.id}`;
          return (
            <button
              key={tab.id}
              ref={(el) => {
                tabRefs.current[idx] = el;
              }}
              type="button"
              role="tab"
              id={tabDomId}
              aria-selected={isSelected}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => onTabChange(tab.id)}
              className={cn(
                'relative shrink-0 whitespace-nowrap px-4 py-2.5 text-sm font-medium transition-colors cursor-pointer',
                isSelected
                  ? 'text-teal-800 border-b-2 border-teal-700'
                  : 'text-slate-600 hover:text-slate-900 border-b-2 border-transparent',
              )}
            >
              <span>{tab.label}</span>
              {tab.badge !== undefined ? (
                <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-700">
                  {tab.badge}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {tabs.map((tab) => {
        const isSelected = tab.id === activeTab;
        const tabDomId = `${baseId}-tab-${tab.id}`;
        if (!isSelected) return null;
        return (
          <div key={tab.id} role="tabpanel" aria-labelledby={tabDomId} tabIndex={0}>
            {tab.content}
          </div>
        );
      })}
    </div>
  );
}

