'use client';
import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import { X } from 'lucide-react';
import type { LobPhoto } from '@/domain/lob';

/* Peças da Linha de Balanço usadas em várias telas: o campo que grava sozinho (custos, locais, pacotes de
 * compra) e o visualizador de foto. Até 10/12/2026 este arquivo tinha também o painel "Atividade
 * selecionada", acima do gráfico: deu lugar à janela "Informações da tarefa" (`lob-task-dialog.tsx`). */

/** Campo que grava ao sair ou no Enter. Enquanto a pessoa digita, mostra o rascunho; ao confirmar,
 * descarta o rascunho e volta a mostrar o valor do servidor, que muda quando a gravação chega. Esc
 * descarta sem gravar. Em `multiline` o Enter quebra linha e só o blur grava. */
export function CommitField({
  id,
  value,
  onCommit,
  type = 'text',
  disabled,
  className = 'field',
  multiline,
  min,
  max,
  placeholder,
  ariaLabel,
  rows = 3,
}: {
  id?: string;
  value: string;
  onCommit: (value: string) => void;
  type?: 'text' | 'date' | 'number';
  disabled?: boolean;
  className?: string;
  multiline?: boolean;
  min?: number;
  max?: number;
  placeholder?: string;
  ariaLabel?: string;
  rows?: number;
}) {
  const [draft, setDraft] = useState<string>();
  const shown = draft ?? value;
  const commit = () => {
    if (draft !== undefined && draft !== value) onCommit(draft);
    setDraft(undefined);
  };
  const keys = (event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (event.key === 'Escape') setDraft(undefined);
    if (event.key === 'Enter' && !multiline) {
      event.preventDefault();
      event.currentTarget.blur();
    }
  };
  const common = {
    id,
    value: shown,
    disabled,
    placeholder,
    'aria-label': ariaLabel,
    className,
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setDraft(event.target.value),
    onBlur: commit,
    onKeyDown: keys,
  };
  return multiline ? <textarea {...common} rows={rows} /> : <input {...common} type={type} min={min} max={max} />;
}

/** Visualizador simples da foto em tamanho cheio: `<dialog>` modal, Esc fecha. */
export function PhotoLightbox({ photo, label, onClose }: { photo: LobPhoto; label: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      aria-label={label}
      className="m-auto max-h-[94vh] w-[min(64rem,96vw)] overflow-hidden rounded-2xl border border-slate-700 bg-slate-950 p-0 text-white shadow-xl backdrop:bg-slate-950/80"
    >
      <div className="flex items-center justify-between gap-3 px-4 py-2 text-xs">
        <span className="truncate">{label}</span>
        <button type="button" className="rounded p-1 hover:bg-white/10" aria-label="Fechar" onClick={() => dialog.current?.close()}>
          <X size={16} aria-hidden />
        </button>
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element -- URL assinada do Storage, fora do otimizador do Next */}
      <img src={photo.url ?? photo.thumbUrl} alt={label} className="max-h-[85vh] w-full object-contain" />
    </dialog>
  );
}
