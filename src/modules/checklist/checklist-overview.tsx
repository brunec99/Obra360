'use client';
import { Suspense, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  ArrowDown,
  ArrowUp,
  CheckCheck,
  ChevronDown,
  Copy,
  FileText,
  ListChecks,
  Pencil,
  Plus,
  Printer,
  QrCode as QrIcon,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import {
  ANSWER_LABEL,
  CHECKLIST_FREQUENCIES,
  CHECKLIST_LIMITS,
  FREQUENCY_LABEL,
  FREQUENCY_OPTION_LABEL,
  SKIP_PERIOD,
  awaitsRun,
  checklistBoard,
  checklistKey,
  checklistPublicPath,
  checklistSummary,
  equipmentTypes,
  formatChecklistDay,
  isSkippedRun,
  modelsFor,
  nonConformities,
  openNonConformities,
  operatorLabel,
  recentRuns,
  type ChecklistCommand,
  type ChecklistDue,
  type ChecklistEquipment,
  type ChecklistFrequency,
  type ChecklistModel,
  type ChecklistRun,
} from '@/domain/equipment-checklist';
import { usePlanningBase } from '@/modules/planejamento/planning-provider';
import { Callout, Empty, LoadState, Missing, StatCard } from '@/modules/planejamento/ui';
import { TabHeader } from '@/modules/layout/tab-header';
import { useToast } from '@/modules/layout/toast';
import { useConfirm } from '@/modules/layout/confirm';
import { fetchRunFiles, useChecklist, type RunFiles } from './api';
import { AnswerList, type AnswerDraft } from './answer-list';
import { QrCode } from './qr';
import { PhotoPicker, SignaturePad, type PhotoDraft } from './run-fields';
import { TodayBoard } from './today-board';
import { ChecklistReportPanel } from './report-dialog';

/** Tela da aba 9, Checklist de equipamentos (11/11/2026). De cima para baixo: os cartões do período, o
 * formulário de inspeção (abre ao clicar num checklist), "Checklists de hoje" (o que falta e o que foi feito, lado a
 * lado, desde 01/12/2026), os equipamentos com o QR e o cadastro, as últimas inspeções e os modelos. */

/** Assinatura e fotos de uma inspeção, buscadas quando ela é aberta (URLs assinadas de uma hora). */
function useRunFiles(workId: string, run: ChecklistRun | undefined): RunFiles | 'loading' | 'error' | undefined {
  const wanted = run && (run.signaturePath || run.photos.length) ? `${run.id}|${run.updatedAt}` : undefined;
  const [loaded, setLoaded] = useState<{ key: string; files: RunFiles | 'error' }>();
  useEffect(() => {
    if (!wanted) return;
    let active = true;
    fetchRunFiles(workId, wanted.split('|')[0])
      .then(files => active && setLoaded({ key: wanted, files }))
      .catch(() => active && setLoaded({ key: wanted, files: 'error' }));
    return () => {
      active = false;
    };
  }, [workId, wanted]);
  if (!wanted) return undefined;
  return loaded?.key === wanted ? loaded.files : 'loading';
}

const signedAtText = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** O que a inspeção guarda além das respostas: quem operou, a assinatura e as fotos. */
function RunEvidence({ workId, run }: { workId: string; run: ChecklistRun }) {
  const files = useRunFiles(workId, run);
  if (!run.operatorName && !run.operatorCompany && !run.signaturePath && !run.photos.length) return null;
  return (
    <div className="mt-2 space-y-2 border-t border-slate-200 pt-2 text-sm text-slate-700">
      {(run.operatorName || run.operatorCompany) && (
        <p>
          {run.operatorName && (
            <>
              Responsável pelo preenchimento: <strong>{run.operatorName}</strong>
            </>
          )}
          {run.operatorCompany && (
            <>
              {run.operatorName ? ' · ' : ''}Empresa: <strong>{run.operatorCompany}</strong>
            </>
          )}
          {run.source === 'link' && <span className="text-slate-500"> · preenchido pelo QR, sem login</span>}
        </p>
      )}
      {files === 'loading' && <p className="text-xs text-slate-500">Carregando assinatura e fotos…</p>}
      {files === 'error' && <p className="text-xs text-danger">Não foi possível carregar a assinatura e as fotos.</p>}
      {files && typeof files === 'object' && (
        <>
          {files.signatureUrl && (
            <figure>
              {/* eslint-disable-next-line @next/next/no-img-element -- URL assinada do bucket privado */}
              <img
                src={files.signatureUrl}
                alt={`Assinatura de ${run.operatorName}`}
                className="h-20 rounded-lg border border-slate-200 bg-white"
              />
              <figcaption className="mt-0.5 text-xs text-slate-500">
                Assinado em {run.signedAt ? signedAtText(run.signedAt) : '—'}
              </figcaption>
            </figure>
          )}
          {files.photos.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {files.photos.map((photo, index) => (
                <li key={photo.id}>
                  <a href={photo.url} target="_blank" rel="noreferrer">
                    {/* eslint-disable-next-line @next/next/no-img-element -- URL assinada do bucket privado */}
                    <img
                      src={photo.url}
                      alt={`Foto ${index + 1} da inspeção`}
                      className="size-20 rounded-lg border border-slate-200 object-cover"
                    />
                  </a>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

/** O link do operador de um equipamento: o QR, o endereço para copiar, a etiqueta para imprimir e, para o
 * admin, a troca do segredo (a etiqueta antiga deixa de valer). */
function EquipmentLink({
  equipment,
  workId,
  canManage,
  busy,
  execute,
  onClose,
}: {
  equipment: ChecklistEquipment;
  workId: string;
  canManage: boolean;
  busy: boolean;
  execute: Execute;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const confirm = useConfirm();
  if (!equipment.publicToken)
    return (
      <div className="mt-3 w-full rounded-xl bg-slate-50 p-3 text-sm text-slate-600">
        O link do operador ainda não existe: falta aplicar a migração 0048_checklist_operator.sql no Supabase.
      </div>
    );
  const url = `${window.location.origin}${checklistPublicPath(equipment.publicToken)}`;
  const rotate = async () => {
    const ok = await confirm({
      title: `Gerar um novo link para ${equipment.name}?`,
      description: 'A etiqueta já colada no equipamento deixa de funcionar. Será preciso imprimir e colar a nova.',
      confirmLabel: 'Gerar novo link',
      tone: 'danger',
    });
    if (ok) await execute({ type: 'rotate_equipment_token', id: equipment.id }, 'Link novo gerado: imprima a etiqueta de novo');
  };
  return (
    <div data-tour="checklist-qr" className="mt-3 flex w-full flex-wrap items-start gap-4 rounded-xl bg-slate-50 p-3">
      <QrCode value={url} size={132} label={`QR do checklist de ${equipment.name}`} />
      <div className="min-w-0 flex-1 space-y-2">
        <p className="text-sm text-slate-700">
          Cole a etiqueta no equipamento. O operador aponta a câmera, preenche os checklists pendentes de <strong>{equipment.name}</strong>,
          tira fotos e assina, <strong>sem login</strong>. Quem tem este link só vê este equipamento.
        </p>
        <p className="break-all rounded-lg border border-slate-200 bg-white px-2 py-1.5 font-mono text-xs text-slate-600">{url}</p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="button-ghost"
            onClick={() =>
              navigator.clipboard.writeText(url).then(
                () => toast({ title: 'Link copiado' }),
                () => toast({ title: 'Não foi possível copiar', description: 'Selecione o endereço e copie à mão.', tone: 'danger' }),
              )
            }
          >
            <Copy size={15} aria-hidden />
            Copiar link
          </button>
          <a
            className="button-ghost"
            href={`/imprimir/checklist/${encodeURIComponent(workId)}?equipamento=${encodeURIComponent(equipment.id)}`}
            target="_blank"
            rel="noreferrer"
          >
            <Printer size={15} aria-hidden />
            Imprimir etiqueta
          </a>
          {canManage && (
            <button type="button" className="button-ghost" disabled={busy} onClick={rotate}>
              <RefreshCw size={15} aria-hidden />
              Gerar novo link
            </button>
          )}
          <button type="button" className="button-ghost" onClick={onClose}>
            <X size={15} aria-hidden />
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
}

const byFrequencyAndName = (a: ChecklistModel, b: ChecklistModel) =>
  CHECKLIST_FREQUENCIES.indexOf(a.frequency) - CHECKLIST_FREQUENCIES.indexOf(b.frequency) || a.name.localeCompare(b.name, 'pt-BR');

/** Os checklists que o QR de um equipamento mostra (16/11/2026), só para o admin: os modelos do tipo do
 * equipamento vêm marcados (e um modelo novo do tipo entra sozinho); desmarcar tira do QR, e marcar um de
 * outro tipo o inclui. O link e a etiqueta não mudam, e o histórico fica. */
function EquipmentModels({
  equipment,
  models,
  busy,
  execute,
  onClose,
}: {
  equipment: ChecklistEquipment;
  models: ChecklistModel[];
  busy: boolean;
  execute: Execute;
  onClose: () => void;
}) {
  const [chosen, setChosen] = useState(() => new Set(modelsFor(equipment, models).map(m => m.id)));
  const [search, setSearch] = useState('');
  const key = checklistKey(equipment.equipmentType);
  const wanted = checklistKey(search);
  const active = models.filter(m => m.active && (!wanted || checklistKey(`${m.name} ${m.equipmentType}`).includes(wanted)));
  const sameType = active.filter(m => checklistKey(m.equipmentType) === key).sort(byFrequencyAndName);
  const others = active
    .filter(m => checklistKey(m.equipmentType) !== key)
    .sort((a, b) => a.equipmentType.localeCompare(b.equipmentType, 'pt-BR') || byFrequencyAndName(a, b));
  const total = models.filter(m => m.active).length;
  const toggle = (id: string) =>
    setChosen(previous => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const setAll = (list: ChecklistModel[], on: boolean) =>
    setChosen(previous => {
      const next = new Set(previous);
      for (const model of list) {
        if (on) next.add(model.id);
        else next.delete(model.id);
      }
      return next;
    });
  const save = async () => {
    const modelIds = models.filter(m => m.active && chosen.has(m.id)).map(m => m.id);
    if (await execute({ type: 'set_equipment_models', id: equipment.id, modelIds }, 'Checklists do QR atualizados')) onClose();
  };
  const group = (title: string, hint: string, list: ChecklistModel[], showType: boolean) => (
    <fieldset className="space-y-2">
      <legend className="flex w-full flex-wrap items-baseline justify-between gap-2">
        <span className="text-xs font-bold text-slate-700">
          {title} <span className="font-normal text-slate-500">· {hint}</span>
        </span>
        {list.length > 1 && (
          <span className="flex gap-3">
            <button type="button" className="text-link text-xs" onClick={() => setAll(list, true)}>
              Marcar todos
            </button>
            <button type="button" className="text-link text-xs" onClick={() => setAll(list, false)}>
              Desmarcar todos
            </button>
          </span>
        )}
      </legend>
      {list.length === 0 ? (
        <p className="text-xs text-slate-500">{wanted ? 'Nenhum checklist com esse nome.' : 'Nenhum modelo ativo.'}</p>
      ) : (
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {list.map(model => (
            <li key={model.id}>
              <label
                className={`flex min-h-11 cursor-pointer items-start gap-2 rounded-lg border px-2.5 py-2 text-sm ${chosen.has(model.id) ? 'border-brand-300 bg-white text-slate-800' : 'border-slate-200 bg-slate-100 text-slate-500'}`}
              >
                <input type="checkbox" className="mt-0.5" checked={chosen.has(model.id)} onChange={() => toggle(model.id)} />
                <span className="min-w-0">
                  <span className="block font-semibold">
                    {FREQUENCY_LABEL[model.frequency]} · {model.name}
                  </span>
                  <span className="block text-xs text-slate-500">
                    {showType ? `${model.equipmentType} · ` : ''}
                    {model.items.length} {model.items.length === 1 ? 'item' : 'itens'}
                  </span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
    </fieldset>
  );
  return (
    <div data-tour="checklist-qr-models" className="mt-3 w-full space-y-4 rounded-xl bg-slate-50 p-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-bold text-slate-800">Checklists do QR de {equipment.name}</p>
          <p className="text-sm text-slate-600">
            Marque o que o operador vê ao ler o QR. Desmarcar tira o checklist deste equipamento (as inspeções feitas ficam no histórico); o
            link e a etiqueta não mudam.
          </p>
        </div>
        {total > 9 && (
          <label className="w-full text-xs font-medium text-slate-600 sm:w-64">
            Procurar
            <input className="field mt-1" value={search} placeholder="Nome ou tipo" onChange={e => setSearch(e.target.value)} />
          </label>
        )}
      </div>
      {group(`Do tipo ${equipment.equipmentType}`, 'um modelo novo deste tipo entra sozinho', sameType, false)}
      {(others.length > 0 || wanted) && group('De outros tipos', 'entram só se marcados', others, true)}
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-auto text-xs text-slate-600">
          {chosen.size === 0
            ? 'Nenhum marcado: o QR abre sem checklists.'
            : `${chosen.size} ${chosen.size === 1 ? 'checklist marcado' : 'checklists marcados'}.`}
        </span>
        <button type="button" className="button" disabled={busy} onClick={save}>
          <CheckCheck size={15} aria-hidden />
          Salvar
        </button>
        <button type="button" className="button-ghost" onClick={onClose}>
          <X size={15} aria-hidden />
          Cancelar
        </button>
      </div>
    </div>
  );
}

/** A tratativa do TST nos itens não conformes de uma inspeção (23/11/2026, pedido da equipe de SST): o que foi
 * feito ou combinado para cada item. Com todos tratados, o checklist sai do vermelho ("tratada pelo TST"): o
 * equipamento segue liberado com a justificativa. Quem só consulta lê; TST e admin escrevem. */
function NcTreatments({ run, canEdit, busy, execute }: { run: ChecklistRun; canEdit: boolean; busy: boolean; execute: Execute }) {
  const items = run.answers.filter(a => a.answer === 'nc');
  const [drafts, setDrafts] = useState<Record<string, string>>(() =>
    Object.fromEntries(items.map(a => [a.itemId, a.treatment?.text ?? ''])),
  );
  if (!items.length) return null;
  const dirty = items.some(a => (drafts[a.itemId] ?? '').trim() !== (a.treatment?.text ?? ''));
  const open = openNonConformities(run);
  return (
    <div
      data-tour="checklist-treatment"
      className={`rounded-xl border p-3 ${open ? 'border-red-200 bg-red-50/60' : 'border-sky-200 bg-sky-50/60'}`}
    >
      <p className="text-sm font-bold text-slate-900">
        Tratativa do TST{' '}
        <span className={`font-normal ${open ? 'text-danger' : 'text-sky-800'}`}>
          · {open ? `${open} ${open === 1 ? 'item sem tratativa' : 'itens sem tratativa'}` : 'todas as não conformidades tratadas'}
        </span>
      </p>
      <p className="mb-2 text-xs text-slate-600">
        Para cada item não conforme, escreva o que foi feito ou combinado. Com todos tratados, o checklist deixa de aparecer em vermelho.
      </p>
      <ul className="space-y-3">
        {items.map(answer => (
          <li key={answer.itemId} className="text-sm text-slate-800">
            <p>
              <strong>{answer.text}</strong>
              {answer.note && <span className="text-slate-600"> — {answer.note}</span>}
            </p>
            {canEdit ? (
              <textarea
                className="field mt-1 min-h-16"
                rows={2}
                aria-label={`Tratativa do item: ${answer.text}`}
                placeholder="Ex.: manutenção agendada para 25/11; cobrada da empresa a entrega do manual, prazo dia 30"
                maxLength={CHECKLIST_LIMITS.treatment}
                disabled={busy}
                value={drafts[answer.itemId] ?? ''}
                onChange={e => setDrafts(current => ({ ...current, [answer.itemId]: e.target.value }))}
              />
            ) : (
              <p className={`mt-0.5 ${answer.treatment ? 'text-slate-800' : 'text-slate-500'}`}>
                {answer.treatment ? `Tratativa: ${answer.treatment.text}` : 'Sem tratativa ainda.'}
              </p>
            )}
            {answer.treatment && (
              <p className="mt-0.5 text-xs text-slate-500">
                Tratado{answer.treatment.byName ? ` por ${answer.treatment.byName}` : ''} em {signedAtText(answer.treatment.at)}
              </p>
            )}
          </li>
        ))}
      </ul>
      {canEdit && (
        <button
          type="button"
          className="button mt-3"
          disabled={busy || !dirty}
          onClick={() =>
            execute(
              { type: 'treat_run', id: run.id, treatments: items.map(a => ({ itemId: a.itemId, text: drafts[a.itemId] ?? '' })) },
              'Tratativa registrada',
            )
          }
        >
          <CheckCheck size={15} aria-hidden />
          Salvar tratativa
        </button>
      )}
    </div>
  );
}

type Filling = { equipment: ChecklistEquipment; model?: ChecklistModel; run?: ChecklistRun };
type Execute = (command: ChecklistCommand, done?: string) => Promise<boolean>;

/** Formulário de inspeção: uma linha por item, com Conforme / Não conforme / Não se aplica. */
function RunForm({
  filling,
  workId,
  today,
  canEdit,
  busy,
  execute,
  onClose,
  onNew,
}: {
  filling: Filling;
  workId: string;
  today: string;
  canEdit: boolean;
  busy: boolean;
  execute: Execute;
  onClose: () => void;
  /** Abre uma inspeção nova do mesmo checklist; ausente quando ele não aceita outra. */
  onNew?: () => void;
}) {
  const { equipment, model, run } = filling;
  // Na edição valem os itens que a inspeção guardou; na nova, os do modelo.
  const items = run ? run.answers.map(a => ({ id: a.itemId, text: a.text })) : (model?.items ?? []);
  const [doneOn, setDoneOn] = useState(run?.doneOn ?? today);
  const [note, setNote] = useState(run?.note ?? '');
  const [location, setLocation] = useState(run?.location ?? '');
  // O local aparece quando o modelo pede ou quando a inspeção já guarda um.
  const asksLocation = !!model?.asksLocation;
  const showLocation = asksLocation || !!run?.location;
  const [answers, setAnswers] = useState<AnswerDraft>(() =>
    Object.fromEntries((run?.answers ?? []).map(a => [a.itemId, { answer: a.answer, note: a.note }])),
  );
  const [operatorName, setOperatorName] = useState(run?.operatorName ?? '');
  const [operatorCompany, setOperatorCompany] = useState(run?.operatorCompany ?? '');
  const [signature, setSignature] = useState<string>();
  const [resign, setResign] = useState(!run?.signaturePath);
  // As fotos já gravadas entram pelo id; a miniatura chega quando as URLs assinadas carregam.
  const [photos, setPhotos] = useState<PhotoDraft[]>(() => (run?.photos ?? []).map(p => ({ id: p.id })));
  const files = useRunFiles(workId, run);
  const fileUrls = new Map(typeof files === 'object' ? files.photos.map(p => [p.id, p.url]) : []);
  const signatureUrl = typeof files === 'object' ? files.signatureUrl : null;
  const title = run?.modelName ?? model?.name ?? '';
  const missing = items.filter(item => !answers[item.id]?.answer).length;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const ok = await execute(
      {
        type: 'save_run',
        ...(run ? { id: run.id } : {}),
        workId,
        equipmentId: equipment.id,
        modelId: run?.modelId ?? model!.id,
        doneOn,
        ...(showLocation ? { location } : {}),
        answers: items.map(item => ({ itemId: item.id, answer: answers[item.id]!.answer!, note: answers[item.id]?.note ?? '' })),
        note,
        operatorName,
        operatorCompany,
        ...(signature ? { signature } : {}),
        photos: photos.map(photo => ({ id: photo.id, ...(photo.data ? { data: photo.data } : {}) })),
      },
      'Inspeção registrada',
    );
    if (ok) onClose();
  };

  return (
    <section data-tour="checklist-form" className="panel mb-6 p-5" aria-labelledby="ck-form-title">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="ck-form-title" className="text-base font-bold text-slate-900">
            {title} · {equipment.name}
            {run?.location ? ` · ${run.location}` : ''}
          </h2>
          <p className="text-sm text-slate-500">
            {FREQUENCY_LABEL[run?.frequency ?? model!.frequency]} · {equipment.equipmentType}
            {run ? ' · editando a inspeção registrada' : ''}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {run && onNew && (
            <button
              type="button"
              className="button-ghost"
              title="Outra pessoa usou o equipamento: registre mais uma inspeção deste checklist"
              onClick={onNew}
            >
              <Plus size={15} aria-hidden />
              Registrar outra inspeção
            </button>
          )}
          <button type="button" className="button-ghost" onClick={onClose}>
            <X size={15} aria-hidden />
            Fechar
          </button>
        </div>
      </div>
      {run && nonConformities(run) > 0 && (
        <div className="mb-4">
          <NcTreatments key={`${run.id}|${run.updatedAt}`} run={run} canEdit={canEdit} busy={busy} execute={execute} />
        </div>
      )}
      <form onSubmit={submit}>
        <fieldset disabled={!canEdit || busy} className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-sm font-medium text-slate-700">
              Data da inspeção
              <input type="date" className="field mt-1" value={doneOn} max={today} onChange={e => setDoneOn(e.target.value)} required />
            </label>
            {showLocation && (
              <label className="text-sm font-medium text-slate-700">
                Nº do equipamento ou pavimento
                <input
                  className="field mt-1"
                  value={location}
                  maxLength={CHECKLIST_LIMITS.location}
                  placeholder="Ex.: 3º pavimento, Betoneira 02"
                  required={asksLocation}
                  onChange={e => setLocation(e.target.value)}
                />
              </label>
            )}
            {canEdit && (
              <button
                type="button"
                className="button-ghost"
                onClick={() =>
                  setAnswers(current =>
                    Object.fromEntries(
                      items.map(item => [item.id, current[item.id]?.answer ? current[item.id] : { answer: 'c', note: '' }]),
                    ),
                  )
                }
              >
                <CheckCheck size={15} aria-hidden />
                Marcar os demais como conforme
              </button>
            )}
          </div>
          <AnswerList items={items} answers={answers} onChange={setAnswers} />
          <label className="block text-sm font-medium text-slate-700">
            Observação geral
            <input className="field mt-1" value={note} maxLength={CHECKLIST_LIMITS.note} onChange={e => setNote(e.target.value)} />
          </label>
          <div>
            <p className="mb-1 text-sm font-medium text-slate-700">Fotos (opcional, até {CHECKLIST_LIMITS.photos})</p>
            <PhotoPicker
              photos={photos.map(photo => (photo.data ? photo : { ...photo, url: fileUrls.get(photo.id) }))}
              onChange={setPhotos}
              disabled={!canEdit || busy}
            />
          </div>
          <div className="grid gap-4 rounded-xl bg-slate-50 p-3 sm:grid-cols-2">
            <div className="space-y-3">
              <label className="block text-sm font-medium text-slate-700">
                Responsável pelo preenchimento (opcional)
                <input
                  className="field mt-1"
                  value={operatorName}
                  maxLength={CHECKLIST_LIMITS.operator}
                  placeholder="Nome completo de quem preenche"
                  required={!!signature}
                  onChange={e => setOperatorName(e.target.value)}
                />
              </label>
              <label className="block text-sm font-medium text-slate-700">
                Empresa do responsável pelo preenchimento (opcional)
                <input
                  className="field mt-1"
                  value={operatorCompany}
                  maxLength={CHECKLIST_LIMITS.company}
                  placeholder="Empresa em que ele trabalha"
                  onChange={e => setOperatorCompany(e.target.value)}
                />
                <span className="mt-1 block text-xs font-normal text-slate-500">
                  Preenchendo por outra pessoa, como o operador do equipamento, escreva o nome e a empresa dela e peça a assinatura ao lado.
                </span>
              </label>
            </div>
            <div>
              <p className="mb-1 text-sm font-medium text-slate-700">Assinatura do responsável pelo preenchimento (opcional)</p>
              {resign ? (
                <SignaturePad onChange={setSignature} disabled={!canEdit || busy} />
              ) : (
                <>
                  {signatureUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element -- URL assinada do bucket privado
                    <img
                      src={signatureUrl}
                      alt={`Assinatura de ${run?.operatorName ?? 'quem preencheu'}`}
                      className="h-20 rounded-lg border border-slate-200 bg-white"
                    />
                  ) : (
                    <p className="text-xs text-slate-500">
                      {files === 'error' ? 'Assinatura guardada (não foi possível exibir).' : 'Carregando a assinatura…'}
                    </p>
                  )}
                  <p className="mt-1 text-xs text-slate-500">
                    {run?.signedAt ? `Assinado em ${signedAtText(run.signedAt)}. ` : ''}
                    {canEdit && (
                      <button type="button" className="text-link" onClick={() => setResign(true)}>
                        Assinar de novo
                      </button>
                    )}
                  </p>
                </>
              )}
            </div>
          </div>
          {canEdit && (
            <div className="flex flex-wrap items-center gap-3">
              <button type="submit" className="button" disabled={busy || missing > 0}>
                {busy ? 'Gravando…' : run ? 'Salvar alterações' : 'Registrar inspeção'}
              </button>
              {missing > 0 && (
                <span className="text-xs text-slate-500">
                  {missing === 1 ? 'Falta responder 1 item.' : `Faltam responder ${missing} itens.`}
                </span>
              )}
            </div>
          )}
        </fieldset>
      </form>
    </section>
  );
}

type ItemDraft = { key: string; id?: string; text: string };
let draftKey = 0;
const newDraft = (text = '', id?: string): ItemDraft => ({ key: `i${draftKey++}`, ...(id ? { id } : {}), text });

/** Editor de um modelo: nome, tipo de equipamento, periodicidade e a lista ordenada de itens. */
function ModelEditor({
  model,
  types,
  busy,
  execute,
  onClose,
}: {
  model?: ChecklistModel;
  types: string[];
  busy: boolean;
  execute: Execute;
  onClose: () => void;
}) {
  const [name, setName] = useState(model?.name ?? '');
  const [equipmentType, setEquipmentType] = useState(model?.equipmentType ?? '');
  const [frequency, setFrequency] = useState<ChecklistFrequency>(model?.frequency ?? 'daily');
  const [asksLocation, setAsksLocation] = useState(model?.asksLocation ?? false);
  const [items, setItems] = useState<ItemDraft[]>(() => (model ? model.items.map(item => newDraft(item.text, item.id)) : [newDraft()]));
  const [paste, setPaste] = useState('');

  const move = (index: number, delta: number) =>
    setItems(list => {
      const next = list.slice();
      const [item] = next.splice(index, 1);
      next.splice(index + delta, 0, item);
      return next;
    });
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const ok = await execute(
      {
        type: 'save_model',
        ...(model ? { id: model.id } : {}),
        name,
        equipmentType,
        frequency,
        asksLocation,
        items: items.filter(item => item.text.trim()).map(item => ({ ...(item.id ? { id: item.id } : {}), text: item.text })),
      },
      model ? 'Checklist atualizado' : 'Checklist criado',
    );
    if (ok) onClose();
  };

  return (
    <form onSubmit={submit} className="mb-4 rounded-xl bg-slate-50 p-4">
      <fieldset disabled={busy} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-12">
          <label className="text-sm font-medium text-slate-700 sm:col-span-5">
            Nome do checklist
            <input
              className="field mt-1"
              value={name}
              maxLength={80}
              required
              placeholder="Betoneira — diário"
              onChange={e => setName(e.target.value)}
            />
          </label>
          <label className="text-sm font-medium text-slate-700 sm:col-span-4">
            Tipo de equipamento
            <input
              className="field mt-1"
              list="ck-types"
              value={equipmentType}
              maxLength={80}
              required
              placeholder="Betoneira"
              onChange={e => setEquipmentType(e.target.value)}
            />
          </label>
          <label className="text-sm font-medium text-slate-700 sm:col-span-3">
            Periodicidade
            <select className="field mt-1" value={frequency} onChange={e => setFrequency(e.target.value as ChecklistFrequency)}>
              {CHECKLIST_FREQUENCIES.map(option => (
                <option key={option} value={option}>
                  {FREQUENCY_OPTION_LABEL[option]}
                </option>
              ))}
            </select>
          </label>
        </div>
        {frequency === 'once' && (
          <p className="text-xs text-slate-600">
            Liberação: sem prazo e sem cobrança. É registrada quando houver a situação (o equipamento chegou, voltou da manutenção, foi
            remontado), quantas vezes for preciso.
          </p>
        )}
        <label className="flex items-start gap-2 text-sm text-slate-700">
          <input type="checkbox" className="mt-0.5" checked={asksLocation} onChange={e => setAsksLocation(e.target.checked)} />
          <span>
            <span className="font-medium">Pedir o nº do equipamento ou o pavimento a quem preenche</span>
            <span className="block text-xs text-slate-500">
              Para o checklist que vale para vários lugares (por pavimento, por máquina): o campo fica obrigatório e o checklist pode ser
              preenchido de novo no período, uma vez por local.
            </span>
          </span>
        </label>
        <datalist id="ck-types">
          {types.map(type => (
            <option key={type} value={type} />
          ))}
        </datalist>
        <div>
          <p className="mb-2 text-sm font-medium text-slate-700">Itens a conferir</p>
          <ol className="space-y-2">
            {items.map((item, index) => (
              <li key={item.key} className="flex items-center gap-2">
                <span className="w-6 text-right text-xs tabular-nums text-slate-400">{index + 1}.</span>
                <input
                  className="field flex-1"
                  aria-label={`Item ${index + 1}`}
                  value={item.text}
                  maxLength={200}
                  placeholder="Ex.: Proteção das partes móveis instalada e íntegra"
                  onChange={e => setItems(list => list.map(other => (other.key === item.key ? { ...other, text: e.target.value } : other)))}
                />
                <button
                  type="button"
                  className="rounded-md p-1.5 text-slate-400 hover:bg-white hover:text-slate-700 disabled:opacity-30"
                  aria-label={`Subir o item ${index + 1}`}
                  disabled={index === 0}
                  onClick={() => move(index, -1)}
                >
                  <ArrowUp size={15} aria-hidden />
                </button>
                <button
                  type="button"
                  className="rounded-md p-1.5 text-slate-400 hover:bg-white hover:text-slate-700 disabled:opacity-30"
                  aria-label={`Descer o item ${index + 1}`}
                  disabled={index === items.length - 1}
                  onClick={() => move(index, 1)}
                >
                  <ArrowDown size={15} aria-hidden />
                </button>
                <button
                  type="button"
                  className="rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-danger disabled:opacity-30"
                  aria-label={`Remover o item ${index + 1}`}
                  disabled={items.length === 1}
                  onClick={() => setItems(list => list.filter(other => other.key !== item.key))}
                >
                  <Trash2 size={15} aria-hidden />
                </button>
              </li>
            ))}
          </ol>
          <button type="button" className="text-link mt-2 text-xs" onClick={() => setItems(list => [...list, newDraft()])}>
            + Adicionar item
          </button>
        </div>
        <details>
          <summary className="cursor-pointer text-xs font-medium text-slate-600">Colar vários itens de uma vez (um por linha)</summary>
          <textarea
            className="field mt-2 h-28"
            aria-label="Itens, um por linha"
            value={paste}
            onChange={e => setPaste(e.target.value)}
            placeholder="Cole aqui a lista da ficha que vocês usam hoje"
          />
          <button
            type="button"
            className="button-ghost mt-2"
            disabled={!paste.trim()}
            onClick={() => {
              const lines = paste
                .split('\n')
                .map(line => line.replace(/^\s*(\d+[.)-]?|[-•*])\s*/, '').trim())
                .filter(Boolean);
              setItems(list => [...list.filter(item => item.text.trim()), ...lines.map(line => newDraft(line.slice(0, 200)))]);
              setPaste('');
            }}
          >
            Acrescentar à lista
          </button>
        </details>
        <div className="flex flex-wrap gap-2">
          <button type="submit" className="button" disabled={busy}>
            {busy ? 'Gravando…' : model ? 'Salvar checklist' : 'Criar checklist'}
          </button>
          <button type="button" className="button-ghost" onClick={onClose}>
            Cancelar
          </button>
        </div>
        {model && (
          <p className="text-xs text-slate-500">
            As inspeções já registradas guardam os itens como estavam no dia: editar aqui só vale daqui em diante.
          </p>
        )}
      </fieldset>
    </form>
  );
}

/** A página da aba. O `Suspense` é o que o Next pede para `useSearchParams` (o checklist a preencher pode vir em
 * `?preencher=<equipamento>&checklist=<modelo>`, dos dashboards). */
export function ChecklistOverview({ workId }: { workId: string }) {
  return (
    <Suspense fallback={<LoadState rows={8} />}>
      <ChecklistPage workId={workId} />
    </Suspense>
  );
}

function ChecklistPage({ workId }: { workId: string }) {
  const searchParams = useSearchParams();
  const linkedEquipment = searchParams.get('preencher');
  const linkedModel = searchParams.get('checklist');
  // Do planejamento a tela só lê a obra e os usuários (perfil e nome de quem inspecionou): abre pela base, sem
  // esperar a carga completa (22/12/2026). Os checklists têm leitura própria (`useChecklist`).
  const context = usePlanningBase();
  const { state, reload, execute: send } = useChecklist(workId);
  const { toast } = useToast();
  const confirm = useConfirm();
  const [busy, setBusy] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [chosenFilling, setFilling] = useState<{ equipmentId: string; modelId?: string; runId?: string }>();
  const [editingModel, setEditingModel] = useState<string | 'new'>();
  const [equipmentForm, setEquipmentForm] = useState({ name: '', equipmentType: '' });
  const [showInactive, setShowInactive] = useState(false);
  const [openRun, setOpenRun] = useState<string>();
  const [linkOf, setLinkOf] = useState<string>();
  const [modelsOf, setModelsOf] = useState<string>();
  // "Manter a página limpa" (pedido da equipe de SST, 19/11/2026): o histórico e os modelos abrem recolhidos.
  const [showHistory, setShowHistory] = useState(false);
  const [showModels, setShowModels] = useState(false);
  // Desde 01/12/2026 o trabalho do dia fica em "Checklists de hoje"; os equipamentos (QR e cadastro) abrem recolhidos.
  const [showEquipment, setShowEquipment] = useState(false);
  const [showReport, setShowReport] = useState(false);
  // Link dos dashboards (09/12/2026, pedido da equipe de SST: "clicar no campo em vermelho direcionando para o
  // preenchimento pendente"): `?preencher=<equipamento>&checklist=<modelo>`. O checklist pedido abre no formulário
  // (valor derivado em `filling`, sem efeito) enquanto espera inspeção hoje, a pessoa registra inspeções e ainda não
  // fechou o formulário. O que não dá para abrir (já feito, consulta, não encontrado) vira um aviso, uma vez.
  const [linkDismissed, setLinkDismissed] = useState(false);
  const linkedDue = useMemo(
    () =>
      state.status === 'ready' && linkedEquipment && linkedModel
        ? checklistBoard(state.data, state.data.today)
            .flatMap(row => row.dues)
            .find(d => d.equipment.id === linkedEquipment && d.model.id === linkedModel)
        : undefined,
    [state, linkedEquipment, linkedModel],
  );
  const linkedOpens = state.status === 'ready' && state.data.canEdit && !!linkedDue && awaitsRun(linkedDue.status);
  // Depois que o link abriu o formulário (ou avisou), nada mais: gravar a inspeção muda a situação para "feito", e
  // isso não é motivo para o aviso de "já foi feito hoje".
  const linkSettled = useRef(false);
  useEffect(() => {
    if (linkSettled.current || !linkedEquipment || !linkedModel || state.status !== 'ready') return;
    linkSettled.current = true;
    if (linkedOpens) return;
    if (!linkedDue) {
      toast({
        title: 'Checklist não encontrado',
        description: 'O link pedia um checklist que não está mais ligado a este equipamento, ou o equipamento foi desativado.',
        tone: 'info',
      });
      return;
    }
    const name = `${linkedDue.model.name} de ${linkedDue.equipment.name}`;
    if (!state.data.canEdit) {
      toast({
        title: `${name}: você está em modo de consulta`,
        description: 'Técnicos de segurança (TST) e administradores registram inspeções.',
        tone: 'info',
      });
      return;
    }
    toast({
      title: `${name} já foi feito hoje`,
      description: 'Está em Realizados. Para registrar outra inspeção, abra o checklist feito e use “Registrar outra inspeção”.',
      tone: 'info',
    });
  }, [linkedDue, linkedEquipment, linkedModel, linkedOpens, state, toast]);

  if (context.state !== 'ready') return <LoadState error={context.state === 'error'} />;
  const { planning } = context;
  const work = planning.data.works.find(w => w.id === workId);
  const actor = planning.data.users.find(u => u.id === context.actorId);
  if (!work || !actor?.workIds.includes(workId)) return <Missing label="Obra não encontrada" />;

  const header = (
    <TabHeader
      workId={workId}
      section="checklist"
      helpTitle="Como funciona: checklist de equipamentos"
      description="A inspeção diária, semanal e mensal dos equipamentos da obra: o que está em dia, o que falta e onde há não conformidade."
      help={
        <>
          <p>
            O <strong>modelo</strong> é a ficha: um tipo de equipamento, uma periodicidade (diário, semanal ou mensal) e os itens a
            conferir. A lista de modelos é a mesma para todas as obras.
          </p>
          <p>
            O <strong>equipamento</strong> é o que existe nesta obra (“Betoneira 01”). Ele recebe sozinho os modelos do tipo dele; em
            <strong> Checklists do QR</strong>, o administrador tira um desses ou inclui um de outro tipo.
          </p>
          <p>
            A <strong>inspeção</strong> é o modelo preenchido num dia: cada item é Conforme, Não conforme (com a descrição) ou Não se
            aplica. Em <strong>Checklists de hoje</strong>, à esquerda fica o que falta e à direita o que já foi feito: o diário vale no
            dia, o semanal na semana (segunda a domingo) e o mensal por 30 dias depois da última inspeção. A liberação não tem prazo.
          </p>
          <p>
            Cada equipamento tem um <strong>QR</strong> para colar na máquina: o operador aponta a câmera do celular e preenche os
            checklists pendentes, com fotos e assinatura, sem login.
          </p>
          <p>
            O que não se aplica no dia (sem serviço no balancim, por exemplo) recebe <strong>baixa</strong>: marque um ou vários pendentes e
            use “Dar baixa”. Eles saem dos pendentes e ficam guardados em “Baixa: não se aplica”.
          </p>
          <p>
            Quando o mesmo item sai não conforme em 3 inspeções seguidas, o sistema manda o aviso de embargo por e-mail aos TSTs e aos
            engenheiros da obra (liberação “Aviso de embargo” em Configurações → Usuários), e o checklist mostra o embargo até uma inspeção
            sem essa não conformidade. O <strong>Relatório em PDF</strong> junta as inspeções do período com respostas, tratativas, fotos e
            assinaturas, para a fiscalização.
          </p>
          <p>
            Técnicos de segurança (TST) e administradores registram e corrigem inspeções. O cadastro de modelos e equipamentos e a troca do
            link do QR são só dos administradores. Os demais consultam.
          </p>
        </>
      }
    />
  );

  if (state.status === 'loading') return <LoadState rows={8} />;
  if (state.status === 'error')
    return (
      <>
        {header}
        <div className="panel space-y-4 p-6">
          <Callout tone="danger" role="alert">
            Não foi possível carregar os checklists. {state.message}
          </Callout>
          <button
            type="button"
            className="button-ghost"
            disabled={retrying}
            onClick={() => {
              setRetrying(true);
              reload().finally(() => setRetrying(false));
            }}
          >
            <RefreshCw size={15} aria-hidden />
            {retrying ? 'Tentando…' : 'Tentar de novo'}
          </button>
        </div>
      </>
    );
  if (state.status === 'unavailable')
    return (
      <>
        {header}
        <Callout tone="warning" role="status">
          O checklist de equipamentos ainda não está disponível neste ambiente: falta aplicar a migração 0047_equipment_checklist.sql no
          Supabase. As demais abas seguem normais.
        </Callout>
      </>
    );

  const { data } = state;
  const { canEdit, canManage, today } = data;
  const board = checklistBoard(data, today);
  const summary = checklistSummary(board);
  const types = equipmentTypes(data);
  const history = recentRuns(data.runs).slice(0, 30);
  const openHistory = history.filter(run => openNonConformities(run) > 0).length;
  const equipmentById = new Map(data.equipment.map(e => [e.id, e]));
  const inactiveEquipment = data.equipment.filter(e => !e.active);
  const models = data.models
    .filter(m => showInactive || m.active)
    .sort((a, b) => a.equipmentType.localeCompare(b.equipmentType, 'pt-BR') || a.name.localeCompare(b.name, 'pt-BR'));
  const inactiveModels = data.models.filter(m => !m.active).length;

  const execute: Execute = async (command, done) => {
    setBusy(true);
    try {
      await send(command);
      if (done) toast({ title: done });
      return true;
    } catch (error) {
      toast({ title: 'Não foi possível gravar', description: error instanceof Error ? error.message : undefined, tone: 'danger' });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const filling =
    chosenFilling ??
    (linkedDue && linkedOpens && !linkDismissed ? { equipmentId: linkedDue.equipment.id, modelId: linkedDue.model.id } : undefined);
  const fillingEquipment = filling ? equipmentById.get(filling.equipmentId) : undefined;
  const fillingRun = filling?.runId ? data.runs.find(r => r.id === filling.runId) : undefined;
  const fillingModel = filling?.modelId ? data.models.find(m => m.id === filling.modelId) : undefined;
  const fillingReady = fillingEquipment && (fillingRun || fillingModel);

  const addEquipment = async (event: FormEvent) => {
    event.preventDefault();
    if (await execute({ type: 'save_equipment', workId, ...equipmentForm }, 'Equipamento cadastrado'))
      setEquipmentForm(form => ({ name: '', equipmentType: form.equipmentType }));
  };
  const renameEquipment = async (equipment: ChecklistEquipment) => {
    const name = window.prompt('Identificação do equipamento', equipment.name);
    if (name === null || name.trim() === equipment.name) return;
    await execute(
      { type: 'save_equipment', id: equipment.id, workId, name, equipmentType: equipment.equipmentType },
      'Equipamento renomeado',
    );
  };
  const deactivateEquipment = async (equipment: ChecklistEquipment) => {
    const ok = await confirm({
      title: `Desativar ${equipment.name}?`,
      description:
        'Ele sai do quadro (saiu da obra, por exemplo). As inspeções já registradas continuam no histórico, e dá para reativar depois.',
      confirmLabel: 'Desativar',
    });
    if (ok) await execute({ type: 'set_equipment_active', id: equipment.id, active: false }, 'Equipamento desativado');
  };
  const deleteRun = async (run: ChecklistRun) => {
    const ok = await confirm({
      title: isSkippedRun(run) ? 'Excluir a marca de "não se aplica"?' : 'Excluir esta inspeção?',
      description: `${run.modelName} · ${equipmentById.get(run.equipmentId)?.name ?? 'equipamento'}${run.location ? ` (${run.location})` : ''} · ${formatChecklistDay(run.doneOn)}. Não dá para desfazer.`,
      confirmLabel: 'Excluir',
      tone: 'danger',
    });
    if (ok) await execute({ type: 'delete_run', id: run.id }, 'Inspeção excluída');
  };

  /** "Não se aplica" (dar baixa) de um ou de vários pendentes de uma vez, com um motivo só. */
  const skipDues = async (dues: ChecklistDue[]): Promise<boolean> => {
    if (!dues.length) return false;
    const one = dues.length === 1 ? dues[0] : undefined;
    const note = window.prompt(
      one
        ? `Dar baixa em "${one.model.name}" de ${one.equipment.name}: não se aplica ${SKIP_PERIOD[one.model.frequency]}?\n\nMotivo (opcional):`
        : `Dar baixa em ${dues.length} checklists: não se aplica (hoje no diário, na semana no semanal, por 30 dias no mensal)?\n\nMotivo (opcional):`,
      'Sem serviço no dia',
    );
    if (note === null) return false;
    return execute(
      one
        ? { type: 'skip_run', workId, equipmentId: one.equipment.id, modelId: one.model.id, note }
        : { type: 'skip_runs', workId, items: dues.map(d => ({ equipmentId: d.equipment.id, modelId: d.model.id })), note },
      one ? `Baixa registrada: não se aplica ${SKIP_PERIOD[one.model.frequency]}` : `Baixa registrada em ${dues.length} checklists`,
    );
  };
  const openDue = (due: ChecklistDue, fresh: boolean) => {
    setFilling({ equipmentId: due.equipment.id, modelId: due.model.id, runId: fresh ? undefined : due.run?.id });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <>
      {header}
      {!canEdit && (
        <div className="mb-4">
          <Callout tone="info">
            Você está em modo de consulta: técnicos de segurança (TST) e administradores registram inspeções, e o cadastro é dos
            administradores.
          </Callout>
        </div>
      )}

      <div data-tour="checklist-cards" className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Pendentes hoje"
          value={summary.due.daily.pending}
          tone={summary.due.daily.pending ? 'warning' : 'default'}
          hint={summary.due.daily.total ? `de ${summary.due.daily.total} diários` : 'nenhum checklist diário'}
        />
        <StatCard
          label="Pendentes na semana"
          value={summary.due.weekly.pending}
          tone={summary.due.weekly.pending ? 'warning' : 'default'}
          hint={summary.due.weekly.total ? `de ${summary.due.weekly.total} semanais` : 'nenhum checklist semanal'}
        />
        <StatCard
          label="Mensais vencidos"
          value={summary.due.monthly.pending}
          tone={summary.due.monthly.pending ? 'danger' : 'default'}
          hint={
            summary.due.monthly.total
              ? `de ${summary.due.monthly.total} mensais · vencem 30 dias depois da última inspeção`
              : 'nenhum checklist mensal'
          }
        />
        <StatCard
          label="Não conformidade sem tratativa"
          value={summary.nonconforming}
          tone={summary.nonconforming ? 'danger' : 'default'}
          hint={
            summary.treated
              ? `${summary.treated} ${summary.treated === 1 ? 'tratada' : 'tratadas'} pelo TST no período`
              : 'checklists do período corrente'
          }
        />
      </div>

      {fillingReady && (
        <RunForm
          key={`${filling!.equipmentId}|${filling!.modelId ?? ''}|${filling!.runId ?? ''}`}
          filling={{ equipment: fillingEquipment, model: fillingModel, run: fillingRun }}
          workId={workId}
          today={today}
          canEdit={canEdit}
          busy={busy}
          execute={execute}
          onClose={() => {
            setFilling(undefined);
            setLinkDismissed(true);
          }}
          onNew={
            // Outra inspeção do mesmo checklist (o equipamento usado por mais de uma pessoa no dia; desde 01/12/2026,
            // também a liberação, registrada a cada situação).
            canEdit &&
            fillingRun &&
            fillingEquipment.active &&
            fillingModel &&
            modelsFor(fillingEquipment, data.models).some(m => m.id === fillingModel.id)
              ? () => setFilling({ equipmentId: fillingEquipment.id, modelId: fillingModel.id })
              : undefined
          }
        />
      )}

      <section data-tour="checklist-today" className="panel mb-6 p-5" aria-labelledby="ck-today">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="ck-today" className="text-base font-bold text-slate-900">
              Checklists de hoje · {formatChecklistDay(today)}
            </h2>
            <p className="text-sm text-slate-500">
              {canEdit
                ? 'À esquerda o que falta fazer; à direita o que já foi feito. Marque os que não se aplicam hoje e dê baixa de uma vez.'
                : 'À esquerda o que falta fazer; à direita o que já foi feito. Clique em Abrir para ver as respostas.'}
            </p>
          </div>
          <button type="button" className="button-ghost" aria-expanded={showReport} onClick={() => setShowReport(value => !value)}>
            <FileText size={15} aria-hidden />
            Relatório em PDF
          </button>
        </div>
        {showReport && (
          <ChecklistReportPanel
            workId={workId}
            today={today}
            equipment={data.equipment}
            models={data.models}
            onClose={() => setShowReport(false)}
          />
        )}
        {board.length === 0 ? (
          <Empty>
            {canManage
              ? 'Nenhum equipamento cadastrado nesta obra. Cadastre o primeiro em “Equipamentos e QR”.'
              : 'Nenhum equipamento cadastrado nesta obra ainda. O cadastro é feito pelos administradores.'}
          </Empty>
        ) : (
          <TodayBoard
            board={board}
            runs={data.runs}
            today={today}
            canEdit={canEdit}
            busy={busy}
            withoutModel={summary.withoutModel}
            onOpen={openDue}
            onSkip={skipDues}
            onUndoSkip={due =>
              due.skip && execute({ type: 'delete_run', id: due.skip.id }, 'Baixa desfeita: o checklist voltou a pendente')
            }
            onShowEquipment={() => {
              setShowEquipment(true);
              document.getElementById('ck-board')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
          />
        )}
      </section>

      <section data-tour="checklist-board" className="panel mb-6 p-5" aria-labelledby="ck-board">
        <div className={`flex flex-wrap items-end justify-between gap-3 ${showEquipment ? 'mb-4' : ''}`}>
          <div>
            <h2 id="ck-board" className="text-base font-bold text-slate-900">
              <button
                type="button"
                className="flex items-center gap-2 text-left"
                aria-expanded={showEquipment}
                aria-controls="ck-board-body"
                onClick={() => setShowEquipment(value => !value)}
              >
                <ChevronDown
                  size={18}
                  aria-hidden
                  className={`shrink-0 text-slate-500 transition-transform ${showEquipment ? '' : '-rotate-90'}`}
                />
                Equipamentos e QR
                <span className="text-sm font-normal text-slate-500">· {board.length}</span>
              </button>
            </h2>
            <p className="text-sm text-slate-500">
              O QR de cada equipamento é o link do operador.{canManage ? ' Aqui ficam o cadastro e os checklists de cada QR.' : ''}
            </p>
          </div>
          {canEdit && board.length > 0 && (
            <a className="button-ghost" href={`/imprimir/checklist/${encodeURIComponent(workId)}`} target="_blank" rel="noreferrer">
              <Printer size={15} aria-hidden />
              Imprimir etiquetas com QR
            </a>
          )}
        </div>
        {!showEquipment ? null : board.length === 0 ? (
          <Empty>
            {canManage
              ? 'Nenhum equipamento cadastrado nesta obra. Cadastre o primeiro abaixo.'
              : 'Nenhum equipamento cadastrado nesta obra ainda. O cadastro é feito pelos administradores.'}
          </Empty>
        ) : (
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
            {board.map(row => (
              <li key={row.equipment.id} className="flex flex-wrap items-start gap-3 p-3">
                <div className="w-full min-w-0 sm:w-56">
                  <p className="truncate text-sm font-bold text-slate-800">{row.equipment.name}</p>
                  <p className="truncate text-xs text-slate-500">{row.equipment.equipmentType}</p>
                  {canEdit && (
                    <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
                      <button
                        type="button"
                        className="text-link inline-flex items-center gap-1 text-xs"
                        aria-expanded={linkOf === row.equipment.id}
                        onClick={() => {
                          setModelsOf(undefined);
                          setLinkOf(linkOf === row.equipment.id ? undefined : row.equipment.id);
                        }}
                      >
                        <QrIcon size={13} aria-hidden />
                        QR do operador
                      </button>
                      {canManage && (
                        <>
                          <button
                            type="button"
                            className="text-link inline-flex items-center gap-1 text-xs"
                            aria-expanded={modelsOf === row.equipment.id}
                            onClick={() => {
                              setLinkOf(undefined);
                              setModelsOf(modelsOf === row.equipment.id ? undefined : row.equipment.id);
                            }}
                          >
                            <ListChecks size={13} aria-hidden />
                            Checklists do QR
                          </button>
                          <button
                            type="button"
                            className="text-link text-xs"
                            disabled={busy}
                            onClick={() => renameEquipment(row.equipment)}
                          >
                            Renomear
                          </button>
                          <button
                            type="button"
                            className="text-link text-xs"
                            disabled={busy}
                            onClick={() => deactivateEquipment(row.equipment)}
                          >
                            Desativar
                          </button>
                        </>
                      )}
                    </p>
                  )}
                </div>
                <div className="flex min-w-0 flex-1 flex-wrap gap-2">
                  {row.dues.length === 0 && (
                    <p className="text-xs text-warning">
                      {row.equipment.hiddenModelIds.length || row.equipment.extraModelIds.length
                        ? `Nenhum checklist ligado a este QR. ${canManage ? 'Inclua em “Checklists do QR”.' : ''}`
                        : `Nenhum checklist para o tipo “${row.equipment.equipmentType}”. ${canManage ? 'Crie um modelo abaixo ou inclua um de outro tipo em “Checklists do QR”.' : ''}`}
                    </p>
                  )}
                  {row.dues.length > 0 && (
                    // A situação de cada checklist fica em "Checklists de hoje"; aqui, só o que o QR mostra.
                    <ul className="flex flex-wrap gap-1.5" aria-label={`Checklists do QR de ${row.equipment.name}`}>
                      {row.dues.map(due => (
                        <li
                          key={due.model.id}
                          className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs text-slate-700"
                        >
                          {FREQUENCY_LABEL[due.model.frequency]} · {due.model.name}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                {canManage && modelsOf === row.equipment.id && (
                  <EquipmentModels
                    key={`${row.equipment.id}|${row.equipment.updatedAt}`}
                    equipment={row.equipment}
                    models={data.models}
                    busy={busy}
                    execute={execute}
                    onClose={() => setModelsOf(undefined)}
                  />
                )}
                {canEdit && linkOf === row.equipment.id && (
                  <EquipmentLink
                    equipment={row.equipment}
                    workId={workId}
                    canManage={canManage}
                    busy={busy}
                    execute={execute}
                    onClose={() => setLinkOf(undefined)}
                  />
                )}
              </li>
            ))}
          </ul>
        )}
        {showEquipment && canManage && (
          <form onSubmit={addEquipment} className="mt-4 grid gap-3 rounded-xl bg-slate-50 p-3 sm:grid-cols-12">
            <label className="text-xs font-medium text-slate-600 sm:col-span-5">
              Identificação do equipamento
              <input
                className="field mt-1"
                value={equipmentForm.name}
                maxLength={80}
                required
                placeholder="Betoneira 01"
                onChange={e => setEquipmentForm(form => ({ ...form, name: e.target.value }))}
              />
            </label>
            <label className="text-xs font-medium text-slate-600 sm:col-span-5">
              Tipo
              <input
                className="field mt-1"
                list="ck-types-equipment"
                value={equipmentForm.equipmentType}
                maxLength={80}
                required
                placeholder="Betoneira"
                onChange={e => setEquipmentForm(form => ({ ...form, equipmentType: e.target.value }))}
              />
              {equipmentForm.equipmentType.trim() && !types.some(t => checklistKey(t) === checklistKey(equipmentForm.equipmentType)) && (
                <span className="mt-1 block text-xs text-warning">Tipo novo: ainda sem checklist.</span>
              )}
            </label>
            <datalist id="ck-types-equipment">
              {types.map(type => (
                <option key={type} value={type} />
              ))}
            </datalist>
            <div className="flex items-end sm:col-span-2">
              <button type="submit" className="button w-full" disabled={busy}>
                <Plus size={15} aria-hidden />
                Cadastrar
              </button>
            </div>
          </form>
        )}
        {showEquipment && inactiveEquipment.length > 0 && (
          <details className="mt-3">
            <summary className="cursor-pointer text-xs font-medium text-slate-600">
              Equipamentos desativados ({inactiveEquipment.length})
            </summary>
            <ul className="mt-2 space-y-1">
              {inactiveEquipment.map(equipment => (
                <li key={equipment.id} className="flex items-center gap-3 text-sm text-slate-600">
                  {equipment.name} · {equipment.equipmentType}
                  {canManage && (
                    <button
                      type="button"
                      className="text-link text-xs"
                      disabled={busy}
                      onClick={() => execute({ type: 'set_equipment_active', id: equipment.id, active: true }, 'Equipamento reativado')}
                    >
                      Reativar
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>

      <section data-tour="checklist-history" className="panel mb-6 p-5" aria-labelledby="ck-history">
        <h2 id="ck-history" className="text-base font-bold text-slate-900">
          <button
            type="button"
            className="flex w-full items-center gap-2 text-left"
            aria-expanded={showHistory}
            aria-controls="ck-history-body"
            onClick={() => setShowHistory(value => !value)}
          >
            <ChevronDown
              size={18}
              aria-hidden
              className={`shrink-0 text-slate-500 transition-transform ${showHistory ? '' : '-rotate-90'}`}
            />
            Últimas inspeções
            <span className="text-sm font-normal text-slate-500">
              · {history.length}
              {openHistory > 0 && <span className="text-danger"> · {openHistory} com não conformidade sem tratativa</span>}
            </span>
          </button>
        </h2>
        {showHistory && (
          <div id="ck-history-body" className="mt-1">
            <p className="mb-4 text-sm text-slate-500">As 30 mais recentes dos últimos 120 dias.</p>
            {history.length === 0 ? (
              <Empty>Nenhuma inspeção registrada ainda.</Empty>
            ) : (
              <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                {history.map(run => {
                  const nc = nonConformities(run);
                  const untreated = openNonConformities(run);
                  const skipped = isSkippedRun(run);
                  const open = openRun === run.id && !skipped;
                  const author = operatorLabel(run) || planning.data.users.find(u => u.id === run.createdBy)?.name;
                  return (
                    <li key={run.id} className="p-3">
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                        <span className="w-24 text-sm tabular-nums text-slate-600">{formatChecklistDay(run.doneOn)}</span>
                        <span className="min-w-0 flex-1 text-sm text-slate-800">
                          <strong>{equipmentById.get(run.equipmentId)?.name ?? 'Equipamento'}</strong> · {run.modelName}
                          {run.location ? ` · ${run.location}` : ''}
                          {author && <span className="text-slate-500"> · {author}</span>}
                          {run.source === 'link' && (
                            <span className="ml-2 rounded-full bg-primary-soft px-2 py-0.5 text-[11px] font-semibold text-primary-ink">
                              pelo QR
                            </span>
                          )}
                        </span>
                        <span
                          className={`text-xs font-bold ${skipped ? 'text-slate-500' : untreated ? 'text-danger' : nc ? 'text-sky-800' : 'text-success'}`}
                        >
                          {skipped
                            ? `Não se aplica${run.note ? `: ${run.note}` : ''}`
                            : untreated
                              ? `${nc} não conforme${nc > 1 ? 's' : ''}${untreated < nc ? ` (${untreated} sem tratativa)` : ''}`
                              : nc
                                ? `${nc} não conforme${nc > 1 ? 's' : ''}, tratada${nc > 1 ? 's' : ''}`
                                : 'Conforme'}
                        </span>
                        {!skipped && (
                          <button
                            type="button"
                            className="text-link text-xs"
                            aria-expanded={open}
                            onClick={() => setOpenRun(open ? undefined : run.id)}
                          >
                            {open ? 'Fechar' : nc && canEdit ? 'Ver respostas e tratar' : 'Ver respostas'}
                          </button>
                        )}
                        {canEdit && (
                          <>
                            {!skipped && (
                              <button
                                type="button"
                                className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                                aria-label="Editar a inspeção"
                                onClick={() => {
                                  setFilling({ equipmentId: run.equipmentId, modelId: run.modelId, runId: run.id });
                                  window.scrollTo({ top: 0, behavior: 'smooth' });
                                }}
                              >
                                <Pencil size={15} aria-hidden />
                              </button>
                            )}
                            <button
                              type="button"
                              className="rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-danger"
                              aria-label={skipped ? 'Excluir a marca de não se aplica' : 'Excluir a inspeção'}
                              disabled={busy}
                              onClick={() => deleteRun(run)}
                            >
                              <Trash2 size={15} aria-hidden />
                            </button>
                          </>
                        )}
                      </div>
                      {open && (
                        <ol className="mt-2 space-y-1 rounded-lg bg-slate-50 p-3">
                          {run.answers.map((answer, index) => (
                            <li key={answer.itemId} className="text-sm text-slate-700">
                              <span className="mr-2 tabular-nums text-slate-400">{index + 1}.</span>
                              {answer.text} —{' '}
                              <strong
                                className={
                                  answer.answer === 'nc' ? 'text-danger' : answer.answer === 'c' ? 'text-success' : 'text-slate-500'
                                }
                              >
                                {ANSWER_LABEL[answer.answer]}
                              </strong>
                              {answer.note && <span className="text-slate-600">: {answer.note}</span>}
                            </li>
                          ))}
                          {run.note && <li className="pt-1 text-sm text-slate-600">Observação: {run.note}</li>}
                          {nc > 0 && (
                            <li className="pt-2">
                              <NcTreatments key={`${run.id}|${run.updatedAt}`} run={run} canEdit={canEdit} busy={busy} execute={execute} />
                            </li>
                          )}
                          <li>
                            <RunEvidence workId={workId} run={run} />
                          </li>
                        </ol>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </section>

      <section data-tour="checklist-models" className="panel p-5" aria-labelledby="ck-models">
        <div className={`flex flex-wrap items-end justify-between gap-3 ${showModels || editingModel !== undefined ? 'mb-4' : ''}`}>
          <div>
            <h2 id="ck-models" className="text-base font-bold text-slate-900">
              <button
                type="button"
                className="flex items-center gap-2 text-left"
                aria-expanded={showModels}
                aria-controls="ck-models-body"
                onClick={() => setShowModels(value => !value)}
              >
                <ChevronDown
                  size={18}
                  aria-hidden
                  className={`shrink-0 text-slate-500 transition-transform ${showModels ? '' : '-rotate-90'}`}
                />
                Modelos de checklist
                <span className="text-sm font-normal text-slate-500">· {data.models.filter(m => m.active).length}</span>
              </button>
            </h2>
            <p className="text-sm text-slate-500">
              Lista única para todas as obras. Alterar aqui vale para todas. {canManage ? '' : 'Só administradores criam e editam.'}
            </p>
          </div>
          {canManage && editingModel === undefined && (
            <button
              type="button"
              className="button"
              onClick={() => {
                setShowModels(true);
                setEditingModel('new');
              }}
            >
              <Plus size={15} aria-hidden />
              Novo checklist
            </button>
          )}
        </div>
        {canManage && editingModel !== undefined && (
          <ModelEditor
            key={editingModel}
            model={editingModel === 'new' ? undefined : data.models.find(m => m.id === editingModel)}
            types={types}
            busy={busy}
            execute={execute}
            onClose={() => setEditingModel(undefined)}
          />
        )}
        {!showModels ? null : models.length === 0 ? (
          <Empty>
            {canManage
              ? 'Nenhum modelo ainda. Crie o primeiro com os itens da ficha que vocês usam hoje.'
              : 'Nenhum modelo cadastrado ainda. Os administradores criam os modelos.'}
          </Empty>
        ) : (
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
            {models.map(model => (
              <li key={model.id} className="p-3">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <span className="min-w-0 flex-1 text-sm text-slate-800">
                    <strong>{model.name}</strong>
                    <span className="text-slate-500">
                      {' '}
                      · {model.equipmentType} · {FREQUENCY_LABEL[model.frequency]}
                      {model.asksLocation ? ' · pede nº do equipamento ou pavimento' : ''} · {model.items.length}{' '}
                      {model.items.length === 1 ? 'item' : 'itens'}
                    </span>
                    {!model.active && <span className="ml-2 text-xs font-bold text-slate-500">Desativado</span>}
                  </span>
                  {canManage && (
                    <>
                      <button type="button" className="text-link text-xs" disabled={busy} onClick={() => setEditingModel(model.id)}>
                        Editar
                      </button>
                      <button
                        type="button"
                        className="text-link text-xs"
                        disabled={busy}
                        onClick={() =>
                          execute(
                            { type: 'set_model_active', id: model.id, active: !model.active },
                            model.active ? 'Checklist desativado' : 'Checklist reativado',
                          )
                        }
                      >
                        {model.active ? 'Desativar' : 'Reativar'}
                      </button>
                    </>
                  )}
                </div>
                <details className="mt-1">
                  <summary className="cursor-pointer text-xs text-slate-500">Ver itens</summary>
                  <ol className="mt-1 list-decimal space-y-0.5 pl-6 text-sm text-slate-700">
                    {model.items.map(item => (
                      <li key={item.id}>{item.text}</li>
                    ))}
                  </ol>
                </details>
              </li>
            ))}
          </ul>
        )}
        {showModels && inactiveModels > 0 && (
          <button type="button" className="text-link mt-3 text-xs" onClick={() => setShowInactive(value => !value)}>
            {showInactive ? 'Ocultar desativados' : `Mostrar desativados (${inactiveModels})`}
          </button>
        )}
      </section>
    </>
  );
}
