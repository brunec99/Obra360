'use client';
import { useEffect, useSyncExternalStore } from 'react';
import { Presentation } from 'lucide-react';
import { meetingModeOn, meetingModeOnServer, subscribeMeetingMode, toggleMeetingMode } from './meeting-mode';

/** Modo reunião: o sistema inteiro cresce um degrau, para ler no projetor da sala. O estado mora em
 * `meeting-mode.ts` desde 22/12/2026, porque o menu do botão direito também liga e desliga o modo. */
export function ZoomToggle({ variant = 'full' }: { variant?: 'full' | 'icon' }) {
  const on = useSyncExternalStore(subscribeMeetingMode, meetingModeOn, meetingModeOnServer);
  // A primeira leitura já aplica a escolha guardada na página (antes vinha de um efeito deste botão).
  useEffect(() => void meetingModeOn(), []);
  const toggle = toggleMeetingMode;
  if (variant === 'icon')
    return (
      <button
        type="button"
        onClick={toggle}
        aria-pressed={on}
        aria-label="Modo reunião"
        title="Modo reunião: texto maior para projetar"
        data-tour="modo-reuniao"
        className={`grid h-9 w-9 place-items-center rounded-lg transition-colors ${on ? 'bg-primary-soft text-primary ring-1 ring-primary-ring' : 'text-slate-500 hover:bg-brand-50 hover:text-primary'}`}
      >
        <Presentation size={18} />
      </button>
    );
  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={on}
      className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${on ? 'bg-primary-soft text-primary' : 'text-slate-500 hover:bg-slate-50 hover:text-slate-800'}`}
    >
      <Presentation size={16} />
      Modo reunião{on && <span className="ml-auto text-[11px] font-semibold uppercase tracking-wide text-primary">ligado</span>}
    </button>
  );
}
