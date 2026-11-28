'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ApiSchemas } from '@/lib/api/types';
import { formatDateTime } from '@/lib/format';
import { DIFFICULTY_LABELS, WORKOUT_GOAL_LABELS } from './content-shared';

type WorkoutPlanDetail = ApiSchemas['WorkoutPlanDetailViewDto'];

export interface WorkoutPlanPrintViewProps {
  plan: WorkoutPlanDetail | null;
  gymName: string;
  active: boolean;
}

export function WorkoutPlanPrintView({ plan, gymName, active }: WorkoutPlanPrintViewProps) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!mounted || !active || !plan) {
      document.body.classList.remove('has-invoice-print');
      return;
    }
    document.body.classList.add('has-invoice-print');
    return () => {
      document.body.classList.remove('has-invoice-print');
    };
  }, [active, mounted, plan]);

  if (!mounted || !active || !plan) {
    return null;
  }

  const sheet = (
    <section
      aria-label="Printable workout plan"
      className="invoice-print-sheet space-y-6 bg-white p-8 text-slate-900"
    >
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-300 pb-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-teal-800">{gymName}</p>
          <h1 className="mt-1 text-2xl font-bold text-slate-950">{plan.name}</h1>
          {plan.description ? (
            <p className="mt-1 max-w-2xl text-sm text-slate-700">{plan.description}</p>
          ) : null}
        </div>
        <div className="space-y-1 text-right text-xs text-slate-700">
          <p>
            <span className="font-semibold">Goal:</span>{' '}
            {WORKOUT_GOAL_LABELS[plan.goal] ?? plan.goal}
          </p>
          <p>
            <span className="font-semibold">Difficulty:</span>{' '}
            {DIFFICULTY_LABELS[plan.difficulty] ?? plan.difficulty}
          </p>
          <p>
            <span className="font-semibold">Duration:</span> {plan.durationWeeks}{' '}
            {plan.durationWeeks === 1 ? 'week' : 'weeks'}
          </p>
          <p>
            <span className="font-semibold">Schedule:</span> {plan.days.length}{' '}
            {plan.days.length === 1 ? 'day' : 'days'}
          </p>
        </div>
      </header>

      <div className="space-y-5">
        {plan.days.map((day, dayIndex) => (
          <div key={`${day.label}-${dayIndex}`} className="rounded-lg border border-slate-300 p-4">
            <h2 className="text-base font-semibold text-slate-950">{day.label}</h2>
            {day.items.length === 0 ? (
              <p className="mt-2 text-xs text-slate-500">Rest / no exercises scheduled.</p>
            ) : (
              <table className="mt-3 w-full border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-300 text-left text-xs uppercase tracking-wide text-slate-600">
                    <th className="py-1.5 pr-3">Exercise</th>
                    <th className="py-1.5 pr-3">Sets × Reps</th>
                    <th className="py-1.5 pr-3">Rest</th>
                    <th className="py-1.5">Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {day.items.map((item, itemIdx) => (
                    <tr key={`${item.exerciseApiId}-${itemIdx}`}>
                      <td className="py-2 pr-3 font-medium text-slate-900">
                        {item.exerciseName ?? 'Exercise removed'}
                      </td>
                      <td className="py-2 pr-3">
                        {item.sets} × {item.reps}
                      </td>
                      <td className="py-2 pr-3">{item.restSeconds}s</td>
                      <td className="py-2 text-xs text-slate-700">{item.notes ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        ))}
      </div>

      <footer className="border-t border-slate-300 pt-4 text-center text-xs text-slate-500">
        {gymName} · Workout Plan · Updated {formatDateTime(plan.updatedAt)} (Asia/Kolkata)
      </footer>
    </section>
  );

  return createPortal(sheet, document.body);
}

