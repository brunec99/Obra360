'use client';
import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { ArrowLeft, ChevronDown, LogIn, Minus, Plus, Search } from 'lucide-react';
import {
  cleanStockCode,
  cleanStockText,
  formatStockQuantity,
  STOCK_ENTRY_NOTE,
  STOCK_LIMITS,
  STOCK_READ_ONLY_MESSAGE,
  stockDay,
  stockLedgerOf,
  type StockCode,
  type StockItem,
} from '@/domain/stock';
import { appropriationLabel, stockExitLineKey, type StockAppropriationOption } from '@/domain/stock-exit';
import { useConfirm } from '@/modules/layout/confirm';
import { Drawer } from '@/modules/layout/drawer';
import { useToast } from '@/modules/layout/toast';
import {
  findStockCode,
  parseScanDraft,
  readScanDraft,
  registerStockExit,
  scanDraftKey,
  scanLaunchedAsShown,
  scanRequestSignature,
  searchStockAppropriation,
  searchStockItems,
  StockExitUncertainError,
  StockExitUnknownError,
  StockSessionExpiredError,
  suggestStockAppropriation,
  writeScanDraft,
  type ScanAttempt,
  type ScanDraft,
  type StockExecute,
  type StockView,
} from './api';
import { CameraScanner } from './camera-scanner';
import {
  addScan,
  applyScanAppropriationToAll,
  buildScanRequest,
  classifyScanText,
  emptyScanBatch,
  removeScanLine,
  scanCodeLabel,
  scanLineProblem,
  scanOverdraw,
  scanQuantity,
  scanStockLine,
  setScanAppropriation,
  setScanLineKey,
  setScanQuantity,
  stepScanQuantity,
  stockLinesOf,
  suggestScanAppropriation,
  type ScanBatch,
} from './scan-model';
import { stockReadWhen, stockTime } from './stock-ui';

/** Tela de bipar da aba 3.5, Estoque. Desde 30/11/2026 ela só registra SAÍDA, e o "Registrar" LANÇA O
 * MOVIMENTO NO SIENGE (`POST /api/estoque/saida`): o Obra 360 não guarda saldo próprio. A entrada chega ao
 * estoque pela nota fiscal de compra, no Sienge.
 *
 * Uma tela só para o celular (câmera) e para o computador com leitor de mão: o leitor é um teclado, digita
 * o código no campo "Código ou nome do insumo" e aperta Enter. Cada leitura soma 1 na linha do insumo; o
 * lote só vai para o servidor no "Registrar saída no Sienge", depois de uma confirmação que diz que o
 * lançamento não pode ser desfeito daqui.
 *
 * O que a saída pede além da quantidade:
 * - o tipo de saída (padrão "Consumo"; a lista vem das saídas que a obra já tem no Sienge);
 * - de qual linha do estoque sai, quando o insumo tem mais de um detalhe ou marca com saldo;
 * - a apropriação de cada insumo (item do orçamento): a tela sugere onde o saldo está apropriado e a pessoa
 *   pode trocar pela busca, ou aplicar a de um insumo a todos.
 *
 * Idempotência: o lote nasce com um `batchId`; reenviar o mesmo lote não lança de novo. Se o Sienge não
 * confirmar, a tela trava o registro e pede para conferir no Sienge antes de liberar um novo envio.
 *
 * Lote guardado no aparelho (22/12/2026): cada mudança grava o lote no `localStorage`, por obra e por
 * pessoa (`ScanDraft`, em `api.ts`), com o `batchId` dele. Se o Android descartar a aba, ou a página for
 * recarregada, o lote volta com o aviso "Lote recuperado". Ele é apagado quando o envio é confirmado, quando
 * a pessoa limpa a lista ou sai sem registrar, e quando passa de 12 horas. O lote recuperado mantém o
 * MESMO `batchId`: se ele já tinha sido enviado e a resposta se perdeu, registrar de novo cai na
 * idempotência da rota (responde "já lançado" ou "confira no Sienge", nunca lança outra vez). O `batchId`
 * só troca em dois momentos, como antes: lote novo depois de um lançamento confirmado e "não está no
 * Sienge" depois de a pessoa conferir lá.
 *
 * Envio sem resposta: antes de cada envio a tela guarda o que mandou (`attempt`). Se a rota responder "já
 * lançado" e a lista tiver mudado depois daquele envio, a tela NÃO diz que a lista inteira foi lançada:
 * avisa que o que mudou depois não foi, e pede para conferir no Sienge.
 *
 * Foco: o campo recebe o foco ao abrir e depois de cada ação da tela (botões, registrar, fechar um quadro),
 * e qualquer tecla digitada fora de um campo vai para ele. Nada tira o foco de quem está digitando
 * quantidade ou outro campo. No celular o foco automático vem com o teclado virtual desligado
 * (`inputmode="none"`); o teclado abre quando a pessoa toca no campo. */

const messageOf = (error: unknown) => (error instanceof Error ? error.message : 'Falha na comunicação com o servidor.');
const countLabel = (count: number) => (count === 1 ? '1 insumo' : `${count} insumos`);
const SEARCH_MIN = 2;
const newBatchId = () =>
  typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`;

/** Um código lido que ainda não está no cadastro, aberto num quadro por cima da lista. */
interface Pending {
  code: string;
}
interface Matches {
  query: string;
  items: StockItem[];
  /** O texto também pode ser um código que ainda não está no cadastro. */
  code: string | null;
}

/** "Entrar de novo" da sessão vencida. Abre o login em OUTRA aba: esta fica como está, com o lote bipado. */
export function StockLoginLink({ href, className = 'text-link inline-flex items-center gap-1' }: { href: string; className?: string }) {
  return (
    <a href={href} target="_blank" rel="noopener" className={className}>
      <LogIn size={14} aria-hidden /> Entrar de novo
    </a>
  );
}

export function ScanView(props: {
  workId: string;
  /** Quem está bipando: o lote guardado no aparelho é desta pessoa, nesta obra. */
  userId: string;
  data: StockView;
  execute: StockExecute;
  onClose: () => void;
  /** Depois de um lançamento aceito (ou conferido): relê a posição do Sienge. */
  onRegistered: () => void;
  /** De quando é a posição do Sienge que a tela está usando (e se está sendo relida). */
  reading?: ReactNode;
  /** Endereço do login, para a sessão vencida. */
  loginHref: string;
}) {
  const { workId, userId, data, execute, onClose, onRegistered, reading, loginHref } = props;
  const { toast } = useToast();
  const confirm = useConfirm();
  const ids = useId();
  const exit = data.exit?.available ? data.exit : null;
  const stockLines = useMemo(() => exit?.lines ?? [], [exit]);
  const stockLinesRef = useRef(stockLines);
  useEffect(() => {
    stockLinesRef.current = stockLines;
  }, [stockLines]);

  // O lote que ficou guardado neste aparelho (aba descartada pelo Android, página recarregada), lido uma vez.
  const draftKey = scanDraftKey(workId, userId);
  const [restored] = useState<ScanDraft | null>(() => readScanDraft(draftKey));
  const [batch, setBatch] = useState<ScanBatch>(() => {
    if (!restored) return emptyScanBatch(newBatchId(), exit?.defaultTypeId ?? null);
    // O tipo de saída guardado pode ter saído da lista da obra: aí vale o padrão de agora.
    const typeKnown = !exit || exit.types.some(type => type.id === restored.batch.typeId);
    return typeKnown ? restored.batch : { ...restored.batch, typeId: exit.defaultTypeId };
  });
  const batchRef = useRef(batch);
  /** Envios deste lote que ficaram sem resposta (ver `ScanDraft.attempt`). */
  const [attempt, setAttempt] = useState<ScanAttempt | null>(restored?.attempt ?? null);
  const attemptRef = useRef(attempt);
  /** O Sienge não confirmou o último envio: o registro fica travado até a pessoa conferir lá. */
  const [uncertain, setUncertain] = useState<string | null>(restored?.uncertain ?? null);
  const uncertainRef = useRef(uncertain);
  // Insumos e códigos achados no cadastro da empresa que a obra ainda não tinha: a tela guarda para
  // mostrar o nome e reconhecer a próxima bipada.
  const [extra, setExtra] = useState<{ items: Record<string, StockItem>; codes: Record<string, string> }>(() => ({
    items: Object.fromEntries((restored?.items ?? []).map(item => [item.id, item])),
    codes: {},
  }));
  const extraRef = useRef(extra);
  /** O aparelho não guardou o lote (sem espaço, armazenamento bloqueado): ele vive só nesta página. */
  const [unsaved, setUnsaved] = useState(false);

  /** Grava no aparelho o lote como está agora. Lote sem linhas apaga o guardado. */
  const persist = useCallback(() => {
    const current = batchRef.current;
    const inBatch = new Set(current.lines.map(line => line.itemId));
    const saved = writeScanDraft(draftKey, {
      batch: current,
      savedAt: new Date().toISOString(),
      attempt: attemptRef.current,
      uncertain: uncertainRef.current,
      items: Object.values(extraRef.current.items).filter(item => inBatch.has(item.id)),
    });
    setUnsaved(!saved);
  }, [draftKey]);
  const update = useCallback(
    (change: (current: ScanBatch) => ScanBatch) => {
      const next = change(batchRef.current);
      batchRef.current = next;
      setBatch(next);
      persist();
    },
    [persist],
  );
  const markAttempt = useCallback(
    (next: ScanAttempt | null) => {
      attemptRef.current = next;
      setAttempt(next);
      persist();
    },
    [persist],
  );
  const markUncertain = useCallback(
    (next: string | null) => {
      uncertainRef.current = next;
      setUncertain(next);
      persist();
    },
    [persist],
  );

  const [text, setText] = useState('');
  const [focused, setFocused] = useState(false);
  const [busy, setBusy] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [matches, setMatches] = useState<Matches | null>(null);
  const [pending, setPending] = useState<Pending[]>([]);
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);
  const [freshId, setFreshId] = useState<string | null>(null);
  /** A rota respondeu "já lançado" para um lote cuja lista mudou depois do envio que foi lançado: a tela
   * trava e pede para conferir no Sienge, em vez de dizer que a lista de agora foi lançada. */
  const [review, setReview] = useState(false);
  /** O aviso "Lote recuperado", até a pessoa fechar ou o lote terminar. */
  const [recovered, setRecovered] = useState<string | null>(() => {
    if (!restored) return null;
    const count = restored.batch.lines.length;
    const when = stockReadWhen(restored.savedAt, stockDay(new Date().toISOString()));
    return `Lote recuperado: ${countLabel(count)} que ${count === 1 ? 'estava' : 'estavam'} na tela ${when}.`;
  });
  const [sessionExpired, setSessionExpired] = useState(false);
  const noteSessionExpired = useCallback(() => setSessionExpired(true), []);
  /** Sessão vencida numa chamada: mostra o aviso com "Entrar de novo" e diz se era isso. */
  const expired = (failure: unknown) => {
    if (!(failure instanceof StockSessionExpiredError)) return false;
    setSessionExpired(true);
    return true;
  };
  /** O insumo com o quadro de apropriação aberto. */
  const [pickerFor, setPickerFor] = useState<string | null>(null);
  /** Sugestões de apropriação de cada insumo; `null` enquanto a consulta está em andamento. */
  const [suggested, setSuggested] = useState<Record<string, StockAppropriationOption[] | null>>({});

  const itemsById = useMemo(() => {
    const map = new Map<string, StockItem>(Object.entries(extra.items));
    for (const item of data.items) map.set(item.id, item);
    return map;
  }, [data.items, extra.items]);
  const ledger = useMemo(() => stockLedgerOf(data), [data]);
  const balanceOf = (itemId: string) => ledger.byItem.get(itemId)?.balance ?? 0;

  const input = useRef<HTMLInputElement>(null);
  const helpRef = useRef<HTMLDetailsElement>(null);
  const panelOpen = pending.length > 0;
  const focusCode = useCallback(() => {
    // O atraso deixa o diálogo de confirmação fechar e devolver o foco antes.
    window.setTimeout(() => {
      const element = input.current;
      if (!element || element.offsetParent === null || document.querySelector('dialog[open]')) return;
      if (window.matchMedia('(pointer: coarse)').matches) element.setAttribute('inputmode', 'none');
      element.focus({ preventScroll: true });
    }, 60);
  }, []);

  const usable = data.canEdit && exit !== null;
  useEffect(() => {
    if (usable) focusCode();
  }, [usable, focusCode]);

  // Tecla digitada fora de um campo (a pessoa clicou num canto da tela e passou o leitor) vai para o campo.
  useEffect(() => {
    if (!usable || panelOpen) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.key.length !== 1 || event.key === ' ') return;
      const active = document.activeElement;
      if (active instanceof HTMLElement && (/^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName) || active.isContentEditable)) return;
      if (document.querySelector('dialog[open]')) return;
      input.current?.focus({ preventScroll: true });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [usable, panelOpen]);

  // Fechar ou recarregar a página com lote na tela: o lote está guardado no aparelho e volta. O navegador só
  // pergunta antes quando o aparelho não conseguiu guardar.
  const hasLines = batch.lines.length > 0;
  useEffect(() => {
    if (!hasLines || !unsaved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hasLines, unsaved]);

  // O mesmo lote aberto em duas abas do aparelho: as duas mostram o que foi guardado por último, com o mesmo
  // `batchId`. Sem isso, duas listas diferentes sairiam com o mesmo `batchId`, e a segunda a registrar
  // receberia "já lançado" sem ter sido. Quando a outra aba registra (e apaga o guardado), esta começa um
  // lote novo. Durante um envio desta aba, nada muda.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== draftKey || sendingRef.current) return;
      const other = parseScanDraft(event.newValue, Date.now());
      const next = other?.batch ?? emptyScanBatch(newBatchId(), batchRef.current.typeId);
      batchRef.current = next;
      setBatch(next);
      attemptRef.current = other?.attempt ?? null;
      setAttempt(attemptRef.current);
      uncertainRef.current = other?.uncertain ?? null;
      setUncertain(uncertainRef.current);
      setReview(false);
      if (other?.items.length) {
        const items = { ...extraRef.current.items, ...Object.fromEntries(other.items.map(item => [item.id, item])) };
        extraRef.current = { ...extraRef.current, items };
        setExtra(extraRef.current);
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [draftKey]);

  // Lote recuperado: as linhas que ainda esperavam a sugestão de apropriação pedem de novo, uma vez.
  useEffect(() => {
    if (!usable || !restored) return;
    let active = true;
    for (const line of restored.batch.lines) {
      if (line.appropriation !== undefined) continue;
      suggestStockAppropriation(workId, line.itemId)
        .then(found => {
          if (!active) return;
          setSuggested(current => ({ ...current, [line.itemId]: found.options }));
          if (found.options[0]) update(current => suggestScanAppropriation(current, line.itemId, found.options[0]));
        })
        .catch(() => undefined);
    }
    return () => {
      active = false;
    };
  }, [usable, restored, workId, update]);

  // Voltou à aba (depois de entrar de novo na outra): o aviso de sessão vencida sai. Se a sessão ainda
  // estiver vencida, a próxima chamada mostra de novo.
  useEffect(() => {
    if (!sessionExpired) return;
    const onVisible = () => {
      if (!document.hidden) setSessionExpired(false);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [sessionExpired]);

  const remember = (items: StockItem[], codes: Pick<StockCode, 'code' | 'itemId'>[]) => {
    const next = {
      items: { ...extraRef.current.items, ...Object.fromEntries(items.map(item => [item.id, item])) },
      codes: { ...extraRef.current.codes, ...Object.fromEntries(codes.map(code => [code.code, code.itemId])) },
    };
    extraRef.current = next;
    setExtra(next);
  };
  const ownerOf = (code: string): StockItem | undefined => {
    const itemId = data.codes.find(entry => entry.code === code)?.itemId ?? extraRef.current.codes[code];
    return itemId ? (data.items.find(item => item.id === itemId) ?? extraRef.current.items[itemId]) : undefined;
  };

  /** Pergunta ao Sienge onde o saldo do insumo está apropriado e sugere na linha (sem trocar uma escolha
   * já feita). Uma consulta por insumo, só quando ele entra no lote. */
  const suggestFor = (itemId: string) => {
    setSuggested(current => ({ ...current, [itemId]: null }));
    suggestStockAppropriation(workId, itemId)
      .then(found => {
        setSuggested(current => ({ ...current, [itemId]: found.options }));
        if (found.options[0]) update(current => suggestScanAppropriation(current, itemId, found.options[0]));
      })
      .catch(failure => {
        expired(failure);
        setSuggested(current => ({ ...current, [itemId]: [] }));
      });
  };

  const addItem = (item: StockItem, code = '') => {
    if (!item.active) {
      setError(`${item.name} está inativo no cadastro. Peça a um administrador para reativar.`);
      return;
    }
    // No celular a ajuda aberta ocupa a tela e esconde "Bipados agora": a primeira bipada a fecha.
    if (helpRef.current?.open && window.matchMedia('(max-width: 1023px)').matches) helpRef.current.open = false;
    const own = stockLinesOf(stockLinesRef.current, item.id);
    const isNew = !batchRef.current.lines.some(line => line.itemId === item.id);
    update(current => addScan(current, item.id, code, own));
    const line = batchRef.current.lines[0];
    setFreshId(item.id);
    if (!own.length) {
      setNotice('');
      setError(
        `${item.name} não tem saldo no Sienge na última leitura: a saída dele não pode ser lançada. Se a nota fiscal acabou de entrar no Sienge, volte à posição e use "Atualizar".`,
      );
      return;
    }
    setError(null);
    setNotice(`Somou 1 em ${item.name}. Agora ${line.quantity} ${own[0].unit}.`);
    if (isNew) suggestFor(item.id);
  };

  const askUnknown = (code: string) => {
    setPending(current => (current.some(entry => entry.code === code) ? current : [...current, { code }]));
  };

  const searchName = async (query: string, code: string | null) => {
    setBusy(count => count + 1);
    try {
      const found = await searchStockItems(workId, query);
      const items = found.items.filter(item => item.active);
      if (!items.length && code) askUnknown(code);
      else {
        setMatches({ query, items, code });
        setNotice(items.length ? `${countLabel(items.length)} com "${query}". Escolha na lista.` : '');
      }
    } catch (failure) {
      if (!expired(failure)) setError(`Não deu para buscar "${query}": ${messageOf(failure)}`);
    } finally {
      setBusy(count => count - 1);
    }
  };

  /** Um código lido (câmera, leitor ou digitado). `fallback`: texto que também pode ser um nome. */
  const handleCode = async (code: string, fallback: string | null = null) => {
    if (!code) return;
    if (sendingRef.current) {
      setError('Espere o registro terminar e bipe de novo.');
      return;
    }
    const known = ownerOf(code);
    if (known) {
      addItem(known, code);
      return;
    }
    setBusy(count => count + 1);
    try {
      const found = await findStockCode(workId, code);
      const item = found.items[0];
      if (item) {
        remember(found.items, [...found.codes, { code, itemId: item.id }]);
        addItem(item, code);
      } else if (fallback && fallback.length >= SEARCH_MIN) await searchName(fallback, code);
      else askUnknown(code);
    } catch (failure) {
      if (!expired(failure)) setError(`Não deu para procurar o código ${code}: ${messageOf(failure)} Bipe de novo.`);
    } finally {
      setBusy(count => count - 1);
    }
  };

  const submitText = () => {
    const typed = classifyScanText(text);
    setText('');
    setMatches(null);
    if (typed.kind === 'empty') return;
    setError(null);
    setNotice('');
    // Código já conhecido da obra soma na hora, sem rede, qualquer que seja a cara do texto.
    const known = ownerOf(cleanStockCode(text));
    if (known && !sendingRef.current) addItem(known, cleanStockCode(text));
    else if (typed.kind === 'code') void handleCode(typed.code);
    else if (typed.kind === 'either') void handleCode(typed.code, typed.query);
    else if (typed.query.length < SEARCH_MIN) setError('Digite pelo menos 2 letras do nome do insumo.');
    else void searchName(typed.query, null);
  };

  const resolved = (item: StockItem, code: string) => {
    remember([item], [{ code, itemId: item.id }]);
    setPending(current => current.slice(1));
    addItem(item, code);
    focusCode();
  };

  const costCenterId = data.sienge.status === 'ok' ? data.sienge.costCenterId : null;
  /** Lote novo, com `batchId` novo: só depois de um lançamento confirmado ou de a pessoa limpar a lista. */
  const startOver = () => {
    attemptRef.current = null;
    setAttempt(null);
    uncertainRef.current = null;
    setUncertain(null);
    setReview(false);
    setRecovered(null);
    // Apaga também o lote guardado no aparelho (lote sem linhas não fica guardado).
    update(current => emptyScanBatch(newBatchId(), current.typeId));
    setFreshId(null);
    setMatches(null);
    setSuggested({});
  };

  /** A lista de agora é diferente do que algum envio sem resposta deste lote mandou? */
  const changedSinceAttempt = () => {
    const tried = attemptRef.current;
    if (!tried || !exit) return false;
    const built = buildScanRequest(batchRef.current, exit.lines);
    return !built.ok || !scanLaunchedAsShown(tried, scanRequestSignature(built.request));
  };

  const register = async () => {
    if (sendingRef.current || !exit || uncertain || review) return;
    const sent = batchRef.current;
    const result = buildScanRequest(sent, exit.lines, itemId => itemsById.get(itemId)?.name ?? 'Insumo');
    if (!result.ok) {
      setError(result.message);
      if (result.itemId) setFreshId(result.itemId);
      return;
    }
    const type = exit.types.find(entry => entry.id === sent.typeId);
    const over = sent.lines.filter(line => scanOverdraw(line, stockLinesOf(exit.lines, line.itemId)) !== null).length;
    const none = sent.lines.filter(line => line.appropriation === null).length;
    const go = await confirm({
      title: 'Registrar saída no Sienge?',
      description: (
        <>
          Vai ser lançado no Sienge um movimento de <strong>{type?.label ?? 'saída'}</strong> (documento {type?.documentId}) com{' '}
          <strong>{countLabel(sent.lines.length)}</strong>
          {costCenterId !== null ? `, no centro de custo ${costCenterId}` : ''}.
          {over > 0 && ` Atenção: ${countLabel(over)} com quantidade acima do saldo lido; o Sienge pode recusar o lançamento inteiro.`}
          {none > 0 && ` ${countLabel(none)} sem apropriação.`}{' '}
          <strong>O lançamento vai para o Sienge e não pode ser desfeito pelo Obra 360.</strong> Para corrigir depois, só no Sienge.
        </>
      ),
      confirmLabel: 'Registrar no Sienge',
      cancelLabel: 'Voltar e conferir',
      tone: 'danger',
    });
    if (!go) {
      focusCode();
      return;
    }
    sendingRef.current = true;
    setSending(true);
    setError(null);
    // Guardado ANTES do envio: se a aba morrer com o pedido no ar, o lote recuperado sabe que este envio
    // começou e o que ele mandou.
    const signature = scanRequestSignature(result.request);
    const before = attemptRef.current;
    markAttempt({
      at: before?.at ?? new Date().toISOString(),
      signatures: before?.signatures.includes(signature) ? before.signatures : [...(before?.signatures ?? []), signature],
    });
    try {
      const response = await registerStockExit(workId, result.request);
      setSessionExpired(false);
      if (response.duplicate && !scanLaunchedAsShown(before, signature)) {
        // O lote já estava lançado por um envio anterior que ficou sem resposta, e a lista mudou depois dele.
        setReview(true);
        setNotice('');
        onRegistered();
        return;
      }
      const done = response.duplicate
        ? 'Este lote já tinha sido lançado no Sienge: nada foi enviado de novo'
        : `Saída de ${countLabel(sent.lines.length)} lançada no Sienge`;
      toast({ title: done, description: 'A posição está sendo relida do Sienge.' });
      startOver();
      setNotice(`${done}. Pode bipar o próximo.`);
      onRegistered();
    } catch (failure) {
      if (failure instanceof StockExitUncertainError) markUncertain(failure.message);
      else if (!(failure instanceof StockExitUnknownError)) {
        // A rota respondeu, e nada foi lançado NESTE envio: a marca volta ao que era antes dele. (Sem resposta,
        // a marca fica, e o aviso do envio sem resposta aparece.)
        markAttempt(before);
        if (!expired(failure)) setError(`${messageOf(failure)} Os insumos bipados continuam na tela.`);
      }
    } finally {
      sendingRef.current = false;
      setSending(false);
      focusCode();
    }
  };

  /** Depois de conferir no Sienge um envio sem confirmação. */
  const settleUncertain = async (launched: boolean) => {
    const go = await confirm(
      launched
        ? {
            title: 'A saída está lançada no Sienge?',
            description: `A lista da tela será limpa e a posição, relida do Sienge. Use só depois de ver o movimento lá.${
              changedSinceAttempt()
                ? ' Atenção: a lista mudou depois daquele envio. O que entrou ou mudou depois não foi lançado: confira o movimento no Sienge e bipe de novo o que faltou.'
                : ''
            }`,
            confirmLabel: 'Sim, limpar a lista',
            cancelLabel: 'Ainda não conferi',
          }
        : {
            title: 'A saída NÃO está no Sienge?',
            description:
              'A lista continua na tela e o registro é liberado para um novo envio. Se o movimento estiver lá e você enviar de novo, a saída fica em dobro no Sienge.',
            confirmLabel: 'Não está lá: liberar novo envio',
            cancelLabel: 'Ainda não conferi',
            tone: 'danger',
          },
    );
    if (!go) return;
    if (launched) {
      startOver();
      setNotice('Lista limpa. Pode bipar o próximo.');
    } else {
      // Lote com `batchId` novo: os envios sem resposta eram do anterior.
      attemptRef.current = null;
      setAttempt(null);
      uncertainRef.current = null;
      setUncertain(null);
      update(current => ({ ...current, batchId: newBatchId() }));
    }
    onRegistered();
    focusCode();
  };

  const close = async () => {
    const count = batchRef.current.lines.length;
    if (
      count &&
      !(await confirm({
        title: 'Sair sem registrar?',
        description: `Há ${countLabel(count)} na tela que ainda não ${count === 1 ? 'foi registrado' : 'foram registrados'}. Se sair, a lista se perde.`,
        confirmLabel: 'Sair sem registrar',
        cancelLabel: 'Continuar bipando',
        tone: 'danger',
      }))
    ) {
      focusCode();
      return;
    }
    // Saiu sem registrar, por escolha: o lote guardado no aparelho sai junto.
    if (count) writeScanDraft(draftKey, null);
    onClose();
  };

  /** "Limpar a lista" do aviso de lote recuperado (e do lote já lançado antes das mudanças). */
  const clearList = async () => {
    const count = batchRef.current.lines.length;
    const go =
      !count ||
      (await confirm({
        title: 'Limpar a lista?',
        description: `${countLabel(count)} ${count === 1 ? 'sai' : 'saem'} da tela sem registrar.${
          attemptRef.current ? ' O envio que ficou sem resposta não é desfeito: se ele chegou ao Sienge, a saída está lá.' : ''
        }`,
        confirmLabel: 'Limpar a lista',
        cancelLabel: 'Manter a lista',
        tone: 'danger',
      }));
    if (go) {
      startOver();
      setError(null);
      setNotice('Lista limpa. Pode bipar o próximo.');
    }
    focusCode();
  };

  const backOnEnter = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    focusCode();
  };

  if (!data.canEdit || !exit)
    return (
      <div className="mx-auto flex w-full max-w-xl flex-col gap-4">
        <div>
          <p className="eyebrow">Aba 3.5 · Estoque</p>
          <h2 className="page-title">Bipar saída</h2>
        </div>
        <p className={`callout ${data.canEdit ? 'callout-warning' : 'callout-info'}`} role="status">
          {!data.canEdit
            ? `${STOCK_READ_ONLY_MESSAGE} Você pode consultar a posição e as movimentações do estoque normalmente.`
            : data.exit && !data.exit.available
              ? data.exit.reason
              : 'A bipagem de saída precisa da leitura do estoque no Sienge. Volte à posição e tente de novo.'}
        </p>
        <button type="button" className="button-ghost min-h-11 self-start" onClick={onClose}>
          <ArrowLeft size={16} aria-hidden />
          Voltar à posição
        </button>
      </div>
    );

  const blocked = sending || !hasLines || uncertain !== null || review;
  const loginLink = <StockLoginLink href={loginHref} />;
  const actionLabel = sending
    ? 'Lançando no Sienge…'
    : hasLines
      ? `Registrar saída de ${countLabel(batch.lines.length)} no Sienge`
      : 'Registrar saída no Sienge';
  const actionClass =
    'min-h-[52px] w-full rounded-xl bg-warning px-4 text-base font-bold text-white shadow-sm transition-colors hover:bg-amber-800 disabled:cursor-not-allowed disabled:opacity-50';
  const rowGrid = 'lg:grid lg:grid-cols-[minmax(0,1fr)_7.5rem_6rem_11.5rem_4.5rem]';
  const pickerLine = pickerFor ? batch.lines.find(line => line.itemId === pickerFor) : undefined;

  return (
    <div className="flex w-full flex-col gap-4 lg:gap-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="eyebrow">Aba 3.5 · Estoque</p>
          <h2 className="page-title">{panelOpen ? 'Código novo' : 'Bipar saída'}</h2>
          {!panelOpen && (
            <p className="mt-1 hidden text-sm text-slate-500 lg:block">
              Câmera do celular ou leitor de código de barras ligado ao computador, por USB ou Bluetooth. A saída é lançada no Sienge.
            </p>
          )}
        </div>
        <button type="button" className="button-ghost min-h-11" onClick={() => void close()}>
          <ArrowLeft size={16} aria-hidden />
          Voltar à posição
        </button>
      </header>

      {sessionExpired && (
        <p role="alert" className="callout callout-warning">
          Sua sessão expirou. O lote bipado continua {unsaved ? 'nesta tela' : 'guardado neste aparelho'}. {loginLink} (abre em outra aba) e
          volte para esta.
        </p>
      )}

      {panelOpen && (
        <UnknownCode
          key={pending[0].code}
          workId={workId}
          code={pending[0].code}
          execute={execute}
          onSessionExpired={noteSessionExpired}
          onDone={resolved}
          onCancel={() => {
            setPending(current => current.slice(1));
            focusCode();
          }}
        />
      )}

      <div hidden={panelOpen} className="flex flex-col gap-4 lg:gap-5">
        <div className="grid gap-3 lg:grid-cols-[300px_minmax(0,1fr)] lg:gap-4">
          <div className="flex min-w-0 flex-col gap-1.5" data-tour="stock-exit-type">
            <label htmlFor={`${ids}type`} className="text-xs font-semibold text-slate-600">
              Tipo de saída no Sienge
            </label>
            <select
              id={`${ids}type`}
              value={batch.typeId ?? ''}
              onChange={event => update(current => ({ ...current, typeId: Number(event.target.value) }))}
              className="field h-11 text-base"
            >
              {exit.types.map(type => (
                <option key={type.id} value={type.id}>
                  {type.label} · documento {type.documentId}
                </option>
              ))}
            </select>
            <p className="text-xs leading-5 text-slate-500">{STOCK_ENTRY_NOTE}</p>
          </div>

          <CameraScanner
            className="lg:order-3 lg:col-span-2"
            paused={panelOpen || sending || pickerFor !== null}
            onScan={raw => void handleCode(cleanStockCode(raw))}
          />

          <div className="flex min-w-0 flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor={`${ids}code`} className="text-xs font-semibold text-slate-600">
                Código ou nome do insumo
              </label>
              {focused ? (
                <span className="rounded-full border border-success-ring bg-success-soft px-2.5 py-0.5 text-xs font-semibold text-success">
                  Pronto para bipar
                </span>
              ) : (
                <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-semibold text-slate-500">
                  Toque no campo para bipar
                </span>
              )}
              {busy > 0 && <span className="text-xs font-medium text-slate-500">Procurando…</span>}
            </div>
            <div className="flex gap-2">
              <input
                id={`${ids}code`}
                ref={input}
                type="text"
                value={text}
                onChange={event => setText(event.target.value)}
                onKeyDown={event => {
                  if (event.key !== 'Enter') return;
                  event.preventDefault();
                  submitText();
                }}
                onPointerDown={event => event.currentTarget.setAttribute('inputmode', 'text')}
                onFocus={() => setFocused(true)}
                onBlur={() => setFocused(false)}
                placeholder="Passe o leitor no código, ou digite o código ou o nome"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                enterKeyHint="search"
                className="field h-11 min-w-0 text-base focus-visible:border-primary"
              />
              <button
                type="button"
                className="button-ghost h-11 shrink-0"
                onClick={() => {
                  submitText();
                  focusCode();
                }}
              >
                <Search size={16} aria-hidden />
                Buscar
              </button>
            </div>
            <ReaderHelp detailsRef={helpRef} onClose={focusCode} />
          </div>
        </div>

        {reading}
        {recovered && (
          <p role="status" className="callout callout-info flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
            <span className="min-w-0 flex-[1_1_220px]">{recovered}</span>
            {hasLines && !uncertain && !review && !sending && (
              <button type="button" className="text-link min-h-9" onClick={() => void clearList()}>
                Limpar a lista
              </button>
            )}
            <button type="button" className="text-link min-h-9" onClick={() => setRecovered(null)}>
              Fechar aviso
            </button>
          </p>
        )}
        {unsaved && hasLines && (
          <p role="status" className="callout callout-warning text-[13px]">
            Este aparelho não está guardando o lote (sem espaço ou armazenamento bloqueado): se a página fechar, a lista se perde. Registre
            antes de trocar de aplicativo.
          </p>
        )}
        {review && (
          <div role="alert" className="callout callout-danger flex flex-col gap-3">
            <p>
              <strong>Este lote já tinha sido lançado no Sienge antes das últimas mudanças na lista.</strong> O lançamento é o do envio
              {attempt ? ` das ${stockTime(attempt.at)}` : ' anterior'}, que tinha ficado sem resposta. Nada foi enviado agora, e o que
              entrou ou mudou na lista depois daquele envio não foi lançado. Confira o movimento no Sienge, limpe a lista e bipe só o que
              faltou.
            </p>
            <button type="button" className="button-secondary min-h-11 self-start" onClick={() => void clearList()}>
              Conferi no Sienge: limpar a lista
            </button>
          </div>
        )}
        {attempt && !sending && !uncertain && !review && (
          <p role="alert" className="callout callout-warning">
            <strong>O envio das {stockTime(attempt.at)} ficou sem resposta.</strong> Não dá para saber se a saída foi lançada no Sienge.
            Registre de novo para conferir, antes de mudar a lista: o mesmo lote não é lançado duas vezes.
          </p>
        )}
        {uncertain && (
          <div role="alert" className="callout callout-danger flex flex-col gap-3">
            <p>
              <strong>Confira no Sienge antes de continuar.</strong> {uncertain}
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="button-secondary min-h-11" onClick={() => void settleUncertain(true)}>
                Conferi: a saída está no Sienge
              </button>
              <button type="button" className="button-ghost min-h-11" onClick={() => void settleUncertain(false)}>
                Conferi: não está no Sienge
              </button>
            </div>
          </div>
        )}
        {error && (
          <p role="alert" className="callout callout-danger">
            {error}
          </p>
        )}
        <p aria-live="polite" className={`text-sm font-medium text-emerald-700 ${notice ? '' : 'hidden'}`}>
          {notice}
        </p>

        {matches && (
          <section aria-labelledby={`${ids}matches`} className="panel flex flex-col gap-2 p-3 sm:p-4">
            <h3 id={`${ids}matches`} className="text-[15px] font-semibold text-slate-900">
              {matches.items.length ? `Insumos com "${matches.query}"` : `Nenhum insumo com "${matches.query}" no cadastro`}
            </h3>
            {matches.items.length > 0 && (
              <ul className="flex flex-col gap-2">
                {matches.items.map(item => (
                  <li key={item.id}>
                    <button
                      type="button"
                      className="flex min-h-[52px] w-full items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2 text-left hover:border-brand-300 hover:bg-brand-50"
                      onClick={() => {
                        remember([item], []);
                        addItem(item);
                        setMatches(null);
                        focusCode();
                      }}
                    >
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold text-slate-900">{item.name}</span>
                        <span className="block text-xs text-slate-500">
                          {item.unit}
                          {item.category ? ` · ${item.category}` : ''} · saldo no Sienge {formatStockQuantity(balanceOf(item.id))}
                        </span>
                      </span>
                      <span className="shrink-0 text-[13px] font-semibold text-brand-700">Somar 1</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {!matches.items.length && (
              <p className="text-sm text-slate-500">
                O insumo entra no cadastro sozinho quando tem saldo no Sienge. Tente outra palavra do nome.
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              {matches.code && (
                <button
                  type="button"
                  className="button-secondary min-h-11"
                  onClick={() => {
                    if (matches.code) askUnknown(matches.code);
                    setMatches(null);
                  }}
                >
                  Nenhum destes: ligar o código {matches.code} a um insumo
                </button>
              )}
              <button
                type="button"
                className="button-ghost min-h-11"
                onClick={() => {
                  setMatches(null);
                  focusCode();
                }}
              >
                Fechar a busca
              </button>
            </div>
          </section>
        )}

        <div className="flex flex-wrap items-start gap-4">
          <section aria-labelledby={`${ids}lines`} className="panel min-w-0 flex-[999_1_560px]">
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 px-4 py-3">
              <h3 id={`${ids}lines`} className="text-[15px] font-semibold text-slate-900">
                Bipados agora · {countLabel(batch.lines.length)}
              </h3>
              <span className="text-[13px] text-slate-500">O último bipado fica no alto</span>
            </div>
            {!hasLines ? (
              <p className="px-4 py-8 text-center text-sm leading-6 text-slate-500">
                Nenhum insumo bipado ainda. Passe o leitor num código de barras, aponte a câmera ou digite o nome do insumo.
              </p>
            ) : (
              <>
                <div aria-hidden className={`hidden items-center gap-3 px-4 py-2 text-xs font-semibold text-slate-500 ${rowGrid}`}>
                  <span>Insumo</span>
                  <span>Código</span>
                  <span className="text-right">Saldo no Sienge</span>
                  <span>Quantidade</span>
                  <span />
                </div>
                <ul>
                  {batch.lines.map(line => {
                    const item = itemsById.get(line.itemId);
                    const name = item?.name ?? 'Insumo';
                    const own = stockLinesOf(exit.lines, line.itemId);
                    const chosen = scanStockLine(line, own);
                    const unit = own[0]?.unit ?? item?.unit ?? '';
                    const balance = chosen ? chosen.quantity : own.reduce((sum, entry) => sum + entry.quantity, 0);
                    const problem = scanLineProblem(line, own);
                    const quantity = scanQuantity(line);
                    const over = scanOverdraw(line, own);
                    const waiting = line.appropriation === undefined && suggested[line.itemId] === null;
                    return (
                      <li
                        key={line.itemId}
                        className={`flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-slate-100 px-4 py-3 ${rowGrid} ${
                          line.itemId === freshId ? 'bg-brand-50' : ''
                        }`}
                      >
                        <div className="min-w-0 basis-full">
                          <p className="text-sm leading-5 font-semibold text-slate-900">{name}</p>
                          <p className="text-xs text-slate-500">
                            {unit}
                            {chosen?.label ? ` · ${chosen.label}` : ''}
                            <span className="lg:hidden"> · saldo no Sienge {formatStockQuantity(balance)}</span>
                          </p>
                          {over !== null && (
                            <p className="mt-0.5 text-xs font-medium text-amber-800">
                              Acima do saldo lido no Sienge ({formatStockQuantity(over)}): o Sienge pode recusar.
                            </p>
                          )}
                          {problem && !waiting && (quantity === null ? line.quantity !== '' : true) && (
                            <p className="mt-0.5 text-xs font-medium text-rose-700">{problem}</p>
                          )}
                        </div>
                        <span className="hidden truncate text-[13px] text-slate-500 tabular-nums lg:block">{scanCodeLabel(line.code)}</span>
                        <span className="hidden text-right text-sm text-slate-600 tabular-nums lg:block">
                          {formatStockQuantity(balance)}
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            aria-label={`Diminuir ${name}`}
                            className="button-ghost h-11 w-11 shrink-0 px-0"
                            disabled={(quantity ?? 0) <= 1}
                            onClick={() => {
                              update(current => stepScanQuantity(current, line.itemId, -1));
                              focusCode();
                            }}
                          >
                            <Minus size={18} aria-hidden />
                          </button>
                          <input
                            type="text"
                            inputMode="decimal"
                            aria-label={`Quantidade de ${name}`}
                            aria-invalid={quantity === null}
                            value={line.quantity}
                            onChange={event => update(current => setScanQuantity(current, line.itemId, event.target.value))}
                            onFocus={event => event.currentTarget.select()}
                            onKeyDown={backOnEnter}
                            autoComplete="off"
                            className="field h-11 w-20 px-2 text-right text-base font-semibold tabular-nums"
                          />
                          <button
                            type="button"
                            aria-label={`Aumentar ${name}`}
                            className="button-ghost h-11 w-11 shrink-0 px-0"
                            onClick={() => {
                              update(current => stepScanQuantity(current, line.itemId, 1));
                              focusCode();
                            }}
                          >
                            <Plus size={18} aria-hidden />
                          </button>
                        </div>
                        <button
                          type="button"
                          aria-label={`Tirar ${name} da lista`}
                          className="button-ghost ml-auto h-11 lg:ml-0"
                          onClick={() => {
                            update(current => removeScanLine(current, line.itemId));
                            setNotice(`${name} saiu da lista.`);
                            focusCode();
                          }}
                        >
                          Tirar
                        </button>
                        {own.length > 0 && (
                          <div className="flex basis-full flex-col gap-2 rounded-lg bg-slate-50 px-3 py-2 lg:col-span-full">
                            {own.length > 1 && (
                              <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
                                Detalhe ou marca de onde sai
                                <select
                                  value={line.lineKey ?? ''}
                                  onChange={event => update(current => setScanLineKey(current, line.itemId, event.target.value || null))}
                                  className="field h-11 font-normal"
                                >
                                  <option value="">Escolher…</option>
                                  {own.map(entry => (
                                    <option key={stockExitLineKey(entry)} value={stockExitLineKey(entry)}>
                                      {entry.label || 'Sem detalhe nem marca'} · saldo {formatStockQuantity(entry.quantity)} {entry.unit}
                                    </option>
                                  ))}
                                </select>
                              </label>
                            )}
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                              <p className="min-w-0 flex-[1_1_240px] text-xs leading-5 text-slate-600">
                                <span className="font-semibold">Apropriação: </span>
                                {line.appropriation === undefined
                                  ? waiting
                                    ? 'buscando a sugestão no Sienge…'
                                    : 'escolha o item do orçamento.'
                                  : line.appropriation === null
                                    ? 'sem apropriação.'
                                    : appropriationLabel(line.appropriation)}
                              </p>
                              <button
                                type="button"
                                className="button-ghost min-h-10 px-3 text-xs"
                                aria-label={`${line.appropriation === undefined ? 'Escolher' : 'Trocar'} a apropriação de ${name}`}
                                onClick={() => setPickerFor(line.itemId)}
                              >
                                {line.appropriation === undefined ? 'Escolher' : 'Trocar'}
                              </button>
                              {batch.lines.length > 1 && line.appropriation !== undefined && (
                                <button
                                  type="button"
                                  className="button-ghost min-h-10 px-3 text-xs"
                                  aria-label={`Aplicar a apropriação de ${name} a todos os insumos`}
                                  onClick={() => {
                                    update(current => applyScanAppropriationToAll(current, line.itemId));
                                    setNotice(`Apropriação de ${name} aplicada a todos os insumos da lista.`);
                                    focusCode();
                                  }}
                                >
                                  Aplicar a todos
                                </button>
                              )}
                            </div>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </section>

          <aside aria-labelledby={`${ids}batch`} className="panel flex min-w-0 flex-[1_1_280px] flex-col gap-3 p-4">
            <h3 id={`${ids}batch`} className="text-[15px] font-semibold text-slate-900">
              Desta saída
            </h3>
            {data.contractors.length ? (
              <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
                Quem retirou (empreiteiro da obra)
                <select
                  value={batch.contractor}
                  onChange={event => update(current => ({ ...current, contractor: event.target.value }))}
                  className="field h-11 font-normal"
                >
                  <option value="">Escolher…</option>
                  {data.contractors.map(name => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <p className="text-xs leading-5 text-slate-500">
                Para dizer quem retirou, cadastre os empreiteiros em Configurações da obra. Sem isso, a saída fica sem empreiteiro.
              </p>
            )}
            {data.locals.length ? (
              <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
                Local de aplicação (opcional)
                <select
                  value={batch.localId}
                  onChange={event => update(current => ({ ...current, localId: event.target.value }))}
                  className="field h-11 font-normal"
                >
                  <option value="">Escolher…</option>
                  {data.locals.map(local => (
                    <option key={local.id} value={local.id}>
                      {local.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <p className="text-xs leading-5 text-slate-500">
                Para informar o local de aplicação, cadastre os locais da obra em Configurações da obra.
              </p>
            )}
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
              Observação (opcional)
              <input
                type="text"
                value={batch.note}
                maxLength={STOCK_LIMITS.text}
                onChange={event => update(current => ({ ...current, note: event.target.value }))}
                onKeyDown={backOnEnter}
                autoComplete="off"
                className="field h-11 font-normal"
              />
            </label>
            <button type="button" className={`hidden lg:block ${actionClass}`} disabled={blocked} onClick={() => void register()}>
              {actionLabel}
            </button>
            <p className="text-xs leading-5 text-slate-500">
              O lançamento vai para o Sienge e não pode ser desfeito pelo Obra 360. A saída sai pelo custo médio do Sienge; quem retirou, o
              local e a observação vão nas observações do movimento.
            </p>
          </aside>
        </div>

        <div className="sticky bottom-0 z-10 -mx-1 rounded-t-xl border-t border-slate-200 bg-white px-1 pt-3 pb-3 lg:hidden">
          <button type="button" className={actionClass} disabled={blocked} onClick={() => void register()}>
            {actionLabel}
          </button>
        </div>
      </div>

      <Drawer
        open={pickerLine !== undefined}
        onClose={() => {
          setPickerFor(null);
          focusCode();
        }}
        title="Apropriação da saída"
        description={pickerLine ? (itemsById.get(pickerLine.itemId)?.name ?? 'Insumo') : undefined}
      >
        {pickerLine && (
          <AppropriationPicker
            workId={workId}
            onSessionExpired={noteSessionExpired}
            current={pickerLine.appropriation}
            suggestions={suggested[pickerLine.itemId] ?? []}
            onPick={option => {
              update(current => setScanAppropriation(current, pickerLine.itemId, option));
              setPickerFor(null);
              focusCode();
            }}
          />
        )}
      </Drawer>
    </div>
  );
}

/** Como usar o leitor de mão (01/12/2026): o leitor não "conecta" na tela (é um teclado), e quem não sabia
 * disso procurava um passo que não existe. Fica recolhido logo abaixo do campo, no celular e no computador. */
function ReaderHelp({ detailsRef, onClose }: { detailsRef: RefObject<HTMLDetailsElement | null>; onClose: () => void }) {
  return (
    <details
      ref={detailsRef}
      // Fechar devolve o foco ao campo: o selo volta ao verde sem a pessoa precisar tocar nele.
      onToggle={event => {
        if (!event.currentTarget.open) onClose();
      }}
      className="group rounded-lg border border-slate-200 bg-white"
      data-tour="stock-reader-help"
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3 text-[13px] font-semibold text-slate-700 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">Como usar o leitor de código de barras</span>
        <ChevronDown size={16} className="shrink-0 text-slate-400 transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <ol className="list-decimal space-y-1.5 border-t border-slate-100 py-3 pr-3 pl-8 text-[13px] leading-5 text-slate-600">
        <li>
          <b>Ligar:</b> o USB é só plugar no computador; o Bluetooth se pareia nas configurações do computador ou do celular, como um
          teclado. Não precisa instalar nada, e a tela não mostra &ldquo;conectado&rdquo;: o leitor digita o código e aperta Enter.
        </li>
        <li>
          <b>Bipar:</b> com o selo verde &ldquo;Pronto para bipar&rdquo;, passe o leitor no código. O insumo entra em &ldquo;Bipados
          agora&rdquo; e cada leitura soma 1. Com o selo cinza, toque no campo antes: se o cursor estiver na quantidade ou na observação, a
          leitura vai para lá.
        </li>
        <li>
          <b>Etiqueta do Obra 360 é QR:</b> precisa de leitor 2D (de imagem). O leitor a laser só lê o código de barras da embalagem.
        </li>
        <li>
          <b>Código de fábrica novo:</b> na primeira leitura, a tela pergunta que insumo é; depois reconhece sozinha, em todas as obras.
        </li>
        <li>
          <b>Palete ou carga:</b> bipe uma vez e digite a quantidade na linha.
        </li>
        <li>
          <b>Bipou e nada entrou?</b> O leitor precisa mandar Enter depois do código (no manual dele, sufixo &ldquo;Enter&rdquo; ou
          &ldquo;CR&rdquo;). No celular, o teclado da tela fica fechado para o leitor; toque no campo para digitar.
        </li>
      </ol>
    </details>
  );
}

const sameOption = (a: StockAppropriationOption | null | undefined, b: StockAppropriationOption) =>
  !!a && a.buildingUnitId === b.buildingUnitId && a.sheetItemId === b.sheetItemId;

/** O quadro da apropriação de um insumo: a sugestão do Sienge (onde o saldo está apropriado), a busca nos
 * itens do orçamento por código ou descrição e "Sem apropriação", para a obra que apropria no nível da
 * obra. A primeira busca de uma obra lê o orçamento no Sienge e pode demorar. */
function AppropriationPicker(props: {
  workId: string;
  current: StockAppropriationOption | null | undefined;
  suggestions: StockAppropriationOption[];
  onPick: (option: StockAppropriationOption | null) => void;
  onSessionExpired: () => void;
}) {
  const { workId, current, suggestions, onPick, onSessionExpired } = props;
  const ids = useId();
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<{ query: string; options: StockAppropriationOption[]; total: number } | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const wanted = cleanStockText(query);

  // Busca enquanto digita, com uma pausa: cada busca nova de uma obra pode custar a leitura do orçamento.
  useEffect(() => {
    if (wanted.length < SEARCH_MIN) return;
    let active = true;
    const timer = window.setTimeout(() => {
      searchStockAppropriation(workId, wanted)
        .then(response => {
          if (!active) return;
          setFound({ query: wanted, options: response.options, total: response.total ?? response.options.length });
          setFailure(null);
        })
        .catch(cause => {
          if (!active) return;
          if (cause instanceof StockSessionExpiredError) onSessionExpired();
          setFailure(messageOf(cause));
        });
    }, 450);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [wanted, workId, onSessionExpired]);
  const results = found && found.query === wanted ? found : null;
  const searching = wanted.length >= SEARCH_MIN && !results && !failure;

  const optionButton = (option: StockAppropriationOption) => (
    <button
      key={`${option.buildingUnitId}-${option.sheetItemId}`}
      type="button"
      aria-pressed={sameOption(current, option)}
      onClick={() => onPick(option)}
      className={`flex min-h-[52px] w-full flex-col items-start justify-center gap-0.5 rounded-xl border px-3 py-2 text-left hover:border-brand-300 hover:bg-brand-50 ${
        sameOption(current, option) ? 'border-brand-300 bg-brand-50' : 'border-slate-200 bg-white'
      }`}
    >
      <span className="text-sm font-semibold break-words text-slate-900">
        {option.code || `Item ${option.sheetItemId}`}
        {option.description ? ` · ${option.description}` : ''}
      </span>
      <span className="text-xs text-slate-500">{option.unitName || `Unidade construtiva ${option.buildingUnitId}`}</span>
    </button>
  );

  return (
    <div className="flex flex-col gap-5">
      {suggestions.length > 0 && (
        <section aria-labelledby={`${ids}suggested`} className="flex flex-col gap-2">
          <h3 id={`${ids}suggested`} className="text-sm font-semibold text-slate-900">
            Onde o saldo está apropriado no Sienge
          </h3>
          {suggestions.map(optionButton)}
        </section>
      )}

      <section aria-labelledby={`${ids}search`} className="flex flex-col gap-2">
        <h3 id={`${ids}search`} className="text-sm font-semibold text-slate-900">
          Outro item do orçamento
        </h3>
        <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
          Buscar por código ou descrição
          <input
            type="search"
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder="Ex.: 03.001 ou alvenaria"
            autoComplete="off"
            enterKeyHint="search"
            className="field h-11 text-[15px] font-normal"
          />
        </label>
        <div aria-live="polite" className="flex flex-col gap-2">
          {searching && (
            <p className="text-sm text-slate-500">Buscando no orçamento do Sienge… A primeira busca da obra pode levar até um minuto.</p>
          )}
          {failure && <p className="text-sm text-rose-700">{failure}</p>}
          {results?.options.length === 0 && <p className="text-sm text-slate-500">Nenhum item do orçamento com esse texto.</p>}
          {results?.options.map(optionButton)}
          {results && results.total > results.options.length && (
            <p className="text-xs text-slate-500">
              Mostrando {results.options.length} de {results.total}. Digite mais para afinar a busca.
            </p>
          )}
        </div>
      </section>

      <section className="flex flex-col gap-2 border-t border-slate-100 pt-4">
        <button type="button" className="button-ghost min-h-11 self-start" aria-pressed={current === null} onClick={() => onPick(null)}>
          Sem apropriação
        </button>
        <p className="text-xs leading-5 text-slate-500">
          Só para a obra que apropria no nível da obra no Sienge: ela não aceita item do orçamento no movimento. Nas demais, o Sienge recusa
          a saída sem apropriação.
        </p>
      </section>
    </div>
  );
}

/** Código lido que ainda não está no cadastro: ligar o código a um insumo que já existe, e o insumo já
 * entra no lote. Não se cadastra insumo novo aqui: o que sai do estoque é insumo do Sienge, e ele entra no
 * cadastro sozinho quando tem saldo lá (ou por "Buscar insumos do Sienge", em "Insumos e etiquetas"). */
function UnknownCode(props: {
  workId: string;
  code: string;
  execute: StockExecute;
  onDone: (item: StockItem, code: string) => void;
  onCancel: () => void;
  onSessionExpired: () => void;
}) {
  const { workId, code, execute, onDone, onCancel, onSessionExpired } = props;
  const ids = useId();
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<{ query: string; items: StockItem[] } | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const workingRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const first = useRef<HTMLInputElement>(null);

  useEffect(() => {
    // Sem abrir o teclado do celular à toa: a pessoa primeiro lê o aviso.
    if (!window.matchMedia('(pointer: coarse)').matches) first.current?.focus({ preventScroll: true });
  }, []);

  // Busca enquanto digita, com uma pausa para não chamar o servidor a cada letra.
  const wanted = cleanStockText(query);
  useEffect(() => {
    if (wanted.length < SEARCH_MIN) return;
    let active = true;
    const timer = window.setTimeout(() => {
      searchStockItems(workId, wanted)
        .then(response => {
          if (!active) return;
          setFound({ query: wanted, items: response.items.filter(item => item.active) });
          setSearchError(null);
        })
        .catch(failure => {
          if (!active) return;
          if (failure instanceof StockSessionExpiredError) onSessionExpired();
          setSearchError(`Não deu para buscar: ${messageOf(failure)}`);
        });
    }, 350);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [wanted, workId, onSessionExpired]);
  const results = found && found.query === wanted ? found.items : null;

  const link = async (item: StockItem) => {
    if (workingRef.current) return;
    workingRef.current = true;
    setWorking(true);
    setError(null);
    try {
      await execute({ type: 'link_code', itemId: item.id, code });
      onDone(item, code);
    } catch (failure) {
      if (failure instanceof StockSessionExpiredError) onSessionExpired();
      setError(messageOf(failure));
      workingRef.current = false;
      setWorking(false);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-4">
      <div className="callout callout-warning flex flex-col gap-1">
        <span className="text-[15px] font-semibold">Este código ainda não está no cadastro</span>
        <span className="text-xl font-bold tracking-wide break-all text-slate-900 tabular-nums">{code}</span>
        <span className="text-[13px]">Diga uma vez que insumo é. Na próxima bipada o sistema já reconhece, em todas as obras.</span>
      </div>

      {error && (
        <p role="alert" className="callout callout-danger">
          {error}
        </p>
      )}

      <section aria-labelledby={`${ids}existing`} className="flex flex-col gap-2">
        <h3 id={`${ids}existing`} className="text-[15px] font-semibold text-slate-900">
          Que insumo é este?
        </h3>
        <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
          Buscar pelo nome
          <input
            ref={first}
            type="search"
            value={query}
            onChange={event => setQuery(event.target.value)}
            autoComplete="off"
            enterKeyHint="search"
            className="field h-11 text-[15px] font-normal"
          />
        </label>
        <div aria-live="polite" className="flex flex-col gap-2">
          {searchError && <p className="text-sm text-rose-700">{searchError}</p>}
          {results?.length === 0 && <p className="text-sm text-slate-500">Nenhum insumo com esse nome. Tente outra palavra.</p>}
          {results?.map(item => (
            <button
              key={item.id}
              type="button"
              disabled={working}
              onClick={() => void link(item)}
              className="flex min-h-[52px] items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2 text-left hover:border-brand-300 hover:bg-brand-50 disabled:opacity-50"
            >
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-slate-900">{item.name}</span>
                <span className="block text-xs text-slate-500">
                  {item.unit}
                  {item.category ? ` · ${item.category}` : ''}
                </span>
              </span>
              <span className="shrink-0 text-[13px] font-semibold text-brand-700">Ligar o código</span>
            </button>
          ))}
        </div>
      </section>

      <p className="callout callout-info text-[13px]">
        O insumo entra no cadastro sozinho quando tem saldo no Sienge. Insumo sem código de barras (areia, brita, vergalhão): busque pelo
        nome na tela de bipar, ou imprima a etiqueta com QR que o sistema gera em &quot;Insumos e etiquetas&quot; e cole na baia ou na
        prateleira.
      </p>

      <button type="button" className="button-ghost min-h-11 self-start" disabled={working} onClick={onCancel}>
        <ArrowLeft size={16} aria-hidden />
        Voltar sem ligar este código
      </button>
    </div>
  );
}
