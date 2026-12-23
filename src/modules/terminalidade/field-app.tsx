'use client';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ChangeEvent, type ReactNode } from 'react';
import {
  ArrowLeft,
  Camera,
  Check,
  ChevronRight,
  CloudDownload,
  CloudUpload,
  ImageOff,
  Images,
  LogIn,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import {
  TERMINALITY_LIMITS,
  type TerminalityData,
  type TerminalityItem,
  type TerminalityPhoto,
  type TerminalityPhotoKind,
} from '@/domain/terminality';
import { HelpButton } from '@/modules/tour/help-button';
import { TourOverlay } from '@/modules/tour/tour-overlay';
import { TourProvider } from '@/modules/tour/tour-provider';
import { compareFloors, compareItems, indexTerminality, unitOptions, type TerminalityIndex } from './terminality-view';
import { compressImage } from './compress-image';
import { localView, todayInSaoPaulo, type FieldPackage, type LocalView, type QueuedOperation } from './offline-model';
import {
  discard,
  enqueue,
  fetchWorks,
  preparePackage,
  readPackage,
  readPhoto,
  readQueue,
  readThumb,
  readWorks,
  registerFieldServiceWorker,
  SessionExpiredError,
  synchronize,
  type StoredWorks,
} from './offline-store';

/* Terminalidade em campo: a mesma lista de pendências da aba 5, para o celular e sem sinal, no
 * desenho da vistoria da Obra do Mês (App-ATR). Baixa-se a obra com sinal; depois tudo abre em modo
 * avião, o que é lançado vai para a fila do aparelho e sobe sozinho quando a conexão volta. Aqui só
 * o que se faz andando pelo prédio: lançar pendência com foto, juntar foto, resolver com a foto da
 * correção e reabrir. Cadastros, edição e exclusão ficam na aba 5, no computador. */

function useOnline(): boolean {
  return useSyncExternalStore(
    notify => {
      window.addEventListener('online', notify);
      window.addEventListener('offline', notify);
      return () => {
        window.removeEventListener('online', notify);
        window.removeEventListener('offline', notify);
      };
    },
    () => navigator.onLine,
    () => true,
  );
}

const dateLabel = (iso?: string) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}` : '');
const stampLabel = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const LOGIN_URL = '/login?redirect=%2Fcampo%2Fterminalidade';
/** De quanto em quanto tempo tentar de novo o que ficou na fila, com sinal (o mesmo intervalo do Diário de Obra). */
const RETRY_EVERY = 30_000;

type Toast = { text: string; tone: 'ok' | 'error' } | null;

/** O que o formulário de campo lembra da última pendência lançada, por obra (23/12/2026): quem anda pelo prédio
 * lança várias no mesmo apartamento, do mesmo tipo e com os mesmos responsáveis. Fica só neste aparelho. A chave
 * é só do campo, para não se misturar com a memória da janela do computador (`item-dialog.tsx`). */
export interface FieldMemory {
  floorId: string;
  unitId: string;
  typeId: string;
  personId: string;
  contractor: string;
}
const MEMORY_FIELDS = ['floorId', 'unitId', 'typeId', 'personId', 'contractor'] as const;
const NOTHING_REMEMBERED: FieldMemory = { floorId: '', unitId: '', typeId: '', personId: '', contractor: '' };
const memoryKey = (workId: string) => `obra360-terminalidade-campo-ultimo:${workId}`;

/** Lê o texto guardado; qualquer coisa fora do formato vira "nada lembrado". */
export function parseFieldMemory(raw: string | null | undefined): FieldMemory {
  if (!raw) return NOTHING_REMEMBERED;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return NOTHING_REMEMBERED;
    const out = { ...NOTHING_REMEMBERED };
    for (const key of MEMORY_FIELDS) {
      const value = (parsed as Record<string, unknown>)[key];
      if (typeof value === 'string') out[key] = value;
    }
    return out;
  } catch {
    return NOTHING_REMEMBERED;
  }
}

const nameKey = (name: string) => name.trim().toLocaleLowerCase('pt-BR');

/** O que propor no formulário novo: só o que ainda existe na obra. Pavimento ou apto excluído, tipo ou
 * responsável desativado não voltam (sem o pavimento, o apto também não). O terceiro é texto livre, então só
 * volta se ainda é empresa das equipes da obra ou de alguma pendência dela, e na grafia da lista. */
export function proposeFromMemory(
  memory: FieldMemory,
  data: Pick<TerminalityData, 'floors' | 'units' | 'types' | 'people' | 'items'>,
  companies: string[],
): FieldMemory {
  const floorId = data.floors.some(f => f.id === memory.floorId) ? memory.floorId : '';
  const wanted = nameKey(memory.contractor);
  const known = wanted ? [...companies, ...data.items.map(i => i.contractor ?? '')].find(name => nameKey(name) === wanted) : undefined;
  return {
    floorId,
    unitId: floorId && data.units.some(u => u.id === memory.unitId && u.floorId === floorId) ? memory.unitId : '',
    typeId: data.types.some(t => t.active && t.id === memory.typeId) ? memory.typeId : '',
    personId: data.people.some(p => p.active && p.id === memory.personId) ? memory.personId : '',
    contractor: known?.trim() ?? '',
  };
}

/** Local proposto ao abrir o formulário. O filtro da lista manda (a pessoa está olhando aquele pavimento), e o
 * apto lembrado entra se é do mesmo pavimento. Sem filtro, ou no "Lançar e abrir outra", vale o último lançamento. */
export function startLocation(
  filter: { floorId: string; unitId: string },
  remembered: Pick<FieldMemory, 'floorId' | 'unitId'>,
  chained: boolean,
): { floorId: string; unitId: string } {
  if (chained || !filter.floorId) return { floorId: remembered.floorId, unitId: remembered.unitId };
  return { floorId: filter.floorId, unitId: filter.unitId || (remembered.floorId === filter.floorId ? remembered.unitId : '') };
}

function readFieldMemory(workId: string): FieldMemory {
  try {
    return parseFieldMemory(localStorage.getItem(memoryKey(workId)));
  } catch {
    return NOTHING_REMEMBERED;
  }
}
/** Lembrar é só um atalho: sem espaço ou em navegação privada o lançamento segue igual. */
function writeFieldMemory(workId: string, memory: FieldMemory) {
  try {
    localStorage.setItem(memoryKey(workId), JSON.stringify(memory));
  } catch {}
}

/** O tour "Como usar" (botão "?" do cabeçalho e das folhas) também aqui, que fica fora do layout do
 * sistema e por isso não herda o dele. Só componentes de cliente, importados direto: entram nos
 * mesmos arquivos que o service worker guarda, e o tour abre sem sinal como o resto da tela. */
export function FieldTerminality() {
  return (
    <TourProvider>
      <FieldApp />
      <TourOverlay />
    </TourProvider>
  );
}

function FieldApp() {
  const online = useOnline();
  const [works, setWorks] = useState<StoredWorks | null>(null);
  const [packages, setPackages] = useState<Record<string, FieldPackage>>({});
  const [queue, setQueue] = useState<QueuedOperation[]>([]);
  const [workId, setWorkId] = useState<string>('');
  const [busy, setBusy] = useState<'' | 'works' | 'prepare' | 'sync'>('');
  const [loaded, setLoaded] = useState(false);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [toast, setToast] = useState<Toast>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const show = useCallback((text: string, tone: 'ok' | 'error' = 'ok') => {
    setToast({ text, tone });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 4500);
  }, []);

  const reloadLocal = useCallback(async (ids?: string[]) => {
    setQueue(await readQueue());
    const stored = await readWorks();
    if (stored) setWorks(stored);
    const wanted = ids ?? stored?.works.map(w => w.id) ?? [];
    const found: Record<string, FieldPackage> = {};
    for (const id of wanted) {
      const pkg = await readPackage(id);
      if (pkg) found[id] = pkg;
    }
    setPackages(current => ({ ...current, ...found }));
  }, []);

  const syncNow = useCallback(
    async (silent = false) => {
      if (!navigator.onLine) return;
      if (!silent) setBusy('sync');
      try {
        const result = await synchronize();
        // Nada subiu: os pacotes guardados não mudaram, basta reler a fila (a recusa fica marcada nela). Poupa
        // reler obras inteiras do aparelho a cada nova tentativa.
        if (result.sent) await reloadLocal();
        else setQueue(await readQueue());
        if (result.sessionExpired) setNeedsLogin(true);
        if (result.error && !silent) show(result.error, 'error');
        else if (result.sent) show(result.sent === 1 ? '1 alteração enviada.' : `${result.sent} alterações enviadas.`);
      } finally {
        if (!silent) setBusy('');
      }
    },
    [reloadLocal, show],
  );

  // Abre pelo que está no aparelho e, com sinal, atualiza a lista de obras e envia o que ficou na fila.
  useEffect(() => {
    registerFieldServiceWorker();
    const requested = new URLSearchParams(window.location.search).get('obra') ?? '';
    void (async () => {
      await reloadLocal();
      setLoaded(true);
      if (requested) setWorkId(requested);
      if (!navigator.onLine) return;
      try {
        setWorks(await fetchWorks());
        await reloadLocal();
      } catch (error) {
        if (error instanceof SessionExpiredError) setNeedsLogin(true);
      }
      await syncNow(true);
    })();
  }, [reloadLocal, syncNow]);

  // O sinal voltou: sobe o que ficou na fila sem a pessoa precisar lembrar.
  useEffect(() => {
    const back = () => void syncNow(true);
    window.addEventListener('online', back);
    return () => window.removeEventListener('online', back);
  }, [syncNow]);

  // Com sinal e algo na fila, tenta de novo de tempos em tempos (servidor fora, sinal fraco), como o Diário de
  // Obra (22/12/2026): antes, o que falhava só subia de novo num lançamento, na volta do sinal ou no botão. Só
  // com a tela à vista, e sem insistir na alteração que o servidor recusou (o envio para nela até o descarte).
  // O envio é um de cada vez (`synchronize`): a tentativa que cai no meio de outro só pede mais uma rodada.
  const waiting = queue.length > 0 && !queue[0].error;
  useEffect(() => {
    if (!waiting || !online) return;
    const retry = () => {
      if (document.visibilityState === 'visible') void syncNow(true);
    };
    const interval = setInterval(retry, RETRY_EVERY);
    // A tela voltou a ser vista (celular tirado do bolso): tenta já, sem esperar o intervalo.
    document.addEventListener('visibilitychange', retry);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', retry);
    };
  }, [waiting, online, syncNow]);

  async function prepare(id: string) {
    setBusy('prepare');
    try {
      const pkg = await preparePackage(id);
      setPackages(current => ({ ...current, [id]: pkg }));
      show(`${pkg.work.name} pronta para usar sem sinal.`);
      return true;
    } catch (error) {
      if (error instanceof SessionExpiredError) setNeedsLogin(true);
      show(error instanceof Error ? error.message : 'Não foi possível baixar a obra.', 'error');
      return false;
    } finally {
      setBusy('');
    }
  }

  async function openWork(id: string) {
    if (!packages[id] && !(await prepare(id))) return;
    setWorkId(id);
    window.history.replaceState(null, '', `/campo/terminalidade?obra=${encodeURIComponent(id)}`);
  }

  const pkg = workId ? packages[workId] : undefined;
  const view = useMemo(() => (pkg ? localView(pkg, queue) : undefined), [pkg, queue]);
  const failed = queue.filter(q => q.error);

  /** Grava no aparelho e, com sinal, já tenta enviar. A fila é relida mesmo na recusa: uma parte do
   * lançamento (a pendência, algumas fotos) pode ter entrado antes do erro. */
  async function act(run: (pkg: FieldPackage) => Promise<void>, success: string) {
    if (!pkg) return false;
    try {
      await run(pkg);
      show(navigator.onLine ? success : `${success} Fica no aparelho até o sinal voltar.`);
      if (navigator.onLine) void syncNow(true);
      return true;
    } catch (error) {
      show(error instanceof Error ? error.message : 'Não foi possível registrar.', 'error');
      return false;
    } finally {
      setQueue(await readQueue());
    }
  }

  return (
    <div className="min-h-dvh bg-slate-100 pb-28 font-sans text-slate-900">
      <Header
        title={pkg ? pkg.work.name : 'Terminalidade em campo'}
        subtitle={pkg ? `Baixada em ${stampLabel(pkg.savedAt)}` : 'Lista de pendências no celular, com ou sem sinal'}
        online={online}
        pending={queue.length}
        syncing={busy === 'sync'}
        onBack={pkg ? () => setWorkId('') : undefined}
        onSync={() => void syncNow()}
      />
      {needsLogin && (
        <Banner tone="warning">
          Sua sessão expirou. O que foi lançado continua guardado neste aparelho.{' '}
          <a href={LOGIN_URL} data-tour="campo-entrar" className="inline-flex items-center gap-1 font-semibold underline">
            <LogIn size={14} aria-hidden /> Entrar de novo
          </a>
        </Banner>
      )}
      {failed.length > 0 && <FailedOperations failed={failed} onDiscard={async q => (await discard(q), setQueue(await readQueue()))} />}
      {!loaded ? (
        <p className="p-6 text-center text-sm text-slate-500">Abrindo…</p>
      ) : pkg && view ? (
        <WorkScreen
          pkg={pkg}
          view={view}
          online={online}
          onRefresh={() => prepare(pkg.work.id)}
          refreshing={busy === 'prepare'}
          act={act}
        />
      ) : (
        <WorkList
          works={works}
          packages={packages}
          queue={queue}
          online={online}
          busy={busy !== ''}
          onOpen={id => void openWork(id)}
          onReloadWorks={async () => {
            setBusy('works');
            try {
              setWorks(await fetchWorks());
            } catch (error) {
              if (error instanceof SessionExpiredError) setNeedsLogin(true);
              else show(error instanceof Error ? error.message : 'Não foi possível carregar as obras.', 'error');
            } finally {
              setBusy('');
            }
          }}
        />
      )}
      {toast && (
        <div
          role={toast.tone === 'error' ? 'alert' : 'status'}
          className={`fixed inset-x-3 bottom-24 z-50 rounded-xl px-4 py-3 text-sm font-medium shadow-lg ${toast.tone === 'error' ? 'bg-rose-700 text-white' : 'bg-slate-900 text-white'}`}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}

function Header({
  title,
  subtitle,
  online,
  pending,
  syncing,
  onBack,
  onSync,
}: {
  title: string;
  subtitle: string;
  online: boolean;
  pending: number;
  syncing: boolean;
  onBack?: () => void;
  onSync: () => void;
}) {
  const heading = (
    <>
      <h1 className="truncate text-base font-semibold">{title}</h1>
      <p className="truncate text-xs text-brand-200">{subtitle}</p>
    </>
  );
  return (
    <header className="sticky top-0 z-30 bg-brand-950 px-3 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))] text-white shadow">
      <div className="flex items-center gap-2">
        {onBack ? (
          <button
            type="button"
            onClick={onBack}
            aria-label="Voltar para as obras"
            data-tour="campo-voltar-obras"
            className="flex h-11 w-11 items-center justify-center rounded-lg hover:bg-white/10"
          >
            <ArrowLeft size={20} aria-hidden />
          </button>
        ) : (
          <Link
            href="/obras"
            aria-label="Voltar ao Obra 360"
            data-tour="campo-sair"
            className="flex h-11 w-11 items-center justify-center rounded-lg hover:bg-white/10"
          >
            <ArrowLeft size={20} aria-hidden />
          </Link>
        )}
        {onBack ? (
          <div data-tour="campo-obra-aberta" className="min-w-0 flex-1">
            {heading}
          </div>
        ) : (
          <div className="min-w-0 flex-1">{heading}</div>
        )}
        <span
          data-tour="campo-conexao"
          className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold ${online ? 'bg-white/15 text-brand-50' : 'bg-amber-400 text-amber-950'}`}
        >
          {online ? <CloudUpload size={13} aria-hidden /> : <WifiOff size={13} aria-hidden />}
          {online ? 'on-line' : 'sem sinal'}
        </span>
        <button
          type="button"
          onClick={onSync}
          disabled={!online || syncing || pending === 0}
          aria-label="Enviar o que está no aparelho"
          data-tour="campo-enviar"
          className="flex h-11 w-11 items-center justify-center rounded-lg hover:bg-white/10 disabled:opacity-40"
        >
          <RefreshCw size={18} className={syncing ? 'animate-spin' : ''} aria-hidden />
        </button>
        {/* O "?" do sistema é cinza sobre fundo claro; aqui o cabeçalho é escuro e o toque, de 44 px. */}
        <span className="flex [&>button:hover]:bg-white/10 [&>button:hover]:text-white [&>button]:h-11 [&>button]:text-brand-100">
          <HelpButton variant="icon" />
        </span>
      </div>
      {pending > 0 && (
        <p data-tour="campo-fila" className="mt-1 rounded-md bg-amber-400/90 px-2 py-1 text-xs font-medium text-amber-950">
          {pending} {pending === 1 ? 'alteração guardada no aparelho' : 'alterações guardadas no aparelho'}
          {online ? ', enviando…' : ' — sobe sozinho quando o sinal voltar'}
        </p>
      )}
    </header>
  );
}

function Banner({ tone, tourId, children }: { tone: 'warning' | 'error'; tourId?: string; children: ReactNode }) {
  return (
    <div
      role="alert"
      data-tour={tourId}
      className={`mx-3 mt-3 rounded-xl px-4 py-3 text-sm ${tone === 'warning' ? 'bg-amber-100 text-amber-950' : 'bg-rose-100 text-rose-900'}`}
    >
      {children}
    </div>
  );
}

function FailedOperations({ failed, onDiscard }: { failed: QueuedOperation[]; onDiscard: (q: QueuedOperation) => void }) {
  return (
    <Banner tone="error" tourId="campo-recusadas">
      <p className="font-semibold">O servidor recusou {failed.length === 1 ? 'uma alteração' : `${failed.length} alterações`}.</p>
      <p className="mt-0.5 text-xs">O envio parou nela para não mudar a ordem. Confira e descarte para seguir.</p>
      <ul className="mt-2 space-y-2">
        {failed.map(q => (
          <li key={q.id} className="flex items-start justify-between gap-2 rounded-lg bg-white/70 p-2 text-xs">
            <span>
              <strong>{describe(q)}</strong> · {stampLabel(q.createdAt)}
              <br />
              {q.error}
            </span>
            <button
              type="button"
              onClick={() => onDiscard(q)}
              data-tour="campo-descartar"
              className="inline-flex shrink-0 items-center gap-1 rounded-md bg-rose-700 px-2 py-1.5 font-semibold text-white"
            >
              <Trash2 size={12} aria-hidden /> Descartar
            </button>
          </li>
        ))}
      </ul>
    </Banner>
  );
}

function describe(q: QueuedOperation): string {
  const op = q.operation;
  if (op.kind === 'photo') return op.photoKind === 'correction' ? 'Foto da correção' : 'Foto da pendência';
  switch (op.command.type) {
    case 'create_item':
      return `Nova pendência: ${op.command.description.slice(0, 40)}`;
    case 'resolve_item':
      return 'Resolver pendência';
    case 'reopen_item':
      return 'Reabrir pendência';
    default:
      return 'Alteração';
  }
}

function WorkList({
  works,
  packages,
  queue,
  online,
  busy,
  onOpen,
  onReloadWorks,
}: {
  works: StoredWorks | null;
  packages: Record<string, FieldPackage>;
  queue: QueuedOperation[];
  online: boolean;
  busy: boolean;
  onOpen: (id: string) => void;
  onReloadWorks: () => void;
}) {
  if (!works)
    return (
      <div data-tour="campo-preparar" className="m-3 rounded-2xl bg-white p-6 text-center shadow-sm">
        <CloudDownload size={28} className="mx-auto text-brand-600" aria-hidden />
        <h2 className="mt-2 text-base font-semibold">Prepare com sinal</h2>
        <p className="mt-1 text-sm text-slate-600">
          Abra esta tela uma vez com internet e baixe a obra. Depois ela funciona no canteiro, sem sinal.
        </p>
        {online ? (
          <button
            type="button"
            onClick={onReloadWorks}
            disabled={busy}
            data-tour="campo-carregar-obras"
            className="mt-4 rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-white disabled:opacity-60"
          >
            Carregar minhas obras
          </button>
        ) : (
          <p className="mt-4 text-sm font-semibold text-amber-800">Sem sinal agora.</p>
        )}
      </div>
    );
  return (
    <div className="space-y-3 p-3">
      <p data-tour="campo-obras" className="px-1 text-xs text-slate-500">
        {works.actor.name} · obras liberadas para você. Baixe antes de ir para o canteiro.
      </p>
      {works.works.map(work => {
        const pkg = packages[work.id];
        const queued = queue.filter(q => q.workId === work.id).length;
        const open = pkg ? localView(pkg, queue).data.items.filter(i => i.status === 'open').length : undefined;
        return (
          <button
            key={work.id}
            type="button"
            onClick={() => onOpen(work.id)}
            disabled={busy || (!pkg && !online)}
            data-tour="campo-obra"
            className="flex w-full items-center gap-3 rounded-2xl bg-white p-4 text-left shadow-sm active:bg-slate-50 disabled:opacity-60"
          >
            <div className="min-w-0 flex-1">
              <p className="truncate text-base font-semibold">{work.name}</p>
              <p className="mt-0.5 text-xs text-slate-500">
                {pkg ? (
                  <>
                    <Check size={12} className="mr-0.5 inline text-success" aria-hidden />
                    Pronta sem sinal · {open} {open === 1 ? 'aberta' : 'abertas'}
                    {queued > 0 && ` · ${queued} para enviar`}
                  </>
                ) : online ? (
                  'Toque para baixar e usar sem sinal'
                ) : (
                  'Não baixada: precisa de sinal'
                )}
              </p>
            </div>
            {pkg ? (
              <ChevronRight size={20} className="text-slate-400" aria-hidden />
            ) : (
              <CloudDownload size={20} className="text-brand-600" aria-hidden />
            )}
          </button>
        );
      })}
      {works.works.length === 0 && <p className="p-4 text-center text-sm text-slate-500">Nenhuma obra liberada para você.</p>}
    </div>
  );
}

type Situation = 'open' | 'resolved' | 'all';

function WorkScreen({
  pkg,
  view,
  online,
  onRefresh,
  refreshing,
  act,
}: {
  pkg: FieldPackage;
  view: LocalView;
  online: boolean;
  onRefresh: () => void;
  refreshing: boolean;
  act: (run: (pkg: FieldPackage) => Promise<void>, success: string) => Promise<boolean>;
}) {
  const { data } = view;
  const index = useMemo(() => indexTerminality(data), [data]);
  const [floorId, setFloorId] = useState('');
  const [unitId, setUnitId] = useState('');
  const [situation, setSituation] = useState<Situation>('open');
  const [query, setQuery] = useState('');
  // Formulário "Nova pendência" aberto. `round` conta os "Lançar e abrir outra" (23/12/2026): cada rodada monta
  // um formulário novo, com outro id, sem descrição nem fotos.
  const [creating, setCreating] = useState<{ round: number } | null>(null);
  const [resolving, setResolving] = useState<TerminalityItem | null>(null);
  const [adding, setAdding] = useState<TerminalityItem | null>(null);
  const readOnly = pkg.actor.role === 'viewer';
  const floors = useMemo(() => [...data.floors].sort(compareFloors), [data.floors]);
  const units = useMemo(() => (floorId ? unitOptions(data, floorId) : []), [data, floorId]);
  const normalized = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const items = useMemo(() => {
    const tokens = normalized(query).split(/\s+/).filter(Boolean);
    return data.items
      .filter(
        item =>
          (situation === 'all' || item.status === situation) &&
          (!floorId || item.floorId === floorId) &&
          (!unitId || item.unitId === unitId) &&
          tokens.every(token => normalized(item.description).includes(token)),
      )
      .sort(compareItems(index));
  }, [data.items, situation, floorId, unitId, query, index]);
  const openCount = data.items.filter(i => i.status === 'open').length;

  return (
    <>
      <div className="sticky top-[4.25rem] z-20 space-y-2 bg-slate-100 px-3 pb-2 pt-3">
        <div
          className="grid grid-cols-3 gap-1 rounded-xl bg-white p-1 text-sm shadow-sm"
          role="group"
          aria-label="Situação"
          data-tour="campo-situacao"
        >
          {(
            [
              ['open', `Abertas (${openCount})`],
              ['resolved', `Resolvidas (${data.items.length - openCount})`],
              ['all', 'Todas'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={situation === value}
              onClick={() => setSituation(value)}
              className={`rounded-lg py-2 font-semibold ${situation === value ? 'bg-primary text-white' : 'text-slate-600'}`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2" data-tour="campo-local">
          <select
            aria-label="Pavimento"
            className="h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm"
            value={floorId}
            onChange={e => {
              setFloorId(e.target.value);
              setUnitId('');
            }}
          >
            <option value="">Todos os pavimentos</option>
            {floors.map(f => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Unidade"
            className="h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm disabled:opacity-50"
            value={unitId}
            disabled={!floorId}
            onChange={e => setUnitId(e.target.value)}
          >
            <option value="">{floorId ? 'Todo o pavimento' : 'Escolha o pavimento'}</option>
            {units.map(u => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        </div>
        <label className="relative block" data-tour="campo-busca">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden />
          <span className="sr-only">Buscar na descrição</span>
          <input
            type="search"
            className="h-11 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-sm"
            placeholder="Buscar na descrição"
            value={query}
            onChange={e => setQuery(e.target.value)}
          />
        </label>
      </div>

      <ul className="space-y-2 px-3">
        {items.map(item => (
          <ItemCard
            key={item.id}
            item={item}
            index={index}
            photos={data.photos.filter(p => p.itemId === item.id)}
            pending={view.pendingItems.has(item.id)}
            pendingPhotos={view.pendingPhotos}
            readOnly={readOnly}
            onResolve={() => setResolving(item)}
            onAddPhoto={() => setAdding(item)}
            onReopen={() =>
              void act(pkg => enqueue(pkg, { kind: 'command', command: { type: 'reopen_item', itemId: item.id } }), 'Pendência reaberta.')
            }
          />
        ))}
      </ul>
      {items.length === 0 && (
        <p className="p-6 text-center text-sm text-slate-500">
          {data.items.length === 0 ? 'Nenhuma pendência lançada nesta obra.' : 'Nenhuma pendência neste filtro.'}
        </p>
      )}
      {online && (
        <p className="p-4 text-center">
          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
            data-tour="campo-atualizar"
            className="text-xs font-semibold text-brand-700 underline disabled:opacity-50"
          >
            {refreshing ? 'Atualizando…' : 'Atualizar a obra com o que está no servidor'}
          </button>
        </p>
      )}

      {!readOnly && (
        <button
          type="button"
          onClick={() => setCreating({ round: 0 })}
          data-tour="campo-nova-pendencia"
          className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] right-4 z-30 inline-flex h-14 items-center gap-2 rounded-full bg-primary px-5 text-base font-semibold text-white shadow-xl active:scale-95"
        >
          <Plus size={20} aria-hidden /> Nova pendência
        </button>
      )}
      {creating && (
        <NewItemSheet
          key={creating.round}
          pkg={pkg}
          view={view}
          initialFloor={floorId}
          initialUnit={unitId}
          // No "abrir outra" vale o local da pendência que acabou de ser lançada, e não o filtro da lista.
          chained={creating.round > 0}
          onClose={() => setCreating(null)}
          // Só abre outra se o formulário continua aberto: fechado no X durante a gravação, fica fechado.
          onAnother={() => setCreating(current => (current ? { round: current.round + 1 } : current))}
          act={act}
        />
      )}
      {resolving && <ResolveSheet item={resolving} view={view} onClose={() => setResolving(null)} act={act} />}
      {adding && <AddPhotoSheet item={adding} onClose={() => setAdding(null)} act={act} />}
    </>
  );
}

function ItemCard({
  item,
  index,
  photos,
  pending,
  pendingPhotos,
  readOnly,
  onResolve,
  onAddPhoto,
  onReopen,
}: {
  item: TerminalityItem;
  index: TerminalityIndex;
  photos: TerminalityPhoto[];
  pending: boolean;
  pendingPhotos: Set<string>;
  readOnly: boolean;
  onResolve: () => void;
  onAddPhoto: () => void;
  onReopen: () => void;
}) {
  const floor = index.floors.get(item.floorId)?.name ?? '';
  const unit = item.unitId ? index.units.get(item.unitId)?.name : '';
  const type = item.typeId ? index.types.get(item.typeId)?.name : '';
  const person = item.atrPersonId ? index.people.get(item.atrPersonId)?.name : '';
  return (
    <li data-tour="campo-pendencia" className={`rounded-2xl bg-white p-3 shadow-sm ${item.status === 'resolved' ? 'opacity-80' : ''}`}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-semibold text-brand-700">
          {floor}
          {unit ? ` · ${unit}` : ''}
          {type ? ` · ${type}` : ''}
        </p>
        <span className="flex shrink-0 gap-1">
          {pending && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">no aparelho</span>}
          {item.status === 'resolved' ? (
            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-900">
              Resolvida {dateLabel(item.correctedOn)}
            </span>
          ) : (
            <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-900">Aberta</span>
          )}
        </span>
      </div>
      <p className="mt-1 whitespace-pre-wrap text-sm text-slate-900">{item.description}</p>
      {item.status === 'resolved' && item.resolutionNote && (
        <p className="mt-1 whitespace-pre-wrap rounded-lg bg-emerald-50 px-2 py-1 text-xs text-emerald-900">
          Correção: {item.resolutionNote}
        </p>
      )}
      <p className="mt-1 text-xs text-slate-500">
        Observada em {dateLabel(item.observedOn)}
        {person ? ` · ATR: ${person}` : ''}
        {item.contractor ? ` · ${item.contractor}` : ''}
      </p>
      {photos.length > 0 && (
        <div className="mt-2 flex gap-2 overflow-x-auto">
          {photos.map(photo => (
            <Thumb key={photo.id} photo={photo} local={pendingPhotos.has(photo.id)} />
          ))}
        </div>
      )}
      {!readOnly && (
        <div className="mt-3 flex gap-2">
          {item.status === 'open' ? (
            <>
              <button
                type="button"
                onClick={onResolve}
                data-tour="campo-resolver"
                className="h-11 flex-1 rounded-xl bg-emerald-700 text-sm font-semibold text-white"
              >
                Resolver
              </button>
              <button
                type="button"
                onClick={onAddPhoto}
                data-tour="campo-foto"
                className="inline-flex h-11 items-center gap-1 rounded-xl border border-slate-200 px-3 text-sm font-semibold text-slate-700"
              >
                <Camera size={16} aria-hidden /> Foto
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onReopen}
              data-tour="campo-reabrir"
              className="inline-flex h-11 items-center gap-1 rounded-xl border border-slate-200 px-3 text-sm font-semibold text-slate-700"
            >
              <RotateCcw size={16} aria-hidden /> Reabrir
            </button>
          )}
        </div>
      )}
    </li>
  );
}

/** Miniatura: a do aparelho (foto ainda não enviada ou guardada ao baixar a obra) e, com sinal, a do
 * servidor. Sem nenhuma das duas, um aviso no lugar da imagem. */
function Thumb({ photo, local }: { photo: TerminalityPhoto; local: boolean }) {
  const [src, setSrc] = useState<string>('');
  const [failed, setFailed] = useState(false);
  // Enquanto lê do aparelho, um quadro neutro: "sem sinal" só quando não há mesmo de onde mostrar.
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let url = '';
    let active = true;
    void (async () => {
      const blob = local ? (await readPhoto(photo.id))?.thumb : await readThumb(photo.id);
      if (!active) return;
      if (blob) {
        url = URL.createObjectURL(blob);
        setSrc(url);
      } else if (photo.thumbUrl) setSrc(photo.thumbUrl);
      setLoading(false);
    })();
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [photo.id, photo.thumbUrl, local]);
  const label = photo.kind === 'correction' ? 'Foto da correção' : 'Foto da pendência';
  return (
    <span className="relative h-20 w-20 shrink-0 overflow-hidden rounded-lg bg-slate-100">
      {src && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={label} className="h-full w-full object-cover" onError={() => setFailed(true)} />
      ) : loading ? (
        <span className="block h-full w-full animate-pulse bg-slate-200" aria-label={`${label}: carregando`} />
      ) : (
        <span className="flex h-full w-full flex-col items-center justify-center gap-1 text-[10px] text-slate-500">
          <ImageOff size={16} aria-hidden /> sem sinal
        </span>
      )}
      {photo.kind === 'correction' && (
        <span className="absolute bottom-0 inset-x-0 bg-emerald-700/90 text-center text-[10px] font-semibold text-white">correção</span>
      )}
    </span>
  );
}

function Sheet({ title, tourId, onClose, children }: { title: string; tourId: string; onClose: () => void; children: ReactNode }) {
  return (
    // `data-tour-scope`: o "?" desta folha explica só os campos dela, não a tela escurecida atrás.
    <div data-tour-scope className="fixed inset-0 z-40 flex items-end bg-slate-900/50" role="dialog" aria-modal="true" aria-label={title}>
      <div className="max-h-[92dvh] w-full overflow-y-auto rounded-t-3xl bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-2xl">
        <div data-tour={tourId} className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold">{title}</h2>
          {/* A folha cobre o cabeçalho: o "?" dela é o que alcança o tour dos campos do formulário. */}
          <div className="flex items-center gap-1">
            <HelpButton variant="icon" />
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar"
              className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-slate-100"
            >
              <X size={20} aria-hidden />
            </button>
          </div>
        </div>
        {children}
      </div>
    </div>
  );
}

const fieldClass = 'mt-1 h-12 w-full rounded-xl border border-slate-300 bg-white px-3 text-base';

type Prepared = { image: Blob; thumb: Blob; width: number; height: number; preview: string };

/** Fotos tiradas pela câmera do celular ou escolhidas na galeria, já comprimidas (≈1600 px, ≈300 KB) e com
 * miniatura. */
function PhotoPicker({
  photos,
  onChange,
  label,
  tourId,
}: {
  photos: Prepared[];
  onChange: (photos: Prepared[]) => void;
  label: string;
  tourId: string;
}) {
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  // Com a galeria dá para escolher dezenas de fotos de uma vez: o que passa do limite da pendência nem é
  // comprimido. O limite de verdade (que conta as fotos que a pendência já tem) continua sendo o da fila.
  const room = Math.max(0, TERMINALITY_LIMITS.maxPhotosPerItem - photos.length);
  // Câmera e galeria (23/12/2026) passam pelo mesmo caminho: a mesma compressão e os mesmos limites.
  const pick = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])];
    e.target.value = '';
    if (!files.length) return;
    setWorking(true);
    setError('');
    const ready: Prepared[] = [];
    for (const file of files.slice(0, room))
      try {
        const done = await compressImage(file);
        ready.push({ ...done, preview: URL.createObjectURL(done.thumb) });
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Não foi possível usar a foto.');
      }
    if (files.length > room)
      setError(
        room > 0
          ? `Cabem só mais ${room} ${room === 1 ? 'foto' : 'fotos'} nesta pendência.`
          : `Limite de ${TERMINALITY_LIMITS.maxPhotosPerItem} fotos por pendência.`,
      );
    onChange([...photos, ...ready]);
    setWorking(false);
  };
  const tileClass =
    'flex h-20 w-20 flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-slate-300 text-xs font-semibold text-slate-600 disabled:opacity-50';
  return (
    <div className="mt-3" data-tour={tourId}>
      <p className="text-sm font-semibold text-slate-700">{label}</p>
      <div className="mt-1 flex flex-wrap gap-2">
        {photos.map((photo, i) => (
          <span key={photo.preview} className="relative h-20 w-20 overflow-hidden rounded-lg">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={photo.preview} alt={`Foto ${i + 1}`} className="h-full w-full object-cover" />
            <button
              type="button"
              aria-label={`Tirar a foto ${i + 1}`}
              onClick={() => {
                URL.revokeObjectURL(photo.preview);
                onChange(photos.filter((_, j) => j !== i));
              }}
              className="absolute right-0.5 top-0.5 flex h-7 w-7 items-center justify-center rounded-full bg-slate-900/70 text-white"
            >
              <X size={14} aria-hidden />
            </button>
          </span>
        ))}
        <button type="button" onClick={() => camera.current?.click()} disabled={working} className={tileClass}>
          <Camera size={20} aria-hidden />
          {working ? '…' : 'Câmera'}
        </button>
        <button type="button" onClick={() => gallery.current?.click()} disabled={working} className={tileClass}>
          <Images size={20} aria-hidden />
          {working ? '…' : 'Galeria'}
        </button>
      </div>
      <input ref={camera} type="file" accept="image/*" capture="environment" multiple className="hidden" onChange={pick} />
      {/* Sem `capture`: o celular abre as fotos já tiradas (no iPhone, o menu com a Fototeca). */}
      <input ref={gallery} type="file" accept="image/*" multiple className="hidden" onChange={pick} />
      {error && (
        <p role="alert" className="mt-1 text-xs text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

/** Põe as fotos na fila uma a uma. `onQueued` (na pendência nova) tira do formulário a que já entrou, para uma
 * nova tentativa, depois de uma recusa no meio, não guardar a mesma foto duas vezes. */
async function enqueuePhotos(
  pkg: FieldPackage,
  itemId: string,
  kind: TerminalityPhotoKind,
  photos: Prepared[],
  onQueued?: (photo: Prepared) => void,
) {
  for (const photo of photos) {
    await enqueue(
      pkg,
      {
        kind: 'photo',
        itemId,
        photoId: crypto.randomUUID(),
        photoKind: kind,
        width: photo.width,
        height: photo.height,
        bytes: photo.image.size,
      },
      { image: photo.image, thumb: photo.thumb },
    );
    onQueued?.(photo);
  }
}

function NewItemSheet({
  pkg,
  view,
  initialFloor,
  initialUnit,
  chained,
  onClose,
  onAnother,
  act,
}: {
  pkg: FieldPackage;
  view: LocalView;
  initialFloor: string;
  initialUnit: string;
  /** Aberto pelo "Lançar e abrir outra": o local vem da pendência recém-lançada, e não do filtro da lista. */
  chained: boolean;
  onClose: () => void;
  /** Troca este formulário por um novo ("Lançar e abrir outra"). */
  onAnother: () => void;
  act: (run: (pkg: FieldPackage) => Promise<void>, success: string) => Promise<boolean>;
}) {
  const { data } = view;
  // O id nasce com o formulário (como na segurança em campo, 22/12/2026): se a gravação parar no meio (uma foto
  // recusada, aparelho sem espaço) ou o botão for tocado duas vezes, tentar de novo não cria outra pendência.
  // Antes o id era sorteado a cada toque, e a segunda tentativa lançava a mesma pendência de novo. O "Lançar e
  // abrir outra" monta outro formulário (outra `key`), que por isso nasce com outro id.
  const [itemId] = useState(() => crypto.randomUUID());
  // Local, tipo e responsáveis do último lançamento nesta obra, só o que ainda existe nela (23/12/2026). Lido
  // uma vez, ao abrir.
  const [remembered] = useState(() => proposeFromMemory(readFieldMemory(pkg.work.id), data, pkg.companies));
  const [start] = useState(() => startLocation({ floorId: initialFloor, unitId: initialUnit }, remembered, chained));
  const [floorId, setFloorId] = useState(start.floorId);
  const [unitId, setUnitId] = useState(start.unitId);
  const [description, setDescription] = useState('');
  const [typeId, setTypeId] = useState(remembered.typeId);
  const [personId, setPersonId] = useState(remembered.personId);
  const [contractor, setContractor] = useState(remembered.contractor);
  const [observedOn, setObservedOn] = useState(todayInSaoPaulo());
  const [photos, setPhotos] = useState<Prepared[]>([]);
  const [saving, setSaving] = useState(false);
  // Trava na hora, sem esperar a tela redesenhar: dois toques seguidos chegam antes de `saving` valer.
  const submitting = useRef(false);
  // Qual dos dois botões foi tocado. O toque chega antes do envio do formulário; `submitter` não existe no iOS 15.
  const another = useRef(false);
  // Já na fila (ou já enviada) por uma tentativa anterior: os campos travam, e falta só guardar as fotos.
  const created = data.items.some(i => i.id === itemId);
  const photoQueued = (photo: Prepared) => {
    URL.revokeObjectURL(photo.preview);
    setPhotos(current => current.filter(p => p !== photo));
  };
  const floors = [...data.floors].sort(compareFloors);
  const units = floorId ? unitOptions(data, floorId) : [];
  const types = data.types.filter(t => t.active).sort((a, b) => a.orderIndex - b.orderIndex);
  const people = data.people.filter(p => p.active).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  return (
    <Sheet title="Nova pendência" tourId="campo-nova" onClose={onClose}>
      {floors.length === 0 ? (
        <p className="text-sm text-slate-600">
          Esta obra ainda não tem pavimentos cadastrados. O cadastro é feito no computador, em Configurações da obra.
        </p>
      ) : (
        <form
          onSubmit={async e => {
            e.preventDefault();
            if (saving || submitting.current) return;
            submitting.current = true;
            const next = another.current;
            another.current = false;
            setSaving(true);
            const ok = await act(async current => {
              if (!created) {
                await enqueue(current, {
                  kind: 'command',
                  command: {
                    type: 'create_item',
                    workId: current.work.id,
                    itemId,
                    floorId,
                    unitId: unitId || undefined,
                    description,
                    typeId: typeId || undefined,
                    observedOn,
                    atrPersonId: personId || undefined,
                    contractor: contractor.trim() || undefined,
                  },
                });
                // A pendência já está na fila: é ela que o próximo formulário desta obra propõe.
                writeFieldMemory(current.work.id, { floorId, unitId, typeId, personId, contractor: contractor.trim() });
              }
              await enqueuePhotos(current, itemId, 'issue', photos, photoQueued);
            }, 'Pendência lançada.');
            submitting.current = false;
            setSaving(false);
            // Só depois de tudo guardado na fila: com recusa no meio, o formulário fica aberto para tentar de novo.
            if (ok) (next ? onAnother : onClose)();
          }}
        >
          <div data-tour="campo-nova-local">
            <label className="block text-sm font-semibold text-slate-700">
              Pavimento
              <select
                required
                className={fieldClass}
                value={floorId}
                disabled={created}
                onChange={e => (setFloorId(e.target.value), setUnitId(''))}
              >
                <option value="">Escolha</option>
                {floors.map(f => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="mt-3 block text-sm font-semibold text-slate-700">
              Apto ou área
              <select className={fieldClass} value={unitId} disabled={!floorId || created} onChange={e => setUnitId(e.target.value)}>
                <option value="">Do pavimento todo</option>
                {units.map(u => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label data-tour="campo-nova-descricao" className="mt-3 block text-sm font-semibold text-slate-700">
            Descrição
            <textarea
              required
              maxLength={1000}
              disabled={created}
              className="mt-1 min-h-24 w-full rounded-xl border border-slate-300 p-3 text-base"
              value={description}
              onChange={e => setDescription(e.target.value)}
            />
          </label>
          <div data-tour="campo-nova-tipo-data" className="mt-3 grid grid-cols-2 gap-2">
            <label className="block text-sm font-semibold text-slate-700">
              Tipo
              <select className={fieldClass} value={typeId} disabled={created} onChange={e => setTypeId(e.target.value)}>
                <option value="">—</option>
                {types.map(t => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm font-semibold text-slate-700">
              Observada em
              <input
                type="date"
                required
                max={todayInSaoPaulo()}
                disabled={created}
                className={fieldClass}
                value={observedOn}
                onChange={e => setObservedOn(e.target.value)}
              />
            </label>
          </div>
          <div data-tour="campo-nova-responsaveis">
            <label className="mt-3 block text-sm font-semibold text-slate-700">
              Responsável ATR
              <select className={fieldClass} value={personId} disabled={created} onChange={e => setPersonId(e.target.value)}>
                <option value="">—</option>
                {people.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="mt-3 block text-sm font-semibold text-slate-700">
              Responsável terceiro
              <input
                list="field-companies"
                disabled={created}
                className={fieldClass}
                value={contractor}
                onChange={e => setContractor(e.target.value)}
                placeholder="Empresa"
              />
              <datalist id="field-companies">
                {pkg.companies.map(company => (
                  <option key={company} value={company} />
                ))}
              </datalist>
            </label>
          </div>
          <PhotoPicker photos={photos} onChange={setPhotos} label="Fotos da pendência" tourId="campo-nova-fotos" />
          <button
            type="submit"
            onClick={() => (another.current = false)}
            disabled={saving}
            data-tour="campo-nova-lancar"
            className="mt-5 h-13 w-full rounded-xl bg-primary py-3.5 text-base font-semibold text-white disabled:opacity-60"
          >
            {saving ? 'Guardando…' : 'Lançar pendência'}
          </button>
          {/* Guarda esta e abre um formulário novo com o mesmo local, tipo e responsáveis, sem descrição nem fotos. */}
          <button
            type="submit"
            onClick={() => (another.current = true)}
            disabled={saving}
            className="mt-2 w-full rounded-xl border border-slate-300 bg-white py-3.5 text-base font-semibold text-slate-700 disabled:opacity-60"
          >
            Lançar e abrir outra
          </button>
        </form>
      )}
    </Sheet>
  );
}

function ResolveSheet({
  item,
  view,
  onClose,
  act,
}: {
  item: TerminalityItem;
  view: LocalView;
  onClose: () => void;
  act: (run: (pkg: FieldPackage) => Promise<void>, success: string) => Promise<boolean>;
}) {
  const [correctedOn, setCorrectedOn] = useState(todayInSaoPaulo());
  const [note, setNote] = useState('');
  const [photos, setPhotos] = useState<Prepared[]>([]);
  const [saving, setSaving] = useState(false);
  const hasCorrection = view.data.photos.some(p => p.itemId === item.id && p.kind === 'correction');
  return (
    <Sheet title="Resolver pendência" tourId="campo-resolucao" onClose={onClose}>
      <p className="text-sm text-slate-700">{item.description}</p>
      <form
        onSubmit={async e => {
          e.preventDefault();
          if (saving) return;
          setSaving(true);
          const ok = await act(async current => {
            await enqueuePhotos(current, item.id, 'correction', photos);
            await enqueue(current, {
              kind: 'command',
              command: { type: 'resolve_item', itemId: item.id, correctedOn, ...(note.trim() ? { resolutionNote: note.trim() } : {}) },
            });
          }, 'Pendência resolvida.');
          setSaving(false);
          if (ok) onClose();
        }}
      >
        <label data-tour="campo-resolucao-data" className="mt-3 block text-sm font-semibold text-slate-700">
          Corrigida em
          <input
            type="date"
            required
            min={item.observedOn}
            max={todayInSaoPaulo()}
            className={fieldClass}
            value={correctedOn}
            onChange={e => setCorrectedOn(e.target.value)}
          />
        </label>
        <label data-tour="campo-resolucao-nota" className="mt-3 block text-sm font-semibold text-slate-700">
          Como foi corrigido <span className="font-normal text-slate-500">(opcional)</span>
          <textarea
            maxLength={1000}
            className="mt-1 min-h-20 w-full rounded-xl border border-slate-300 p-3 text-base"
            value={note}
            onChange={e => setNote(e.target.value)}
            placeholder="O que foi feito, por quem"
          />
        </label>
        <PhotoPicker
          photos={photos}
          onChange={setPhotos}
          label={hasCorrection ? 'Mais fotos da correção (opcional)' : 'Foto da correção (obrigatória)'}
          tourId="campo-resolucao-fotos"
        />
        <button
          type="submit"
          disabled={saving || (!hasCorrection && photos.length === 0)}
          data-tour="campo-resolucao-salvar"
          className="mt-5 w-full rounded-xl bg-emerald-700 py-3.5 text-base font-semibold text-white disabled:opacity-50"
        >
          {saving ? 'Guardando…' : 'Marcar como resolvida'}
        </button>
      </form>
    </Sheet>
  );
}

function AddPhotoSheet({
  item,
  onClose,
  act,
}: {
  item: TerminalityItem;
  onClose: () => void;
  act: (run: (pkg: FieldPackage) => Promise<void>, success: string) => Promise<boolean>;
}) {
  const [photos, setPhotos] = useState<Prepared[]>([]);
  const [saving, setSaving] = useState(false);
  return (
    <Sheet title="Foto da pendência" tourId="campo-mais-fotos" onClose={onClose}>
      <p className="text-sm text-slate-700">{item.description}</p>
      <PhotoPicker photos={photos} onChange={setPhotos} label="Fotos" tourId="campo-mais-fotos-camera" />
      <button
        type="button"
        disabled={saving || photos.length === 0}
        data-tour="campo-mais-fotos-guardar"
        onClick={async () => {
          setSaving(true);
          const ok = await act(
            current => enqueuePhotos(current, item.id, 'issue', photos),
            photos.length === 1 ? 'Foto guardada.' : 'Fotos guardadas.',
          );
          setSaving(false);
          if (ok) onClose();
        }}
        className="mt-5 w-full rounded-xl bg-primary py-3.5 text-base font-semibold text-white disabled:opacity-50"
      >
        {saving ? 'Guardando…' : 'Guardar'}
      </button>
    </Sheet>
  );
}
