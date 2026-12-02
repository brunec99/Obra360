'use client';
import { useState, type FormEvent } from 'react';
import { FileText, X } from 'lucide-react';
import { checklistKey, type ChecklistEquipment, type ChecklistModel } from '@/domain/equipment-checklist';
import { defaultReportOptions, reportPresets, reportPrintPath, reportRangeError } from '@/domain/checklist-report';

/** Janela do relatório em PDF do checklist de equipamentos (01/12/2026, pedido da equipe de SST: "relatório em PDF
 * do checklist preenchido, com foto e assinatura, bem como as tratativas, para apresentar em fiscalização"). Um
 * quadro na própria aba: o período (com os atalhos deste mês, do mês passado e dos últimos 30 dias), o equipamento,
 * o checklist, "só não conformidade" e as fotos. "Gerar PDF" abre a folha de impressão numa aba nova e o quadro
 * fica aberto, para gerar outro (de outro equipamento, por exemplo). */

const byName = (a: string, b: string) => a.localeCompare(b, 'pt-BR', { numeric: true, sensitivity: 'base' });

/** Os checklists que fazem sentido na lista: os do tipo de algum equipamento da obra (ou do escolhido) e os que o
 * admin incluiu no QR deles, inclusive desativados (a inspeção antiga continua no histórico). Sem nenhum, todos. */
function modelChoices(equipment: ChecklistEquipment[], models: ChecklistModel[], equipmentId: string): ChecklistModel[] {
  const scope = equipmentId ? equipment.filter(e => e.id === equipmentId) : equipment;
  const types = new Set(scope.map(e => checklistKey(e.equipmentType)));
  const extra = new Set(scope.flatMap(e => e.extraModelIds));
  const related = models.filter(m => types.has(checklistKey(m.equipmentType)) || extra.has(m.id));
  return (related.length ? related : models).slice().sort((a, b) => Number(!a.active) - Number(!b.active) || byName(a.name, b.name));
}

export function ChecklistReportPanel({
  workId,
  today,
  equipment,
  models,
  onClose,
}: {
  workId: string;
  /** "Hoje" no fuso da obra, vindo do servidor. */
  today: string;
  /** Todos os equipamentos da obra, inclusive os desativados. */
  equipment: ChecklistEquipment[];
  models: ChecklistModel[];
  onClose: () => void;
}) {
  const [from, setFrom] = useState(() => defaultReportOptions(today).from);
  const [to, setTo] = useState(today);
  const [equipmentId, setEquipmentId] = useState('');
  const [modelId, setModelId] = useState('');
  const [onlyNc, setOnlyNc] = useState(false);
  const [photos, setPhotos] = useState(true);
  const [opened, setOpened] = useState(false);

  const error = reportRangeError(from, to);
  const sortedEquipment = equipment.slice().sort((a, b) => Number(!a.active) - Number(!b.active) || byName(a.name, b.name));
  const choices = modelChoices(equipment, models, equipmentId);
  // O checklist escolhido que deixou de valer para o equipamento escolhido volta para "Todos".
  const chosenModel = choices.some(m => m.id === modelId) ? modelId : '';

  const generate = (event: FormEvent) => {
    event.preventDefault();
    if (error) return;
    const path = reportPrintPath(workId, {
      from,
      to,
      ...(equipmentId ? { equipmentId } : {}),
      ...(chosenModel ? { modelId: chosenModel } : {}),
      onlyNc,
      photos,
    });
    window.open(path, '_blank', 'noopener');
    setOpened(true);
  };

  return (
    <section className="panel mb-6 p-5" aria-labelledby="ck-report-title">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="ck-report-title" className="text-base font-bold text-slate-900">
            Relatório em PDF
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            As inspeções do período com as respostas, as fotos, a assinatura do operador e as tratativas do TST, para apresentar em
            fiscalização.
          </p>
        </div>
        <button
          type="button"
          className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          aria-label="Fechar o relatório em PDF"
          onClick={onClose}
        >
          <X size={16} aria-hidden />
        </button>
      </div>

      <form onSubmit={generate} className="mt-4 space-y-4">
        <div className="grid gap-3 sm:grid-cols-12">
          <label className="text-xs font-medium text-slate-600 sm:col-span-3">
            De
            <input
              type="date"
              className="field mt-1"
              value={from}
              max={today}
              required
              onChange={e => {
                setFrom(e.target.value);
                setOpened(false);
              }}
            />
          </label>
          <label className="text-xs font-medium text-slate-600 sm:col-span-3">
            Até
            <input
              type="date"
              className="field mt-1"
              value={to}
              max={today}
              required
              onChange={e => {
                setTo(e.target.value);
                setOpened(false);
              }}
            />
          </label>
          <div className="flex flex-wrap items-end gap-x-4 gap-y-1 pb-2 sm:col-span-6">
            {reportPresets(today).map(preset => (
              <button
                key={preset.label}
                type="button"
                className="text-link text-xs"
                aria-pressed={from === preset.from && to === preset.to}
                onClick={() => {
                  setFrom(preset.from);
                  setTo(preset.to);
                  setOpened(false);
                }}
              >
                {preset.label}
              </button>
            ))}
          </div>
          <label className="text-xs font-medium text-slate-600 sm:col-span-6">
            Equipamento
            <select
              className="field mt-1"
              value={equipmentId}
              onChange={e => {
                setEquipmentId(e.target.value);
                setOpened(false);
              }}
            >
              <option value="">Todos</option>
              {sortedEquipment.map(item => (
                <option key={item.id} value={item.id}>
                  {item.name}
                  {item.active ? '' : ' (desativado)'}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-medium text-slate-600 sm:col-span-6">
            Checklist
            <select
              className="field mt-1"
              value={chosenModel}
              onChange={e => {
                setModelId(e.target.value);
                setOpened(false);
              }}
            >
              <option value="">Todos</option>
              {choices.map(model => (
                <option key={model.id} value={model.id}>
                  {model.name}
                  {model.active ? '' : ' (desativado)'}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="flex flex-wrap gap-x-6 gap-y-2">
          <label className="flex items-start gap-2 text-sm text-slate-700">
            <input type="checkbox" className="mt-0.5" checked={onlyNc} onChange={e => setOnlyNc(e.target.checked)} />
            Só inspeções com não conformidade
          </label>
          <label className="flex items-start gap-2 text-sm text-slate-700">
            <input type="checkbox" className="mt-0.5" checked={photos} onChange={e => setPhotos(e.target.checked)} />
            Incluir fotos
          </label>
        </div>

        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <button type="submit" className="button" disabled={!!error}>
            <FileText size={15} aria-hidden />
            Gerar PDF
          </button>
          <button type="button" className="button-ghost" onClick={onClose}>
            Fechar
          </button>
          <span className="text-xs text-slate-500" aria-live="polite">
            {opened
              ? 'O relatório abriu numa aba nova. Lá, escolha "Salvar como PDF" no diálogo de impressão.'
              : 'Abre numa aba nova, pronto para imprimir ou salvar em PDF.'}
          </span>
        </div>
      </form>
    </section>
  );
}
