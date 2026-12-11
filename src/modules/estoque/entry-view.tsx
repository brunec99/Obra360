'use client';
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import Link from 'next/link';
import { ArrowLeft, Check, ChevronDown, LoaderCircle, RefreshCw, ScanLine, Send } from 'lucide-react';
import { formatStockMoney, formatStockQuantity, roundMoney, STOCK_READ_ONLY_MESSAGE } from '@/domain/stock';
import {
  entryUnitOptions,
  formatCnpj,
  onlyDigits,
  orderItemKey,
  PAIR_ORIGIN_LABEL,
  parseNfeKey,
  PURCHASE_ORDER_STATUS_LABEL,
  sameUnit,
  sameUnitSymbol,
  STOCK_ENTRY_MESSAGES,
  NFE_KEY_LENGTH,
  UNIT_ORIGIN_LABEL,
  unitFactorLabel,
  type Confront,
  type ConfrontLine,
  type EntryPairChoice,
  type NfeKey,
  type PurchaseOrderItem,
  type StockEntryCheck,
  type StockEntryLaunchResponse,
  type StockEntryNoticeResponse,
  type StockEntryStockLine,
  type UnitOfMovement,
} from '@/domain/stock-entry';
import { usePlanning } from '@/modules/planejamento/planning-provider';
import { formatDate, formatTimestamp, workPath } from '@/shared/format';
import type { StockView } from './api';
import { CameraScanner } from './camera-scanner';
import {
  checkStockEntry,
  launchStockEntry,
  newStockEntryId,
  notifyStockEntry,
  StockEntryRequestError,
  StockEntryUncertainError,
  type StockEntryCheckInput,
  type StockEntryStopReason,
} from './entry-api';
import { BADGE_TONE, stockTime } from './stock-ui';

/** Entrada de nota da aba 2.5, Estoque (07/12/2026, modelo aprovado, telas A a D).
 *
 * O almoxarife, quase sempre no celular ou com o leitor de mão, bipa a chave de acesso da NF-e (o código de
 * barras CODE-128 da DANFE). A tela confere a chave no próprio navegador (`parseNfeKey`: 44 números, dígito
 * verificador, modelo 55) e mostra o que ela já diz enquanto o servidor traz a nota do Sienge, os pedidos do
 * fornecedor na obra e o confronto item a item.
 *
 * - A, bipar: campo com foco para o leitor (ele digita e manda Enter), câmera e digitação. A parada do
 *   servidor (`reason`) aparece com o texto dele e o tom certo; só a falta de resposta, a nota que ainda não
 *   chegou ao Sienge e o Sienge fora do ar oferecem "Tentar de novo". Nota repetida nunca é "tente de novo".
 * - B, conferência: a nota, os pedidos (marcar ou desmarcar confere de novo) e o confronto, com o item do
 *   pedido e a unidade de movimento de cada linha num `<select>` (trocar confere de novo, com a escolha da tela).
 * - C, não bateu: alerta com as linhas que não batem, "Salvar entrada" travado com o motivo e "Avisar o
 *   Suprimentos" (grava a divergência e manda e-mail; nada vai ao Sienge).
 * - Salvar: confirmação curta na própria tela, porque o lançamento no Sienge não se desfaz pelo Obra 360.
 * - D, resultado: lançada (quadro verde com o que entrou no estoque), falha (âmbar: nota criada e itens
 *   recusados) ou recusada (rosa).
 *
 * Idempotência: cada "Avisar" e cada "Salvar" levam um `entryId` novo, gerado aqui. Sem resposta do
 * `lancar`, a tela NÃO libera um novo envio: diz para conferir em "Entradas" e no Sienge e só deixa reenviar
 * com o MESMO id, que o servidor responde com o resultado guardado em vez de lançar de novo.
 *
 * Confere e reconfere: a cada troca de pedido, de par ou de unidade, o pedido leva tudo o que a tela tem
 * (pedidos marcados e todos os pares e unidades escolhidos) e a resposta mais nova vale (as velhas são
 * descartadas pelo número de sequência). Enquanto a conferência refaz, salvar e avisar esperam: o confronto da
 * tela está velho.
 *
 * Unidade de movimento (09/12/2026, modelo aprovado depois do teste do Suprimentos com a NF-e 54351 do Blentt,
 * em que o desinfetante veio em "UN", galão de 5 L, e o pedido estava em litros): o Sienge informa, por insumo,
 * as unidades de movimento com o fator de conversão (Desinfetante: l padrão, "un" = 5 l, "lt" = 5 l). O
 * confronto segue o desenho da tela de entrada do Sienge, linha a linha: à esquerda o que a nota diz
 * (descrição, Qtd., a unidade escrita pelo fornecedor e o valor unitário), à direita a entrega do pedido ligada,
 * na mesma linha (insumo do pedido, Qtd. pendente, Qtd. atendida, "Un. de movimento" e valor unitário da nota e
 * do pedido). A coluna "Un. de movimento" lista as unidades do insumo com o fator ("1 un = 5 l"); a escolhida
 * leva a quantidade e o valor da nota para a unidade do pedido, a conta aparece embaixo ("5 un × 5") e trocar
 * confere de novo, como o par. Abaixo do confronto, as entregas dos pedidos que a nota não atende (continuam
 * pendentes no pedido). A grade larga só liga quando o painel tem largura para ela (container query, e não o
 * tamanho da janela, por causa do menu lateral); abaixo disso, cada linha vira um cartão, a nota em cima e o
 * pedido embaixo (lado a lado quando cabe), com as listas na altura do toque.
 *
 * Foco, como na tela de bipar a saída: o campo da chave recebe o foco ao abrir e ao voltar ao passo A, e
 * tecla digitada fora de um campo vai para ele. No celular o foco automático vem com o teclado virtual
 * desligado (`inputmode="none"`); tocar no campo abre o teclado numérico. Ao chegar à conferência e ao
 * resultado, o foco vai ao título, para o leitor de tela anunciar a nota. */

type Step = 'scan' | 'check' | 'result';
type StepState = 'done' | 'current' | 'failed' | 'todo';

/** A parada do servidor no passo A. */
interface Stop {
  message: string;
  reason: StockEntryStopReason | null;
  /** Vale tentar de novo com a mesma chave (falta de resposta, nota que não chegou, Sienge fora do ar). */
  retry: boolean;
  offline: boolean;
}

const STOP_VIEW: Record<StockEntryStopReason, { title: string; tone: 'danger' | 'warning'; retry: boolean }> = {
  chave: { title: 'Chave inválida', tone: 'danger', retry: false },
  repetida: { title: 'Nota já lançada', tone: 'danger', retry: false },
  'nao-chegou': { title: 'A nota ainda não chegou ao Sienge', tone: 'warning', retry: true },
  'sem-liberacao': { title: 'Entrada de nota indisponível', tone: 'warning', retry: false },
  'sem-fornecedor': { title: 'Fornecedor fora do cadastro do Sienge', tone: 'warning', retry: false },
  'sem-pedido': { title: 'Sem pedido em aberto', tone: 'warning', retry: false },
  nota: { title: 'Esta nota não entra por aqui', tone: 'danger', retry: false },
  sienge: { title: 'O Sienge não respondeu', tone: 'warning', retry: true },
  'lancamento-incerto': { title: 'Lançamento sem confirmação', tone: 'danger', retry: false },
  preparo: { title: 'Não deu para preparar', tone: 'warning', retry: true },
};
/** Paradas que não mudam com uma nova tentativa de salvar: o botão fica travado até bipar de novo. */
const FINAL_REASONS = new Set<StockEntryStopReason>(['chave', 'repetida', 'nota', 'sem-liberacao', 'sem-fornecedor', 'sem-pedido']);

const MONTHS = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
];
const UF_LABEL: Record<number, string> = {
  11: 'RO',
  12: 'AC',
  13: 'AM',
  14: 'RR',
  15: 'PA',
  16: 'AP',
  17: 'TO',
  21: 'MA',
  22: 'PI',
  23: 'CE',
  24: 'RN',
  25: 'PB',
  26: 'PE',
  27: 'AL',
  28: 'SE',
  29: 'BA',
  31: 'MG',
  32: 'ES',
  33: 'RJ',
  35: 'SP',
  41: 'PR',
  42: 'SC',
  43: 'RS',
  50: 'MS',
  51: 'MT',
  52: 'GO',
  53: 'DF',
};
/** Tolerância do frete e do total na linha de totais (a mesma do domínio para o total do item). */
const TOTAL_TOLERANCE = 0.05;

const messageOf = (error: unknown) => (error instanceof Error ? error.message : 'Falha na comunicação com o servidor.');
const money = formatStockMoney;
const quantity = formatStockQuantity;
/** Dinheiro por unidade, com até 4 casas, como o Sienge mostra o unitário convertido (R$ 1,822; R$ 6,4225;
 * R$ 9,11). Os totais seguem com 2 casas (`money`). */
const UNIT_MONEY = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
});
const unitMoney = (value: number) => UNIT_MONEY.format(value);
/** "4126 1102 8211 …": a chave em grupos de quatro, como a DANFE imprime. */
export const formatNfeKeyGroups = (key: string) => key.replace(/(\d{4})(?=\d)/g, '$1 ');
const monthLabel = (yearMonth: string) => {
  const [year, month] = yearMonth.split('-');
  return `${MONTHS[Number(month) - 1] ?? month} de ${year}`;
};
const insumos = (count: number) => (count === 1 ? '1 insumo' : `${quantity(count)} insumos`);
/** "o PP 31474", "os PP 31474 e 31520". */
const ordersPhrase = (ids: readonly number[]) =>
  ids.length === 0 ? 'o pedido' : ids.length === 1 ? `o PP ${ids[0]}` : `os PP ${ids.slice(0, -1).join(', ')} e ${ids[ids.length - 1]}`;
const ordersList = (ids: readonly number[]) => (ids.length ? ids.map(id => `PP ${id}`).join(', ') : '—');
const selectedOrdersOf = (check: StockEntryCheck) => check.orders.filter(order => order.selected).map(order => order.id);
const supplierOf = (check: StockEntryCheck) =>
  check.supplier.name || check.note.supplierName || `CNPJ ${formatCnpj(check.supplier.cnpj || check.note.supplierCnpj)}`;
/** As escolhas da tela, como o servidor as devolveu: o item do pedido escolhido (`orderItem`; nulo é "sem par") e a
 * unidade de movimento escolhida (`unit`). Linha toda automática não entra; com só a unidade escolhida, vai só
 * `unit`, e o par segue automático. */
const choicesOf = (check: StockEntryCheck): EntryPairChoice[] =>
  check.pairs.flatMap(pair => {
    const manualPair = pair.origin === 'manual';
    const manualUnit = pair.unitOrigin === 'manual' && Boolean(pair.unit);
    if (!manualPair && !manualUnit) return [];
    const choice: EntryPairChoice = { nfeIndex: pair.nfeIndex };
    if (manualPair) choice.orderItem = pair.orderItem;
    if (manualUnit) choice.unit = pair.unit;
    return [choice];
  });

function stopOf(failure: unknown): Stop {
  if (failure instanceof StockEntryRequestError) {
    const offline = failure.status === 0;
    const retry = failure.reason ? STOP_VIEW[failure.reason].retry : offline || failure.status >= 500;
    return { message: failure.message, reason: failure.reason, retry, offline };
  }
  return { message: messageOf(failure), reason: null, retry: true, offline: false };
}

const ACTION = 'min-h-[52px] w-full rounded-xl px-4 text-base font-bold text-white shadow-sm transition-colors disabled:cursor-not-allowed';
const SAVE_CLASS = `${ACTION} bg-success hover:bg-emerald-800 disabled:bg-slate-200 disabled:text-slate-600 disabled:shadow-none`;
const NOTIFY_CLASS = `${ACTION} inline-flex items-center justify-center gap-2 bg-primary hover:bg-primary-ink disabled:opacity-50`;

export function EntryView(props: {
  workId: string;
  data: StockView;
  onClose: () => void;
  onLaunched: () => void;
  onOpenEntries: () => void;
}) {
  const { workId, data, onClose, onLaunched, onOpenEntries } = props;
  const ids = useId();
  const context = usePlanning();
  const actorName = context.state === 'ready' ? (context.planning.data.users.find(user => user.id === context.actorId)?.name ?? '') : '';

  // Passo A.
  const [text, setText] = useState('');
  const [focused, setFocused] = useState(false);
  const [keyError, setKeyError] = useState<string | null>(null);
  const [nfeKey, setNfeKey] = useState<NfeKey | null>(null);
  const [checking, setChecking] = useState(false);
  const [stop, setStop] = useState<Stop | null>(null);
  // Passos B e C.
  const [check, setCheck] = useState<StockEntryCheck | null>(null);
  const [orders, setOrders] = useState<number[]>([]);
  const [choices, setChoices] = useState<EntryPairChoice[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [notifying, setNotifying] = useState(false);
  const [notice, setNotice] = useState<StockEntryNoticeResponse | null>(null);
  const [noticeError, setNoticeError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [launchError, setLaunchError] = useState<{ message: string; final: boolean } | null>(null);
  /** O `lancar` ficou sem confirmação: salvar trava, e só "Consultar este envio" reenvia (com o mesmo id). */
  const [uncertain, setUncertain] = useState<string | null>(null);
  // Passo D.
  const [result, setResult] = useState<StockEntryLaunchResponse | null>(null);

  /** Número da conferência mais nova: resposta de uma anterior é descartada. */
  const seq = useRef(0);
  /** Avisar ou salvar em andamento (o estado chega um quadro depois; o duplo toque, não). */
  const busy = useRef(false);
  const noticeId = useRef<string | null>(null);
  const launchId = useRef<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
  const confirmButton = useRef<HTMLButtonElement>(null);
  const helpRef = useRef<HTMLDetailsElement>(null);

  const step: Step = result ? 'result' : check ? 'check' : 'scan';
  const usable = data.canEdit && data.siengeLinked;
  const locked = launching || uncertain !== null;

  const focusCode = useCallback(() => {
    // O atraso deixa a tela trocar de passo (e um diálogo fechar) antes.
    window.setTimeout(() => {
      const element = input.current;
      if (!element || element.offsetParent === null || document.querySelector('dialog[open]')) return;
      if (window.matchMedia('(pointer: coarse)').matches) element.setAttribute('inputmode', 'none');
      element.focus({ preventScroll: true });
    }, 60);
  }, []);

  // Passo A: foco no campo da chave. Conferência e resultado: foco no título (o leitor de tela anuncia a nota).
  useEffect(() => {
    if (step === 'scan') {
      if (usable) focusCode();
      return;
    }
    title.current?.focus();
  }, [step, usable, focusCode]);

  // Tecla digitada fora de um campo, no passo A (a pessoa tocou num canto da tela e passou o leitor), vai para o campo.
  useEffect(() => {
    if (!usable || step !== 'scan') return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.key.length !== 1 || event.key === ' ') return;
      const active = document.activeElement;
      if (active instanceof HTMLElement && (/^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName) || active.isContentEditable)) return;
      if (document.querySelector('dialog[open]')) return;
      input.current?.focus({ preventScroll: true });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [usable, step]);

  // Fechar ou recarregar a página durante o lançamento: o navegador pergunta antes.
  useEffect(() => {
    if (!launching) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [launching]);

  useEffect(() => {
    if (confirming) confirmButton.current?.focus();
  }, [confirming]);

  /** Põe na tela uma conferência do servidor: os pedidos marcados e os pares escolhidos passam a ser os dela
   * (o servidor descarta o par que não cabe mais), e um aviso já enviado deixa de valer para o que mudou. */
  const applyCheck = useCallback((next: StockEntryCheck) => {
    setCheck(next);
    setOrders(selectedOrdersOf(next));
    setChoices(choicesOf(next));
    setNotice(null);
    setNoticeError(null);
    noticeId.current = null;
    setConfirming(false);
  }, []);

  const runCheck = async (request: StockEntryCheckInput, first: boolean) => {
    const id = ++seq.current;
    if (first) {
      setChecking(true);
      setStop(null);
    } else {
      setRefreshing(true);
      setRefreshError(null);
      setLaunchError(null);
    }
    try {
      const next = await checkStockEntry(workId, request);
      if (id !== seq.current) return;
      applyCheck(next);
    } catch (failure) {
      if (id !== seq.current) return;
      const withCheck = failure instanceof StockEntryRequestError ? failure.check : null;
      if (withCheck) applyCheck(withCheck);
      if (first && !withCheck) setStop(stopOf(failure));
      else setRefreshError(messageOf(failure));
    } finally {
      if (id === seq.current) {
        setChecking(false);
        setRefreshing(false);
      }
    }
  };

  /** A chave lida (leitor, câmera ou digitada). Errada: o erro na hora, sem ir ao servidor. Da câmera, o foco
   * fica onde está (no celular, focar o campo abriria o teclado por cima da imagem). */
  const submitKey = (raw: string, fromCamera = false) => {
    // Enter com o campo vazio (o leitor manda Enter sozinho às vezes): nada a fazer.
    if (!raw.trim()) return;
    const parsed = parseNfeKey(raw);
    if (!parsed.ok) {
      setKeyError(parsed.error);
      // O que foi lido fica selecionado: a próxima leitura ou digitação substitui, e as setas corrigem.
      if (!fromCamera)
        window.setTimeout(() => {
          input.current?.focus({ preventScroll: true });
          input.current?.select();
        }, 0);
      return;
    }
    setKeyError(null);
    setText('');
    setNfeKey(parsed.key);
    if (helpRef.current?.open && window.matchMedia('(max-width: 1023px)').matches) helpRef.current.open = false;
    void runCheck({ key: parsed.key.key }, true);
  };

  const startOver = () => {
    seq.current++;
    noticeId.current = null;
    launchId.current = null;
    setText('');
    setKeyError(null);
    setNfeKey(null);
    setChecking(false);
    setStop(null);
    setCheck(null);
    setOrders([]);
    setChoices([]);
    setRefreshing(false);
    setRefreshError(null);
    setNotice(null);
    setNoticeError(null);
    setConfirming(false);
    setLaunchError(null);
    setUncertain(null);
    setResult(null);
  };

  const toggleOrder = (orderId: number) => {
    if (!check || locked) return;
    const next = orders.includes(orderId) ? orders.filter(id => id !== orderId) : [...orders, orderId];
    setOrders(next);
    void runCheck({ key: check.key, purchaseOrderIds: next, pairs: choices }, false);
  };

  /** Troca o item do pedido da linha. A unidade escolhida antes nesta linha sai: o item novo tem outras unidades. */
  const choosePair = (nfeIndex: number, value: string) => {
    if (!check || locked) return;
    const next = [...choices.filter(choice => choice.nfeIndex !== nfeIndex), { nfeIndex, orderItem: value || null }];
    setChoices(next);
    void runCheck({ key: check.key, purchaseOrderIds: orders, pairs: next }, false);
  };

  /** Troca a unidade de movimento da linha. O item do pedido escolhido antes nesta linha fica; sem escolha, o par
   * segue automático e só a unidade é da tela. */
  const chooseUnit = (nfeIndex: number, symbol: string) => {
    if (!check || locked || !symbol) return;
    const current = choices.find(choice => choice.nfeIndex === nfeIndex);
    const choice: EntryPairChoice = { nfeIndex, unit: symbol };
    if (current?.orderItem !== undefined) choice.orderItem = current.orderItem;
    const next = [...choices.filter(entry => entry.nfeIndex !== nfeIndex), choice];
    setChoices(next);
    void runCheck({ key: check.key, purchaseOrderIds: orders, pairs: next }, false);
  };

  const notify = async () => {
    if (!check || busy.current || locked) return;
    busy.current = true;
    noticeId.current ??= newStockEntryId();
    const entryId = noticeId.current;
    setNotifying(true);
    setNoticeError(null);
    try {
      const response = await notifyStockEntry(workId, { key: check.key, purchaseOrderIds: orders, pairs: choices, entryId });
      noticeId.current = null;
      setNotice(response);
    } catch (failure) {
      const known = failure instanceof StockEntryRequestError ? failure : null;
      if (known?.check) applyCheck(known.check);
      // Sem resposta, ou o servidor caiu no meio: a próxima tentativa leva o mesmo id, e o servidor não grava
      // o aviso duas vezes. Recusa clara (4xx): a próxima é uma tentativa nova.
      else if (known && known.status > 0 && known.status < 500) noticeId.current = null;
      setNoticeError(messageOf(failure));
    } finally {
      busy.current = false;
      setNotifying(false);
    }
  };

  /** Lança no Sienge. `again`: "Consultar este envio", com o mesmo id do envio sem confirmação. */
  const launch = async (again: boolean) => {
    if (!check || busy.current) return;
    if (!again || !launchId.current) launchId.current = newStockEntryId();
    const entryId = launchId.current;
    busy.current = true;
    setConfirming(false);
    setLaunching(true);
    setLaunchError(null);
    try {
      const response = await launchStockEntry(workId, { key: check.key, purchaseOrderIds: orders, pairs: choices, entryId });
      launchId.current = null;
      setUncertain(null);
      setResult(response);
      if (response.status === 'launched') onLaunched();
    } catch (failure) {
      if (failure instanceof StockEntryUncertainError) setUncertain(failure.message);
      else {
        // Parada antes do Sienge: nada foi gravado, e a próxima tentativa (se couber) é um envio novo.
        launchId.current = null;
        setUncertain(null);
        const known = failure instanceof StockEntryRequestError ? failure : null;
        if (known?.check) applyCheck(known.check);
        setLaunchError({ message: messageOf(failure), final: known?.reason ? FINAL_REASONS.has(known.reason) : false });
      }
    } finally {
      busy.current = false;
      setLaunching(false);
    }
  };

  const cancelConfirm = () => {
    setConfirming(false);
    window.setTimeout(() => saveButton.current?.focus(), 0);
  };

  if (!usable)
    return (
      <div className="mx-auto flex w-full max-w-xl flex-col gap-4">
        <div>
          <p className="eyebrow">Aba 2.5 · Estoque</p>
          <h2 className="page-title">Entrada de nota</h2>
        </div>
        <p className={`callout ${data.canEdit ? 'callout-warning' : 'callout-info'}`} role="status">
          {!data.canEdit
            ? `${STOCK_READ_ONLY_MESSAGE} A entrada de nota fica com quem movimenta o estoque.`
            : STOCK_ENTRY_MESSAGES.notLinked}
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className="button-ghost min-h-11" onClick={onClose}>
            <ArrowLeft size={16} aria-hidden />
            Voltar ao estoque
          </button>
          {data.canEdit && (
            <Link className="text-link text-sm" href={workPath(workId, 'configuracoes')}>
              Abrir Configurações da obra
            </Link>
          )}
        </div>
      </div>
    );

  const headline = check ? `NF-e ${check.note.number} · ${supplierOf(check)}` : 'Entrada de nota';
  const steps: { label: string; state: StepState }[] =
    step === 'scan'
      ? [
          { label: 'Chave da nota', state: 'current' },
          { label: 'Pedido e confronto', state: 'todo' },
          { label: 'Salvar no Sienge', state: 'todo' },
        ]
      : step === 'check'
        ? [
            { label: 'Chave da nota', state: 'done' },
            check?.confront.ok
              ? { label: 'Pedido e confronto', state: 'current' }
              : { label: 'Pedido e confronto: não bateu', state: 'failed' },
            { label: 'Salvar no Sienge', state: 'todo' },
          ]
        : [
            { label: 'Chave da nota', state: 'done' },
            { label: 'Pedido e confronto', state: 'done' },
            result?.status === 'launched'
              ? { label: 'Salvo no Sienge', state: 'done' }
              : { label: result?.status === 'failed' ? 'Salvar no Sienge: falhou' : 'Salvar no Sienge: recusado', state: 'failed' },
          ];

  return (
    <div className="flex w-full flex-col gap-4 lg:gap-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="eyebrow">{step === 'scan' ? 'Aba 2.5 · Estoque' : 'Entrada de nota'}</p>
          <h2 ref={title} tabIndex={-1} className="page-title break-words outline-none">
            {headline}
          </h2>
          {step === 'scan' && (
            <p className="mt-1 hidden text-sm text-slate-500 lg:block">
              Bipe a chave da nota fiscal. O Obra 360 traz a nota do Sienge, liga ao pedido de compra e confere cada insumo antes de lançar.
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {step === 'check' && (
            <button type="button" className="button-ghost min-h-11" disabled={launching || notifying} onClick={startOver}>
              <ScanLine size={16} aria-hidden />
              Bipar outra nota
            </button>
          )}
          <button type="button" className="button-ghost min-h-11" disabled={launching} onClick={onClose}>
            <ArrowLeft size={16} aria-hidden />
            Voltar ao estoque
          </button>
        </div>
      </header>

      <Steps steps={steps} />

      {step === 'scan' && (
        // Três blocos na ordem do celular (campo, o que a chave diz, câmera e ajuda): a resposta do servidor
        // aparece logo abaixo do campo, sem rolar. No computador, a resposta vai para a coluna da direita.
        <div className="grid gap-4 lg:grid-cols-2 lg:items-start lg:gap-x-5">
          <div className="flex min-w-0 flex-col gap-3 lg:col-start-1 lg:row-start-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor={`${ids}key`} className="text-xs font-semibold text-slate-600">
                Chave de acesso da nota ({NFE_KEY_LENGTH} números)
              </label>
              {checking ? (
                <span className="text-xs font-medium text-slate-500">Buscando a nota…</span>
              ) : focused ? (
                <span className="rounded-full border border-success-ring bg-success-soft px-2.5 py-0.5 text-xs font-semibold text-success">
                  Pronto para bipar
                </span>
              ) : (
                <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-semibold text-slate-500">
                  Toque no campo para bipar
                </span>
              )}
            </div>
            <div className="flex gap-2">
              <input
                id={`${ids}key`}
                ref={input}
                type="text"
                value={text}
                onChange={event => {
                  setText(event.target.value);
                  if (keyError) setKeyError(null);
                }}
                onKeyDown={event => {
                  if (event.key !== 'Enter') return;
                  event.preventDefault();
                  submitKey(event.currentTarget.value);
                }}
                onPointerDown={event => event.currentTarget.setAttribute('inputmode', 'numeric')}
                onFocus={() => setFocused(true)}
                onBlur={() => setFocused(false)}
                placeholder="Passe o leitor no código de barras da DANFE"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                enterKeyHint="go"
                maxLength={400}
                aria-invalid={keyError !== null}
                aria-describedby={`${ids}keyhint${keyError ? ` ${ids}keyerror` : ''}`}
                className="field h-[52px] min-w-0 text-[17px] tracking-wide tabular-nums focus-visible:border-primary"
              />
              <button type="button" className="button h-[52px] shrink-0" onClick={() => submitKey(text)}>
                Conferir
              </button>
            </div>
            {text.trim() !== '' && !keyError && (
              <p className="text-xs text-slate-500 tabular-nums">
                {onlyDigits(text).length} de {NFE_KEY_LENGTH} números
              </p>
            )}
            {keyError && (
              <div id={`${ids}keyerror`} role="alert" className="callout callout-danger">
                <strong>Chave inválida.</strong> {keyError}
              </div>
            )}
          </div>

          {nfeKey && (
            <div className="min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1">
              <KeyPreview
                workId={workId}
                nfeKey={nfeKey}
                checking={checking}
                stop={stop}
                onRetry={() => void runCheck({ key: nfeKey.key }, true)}
                onOpenEntries={onOpenEntries}
              />
            </div>
          )}

          <div className="flex min-w-0 flex-col gap-3 lg:col-start-1 lg:row-start-2">
            <CameraScanner paused={checking} onScan={raw => submitKey(raw, true)} />
            <p id={`${ids}keyhint`} className="text-[13px] leading-5 text-slate-500">
              Passe o leitor no código de barras da DANFE, a folha que acompanha o material. No celular, ligue a câmera e aponte para o
              código. Também dá para digitar os {NFE_KEY_LENGTH} números.
            </p>
            <KeyHelp detailsRef={helpRef} onClose={focusCode} />
          </div>
        </div>
      )}

      {step === 'check' && check && (
        <>
          {refreshing && (
            <p role="status" className="flex items-center gap-2 text-sm font-medium text-slate-600">
              <LoaderCircle size={15} aria-hidden className="animate-spin" />
              Conferindo de novo…
            </p>
          )}
          {refreshError && (
            <div role="alert" className="callout callout-danger flex flex-wrap items-center gap-3">
              <p className="min-w-0 flex-[1_1_260px]">{refreshError}</p>
              <button
                type="button"
                className="button-ghost min-h-11"
                disabled={refreshing || locked}
                onClick={() => void runCheck({ key: check.key, purchaseOrderIds: orders, pairs: choices }, false)}
              >
                <RefreshCw size={15} aria-hidden />
                Conferir de novo
              </button>
            </div>
          )}
          {!check.confront.ok && <DivergenceAlert confront={check.confront} orders={selectedOrdersOf(check)} />}

          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:items-start">
            <NoteCard check={check} />
            <OrderList check={check} selected={orders} disabled={locked} onToggle={toggleOrder} />
          </div>

          <ConfrontTable check={check} choices={choices} disabled={locked} onChoosePair={choosePair} onChooseUnit={chooseUnit} />

          <EntryActions
            ids={ids}
            check={check}
            stale={refreshing || refreshError !== null}
            locked={locked}
            notifying={notifying}
            notice={notice}
            noticeError={noticeError}
            confirming={confirming}
            launching={launching}
            launchError={launchError}
            uncertain={uncertain}
            saveButton={saveButton}
            confirmButton={confirmButton}
            onNotify={() => void notify()}
            onSave={() => setConfirming(true)}
            onConfirm={() => void launch(false)}
            onCancel={cancelConfirm}
            onAskAgain={() => void launch(true)}
            onOpenEntries={onOpenEntries}
          />
        </>
      )}

      {step === 'result' && result && check && (
        <>
          <ResultPanel result={result} check={check} actorName={actorName} />
          <div className="flex flex-wrap gap-2">
            <button type="button" className="button min-h-11" onClick={startOver}>
              <ScanLine size={16} aria-hidden />
              Bipar outra nota
            </button>
            <button type="button" className="button-ghost min-h-11" onClick={onClose}>
              Ver a posição do estoque
            </button>
            <button type="button" className="button-ghost min-h-11" onClick={onOpenEntries}>
              Ver entradas
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/** As três etapas. O número, o ✓ e a cor só reforçam: o estado de cada uma também vai em texto (lido pelo
 * leitor de tela) e a etapa com problema diz qual foi no próprio rótulo. */
const STEP_DOT: Record<StepState, string> = {
  done: 'border-success-ring bg-success-soft text-success',
  current: 'border-primary bg-primary text-white',
  failed: 'border-danger bg-danger text-white',
  todo: 'border-slate-200 bg-slate-100 text-slate-500',
};
const STEP_STATE: Record<StepState, string> = { done: ' (concluída)', current: ' (etapa atual)', failed: ' (com problema)', todo: '' };

function Steps({ steps }: { steps: { label: string; state: StepState }[] }) {
  return (
    <ol
      aria-label="Etapas da entrada de nota"
      className="flex flex-wrap gap-x-6 gap-y-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3"
    >
      {steps.map((entry, at) => (
        <li
          key={at}
          aria-current={entry.state === 'current' || entry.state === 'failed' ? 'step' : undefined}
          className="flex items-center gap-2 text-[13px] font-semibold"
        >
          <span
            aria-hidden
            className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border text-xs font-bold ${STEP_DOT[entry.state]}`}
          >
            {entry.state === 'done' ? '✓' : entry.state === 'failed' ? '!' : at + 1}
          </span>
          <span className={entry.state === 'failed' ? 'text-rose-700' : entry.state === 'todo' ? 'text-slate-500' : 'text-slate-900'}>
            {entry.label}
            <span className="sr-only">{STEP_STATE[entry.state]}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

/** Como bipar a nota: o leitor não "conecta" na tela (é um teclado), e a DANFE tem um código só. Recolhido
 * logo abaixo do campo, como a ajuda da saída. */
function KeyHelp({ detailsRef, onClose }: { detailsRef: RefObject<HTMLDetailsElement | null>; onClose: () => void }) {
  return (
    <details
      ref={detailsRef}
      onToggle={event => {
        if (!event.currentTarget.open) onClose();
      }}
      className="group rounded-lg border border-slate-200 bg-white"
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3 text-[13px] font-semibold text-slate-700 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">Como bipar a nota</span>
        <ChevronDown size={16} className="shrink-0 text-slate-400 transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <ol className="list-decimal space-y-1.5 border-t border-slate-100 py-3 pr-3 pl-8 text-[13px] leading-5 text-slate-600">
        <li>
          <b>Onde está:</b> o código de barras fica no alto da DANFE, com os {NFE_KEY_LENGTH} números da chave de acesso logo embaixo.
        </li>
        <li>
          <b>Leitor de mão:</b> com o selo verde &ldquo;Pronto para bipar&rdquo;, passe o leitor no código. Ele digita a chave e aperta
          Enter, e a nota é buscada na hora. Com o selo cinza, toque no campo antes.
        </li>
        <li>
          <b>Câmera do celular:</b> toque em &ldquo;Ligar câmera&rdquo; e aponte para o código de barras, na horizontal, dentro da moldura.
          Funciona também no iPhone.
        </li>
        <li>
          <b>Digitar:</b> toque no campo, digite os {NFE_KEY_LENGTH} números (os espaços não importam) e toque em &ldquo;Conferir&rdquo;.
        </li>
        <li>
          <b>Leu errado?</b> A tela confere o último número da chave e avisa na hora. Bipe de novo: a leitura nova substitui a anterior.
        </li>
      </ol>
    </details>
  );
}

/** O que a chave já diz (CNPJ do fornecedor, número, série, mês e UF), enquanto o servidor busca a nota, e a
 * parada do servidor quando ela vem. */
function KeyPreview(props: {
  workId: string;
  nfeKey: NfeKey;
  checking: boolean;
  stop: Stop | null;
  onRetry: () => void;
  onOpenEntries: () => void;
}) {
  const { workId, nfeKey, checking, stop, onRetry, onOpenEntries } = props;
  const ids = useId();
  const view = stop?.reason ? STOP_VIEW[stop.reason] : null;
  const tone = view?.tone ?? 'danger';
  const stopTitle = view?.title ?? (stop?.offline ? 'Sem resposta do servidor' : 'Não deu para conferir a nota');
  return (
    <section aria-labelledby={`${ids}title`} className="panel flex min-w-0 flex-col gap-3 p-4">
      <h3 id={`${ids}title`} className="text-xs font-semibold text-slate-600">
        O que a chave já diz
      </h3>
      <dl className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
        <div className="min-w-0">
          <dt className="text-[13px] text-slate-500">Fornecedor</dt>
          <dd className="font-semibold text-slate-900 tabular-nums">CNPJ {formatCnpj(nfeKey.cnpj)}</dd>
          <dd className="text-[13px] text-slate-500">o nome vem do cadastro do Sienge</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-[13px] text-slate-500">Nota</dt>
          <dd className="font-semibold text-slate-900 tabular-nums">
            NF-e {nfeKey.number} · série {nfeKey.series}
          </dd>
          <dd className="text-[13px] text-slate-500">
            emitida em {monthLabel(nfeKey.yearMonth)}
            {UF_LABEL[nfeKey.uf] ? ` · ${UF_LABEL[nfeKey.uf]}` : ''}
            {nfeKey.emission !== 1 ? ' · em contingência' : ''}
          </dd>
        </div>
      </dl>
      {checking && (
        <p role="status" className="flex items-center gap-2 rounded-lg bg-primary-soft px-3 py-2.5 text-[13.5px] text-primary-ink">
          <LoaderCircle size={16} aria-hidden className="shrink-0 animate-spin" />
          Buscando a nota no Sienge e os pedidos do fornecedor nesta obra…
        </p>
      )}
      {stop && !checking && (
        <div role="alert" className={`callout callout-${tone} flex flex-col gap-2`}>
          <p>
            <strong>{stopTitle}.</strong> {stop.message}
          </p>
          {(stop.retry || stop.reason === 'repetida' || stop.message === STOCK_ENTRY_MESSAGES.notLinked) && (
            <div className="flex flex-wrap items-center gap-2">
              {stop.retry && (
                <button type="button" className="button-ghost min-h-11" onClick={onRetry}>
                  <RefreshCw size={15} aria-hidden />
                  Tentar de novo
                </button>
              )}
              {stop.reason === 'repetida' && (
                <button type="button" className="button-ghost min-h-11" onClick={onOpenEntries}>
                  Ver entradas
                </button>
              )}
              {stop.message === STOCK_ENTRY_MESSAGES.notLinked && (
                <Link className="text-link text-sm" href={workPath(workId, 'configuracoes')}>
                  Abrir Configurações da obra
                </Link>
              )}
            </div>
          )}
          <p className="text-[13px]">
            {stop.retry ? 'A chave fica guardada aqui.' : 'Para outra nota, bipe a chave dela no campo da chave.'}
          </p>
        </div>
      )}
    </section>
  );
}

/** Passo C: o alerta do topo, com quantas linhas não batem e o erro de cada uma. */
function DivergenceAlert({ confront, orders }: { confront: Confront; orders: number[] }) {
  const failing = confront.lines.filter(line => line.issues.length);
  const headline = confront.needsOrder
    ? 'Nenhum pedido marcado. A entrada não pode ser salva.'
    : confront.lines.length === 0
      ? 'O Sienge trouxe a nota sem itens. A entrada não pode ser salva.'
      : `${failing.length === 1 ? '1 item da nota não bate' : `${failing.length} itens da nota não batem`} com ${ordersPhrase(orders)}. A entrada não pode ser salva.`;
  return (
    <div role="alert" className="callout callout-danger flex flex-col gap-2">
      <p className="text-[15px] font-semibold">{headline}</p>
      {confront.needsOrder ? (
        <p>Marque abaixo o pedido de compra que esta nota atende.</p>
      ) : (
        failing.length > 0 && (
          <ol className="list-decimal space-y-1 pl-5">
            {failing.map(line => (
              <li key={line.item.index}>
                <strong>{line.item.description || `Item ${line.item.index} da nota`}:</strong>{' '}
                {line.issues.map(issue => issue.message).join(' ')}
              </li>
            ))}
          </ol>
        )
      )}
    </div>
  );
}

/** A nota como o Sienge a trouxe. */
function NoteCard({ check }: { check: StockEntryCheck }) {
  const { note } = check;
  const ids = useId();
  const field = (label: string, value: string, extra?: string) => (
    <div className="min-w-0">
      <dt className="text-[13px] text-slate-500">{label}</dt>
      <dd className="font-semibold break-words text-slate-900 tabular-nums">{value}</dd>
      {extra && <dd className="text-[13px] text-slate-500 tabular-nums">{extra}</dd>}
    </div>
  );
  return (
    <section aria-labelledby={`${ids}title`} className="panel flex min-w-0 flex-col gap-3 p-4">
      <h3 id={`${ids}title`} className="text-xs font-semibold text-slate-600">
        A nota, lida do Sienge
      </h3>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
        <div className="col-span-2">
          {field(
            'Fornecedor',
            supplierOf(check),
            check.supplier.name || note.supplierName ? `CNPJ ${formatCnpj(check.supplier.cnpj || note.supplierCnpj)}` : undefined,
          )}
        </div>
        {field('Nota', `NF-e ${note.number} · série ${note.series}`)}
        {field('Emitida em', note.issueDate ? formatDate(note.issueDate) : '—')}
        {field('Valor da nota', note.total !== null ? money(note.total) : '—')}
        {field('Itens', quantity(note.items.length))}
        <div className="col-span-2 min-w-0">
          <dt className="text-[13px] text-slate-500">Chave de acesso</dt>
          <dd className="text-[13px] break-all text-slate-700 tabular-nums">{formatNfeKeyGroups(note.key)}</dd>
        </div>
      </dl>
    </section>
  );
}

/** Os pedidos autorizados do fornecedor na obra, com saldo. O citado na nota vem marcado pelo servidor. */
function OrderList(props: { check: StockEntryCheck; selected: number[]; disabled: boolean; onToggle: (orderId: number) => void }) {
  const { check, selected, disabled, onToggle } = props;
  const ids = useId();
  return (
    <section aria-labelledby={`${ids}title`} className="flex min-w-0 flex-col gap-2">
      <h3 id={`${ids}title`} className="text-xs font-semibold text-slate-600">
        Pedidos de compra do fornecedor nesta obra
      </h3>
      <p className="text-[13px] leading-5 text-slate-500">
        Autorizados e com saldo em aberto. Marque o pedido (ou os pedidos) que a nota atende; marcar ou desmarcar confere de novo.
      </p>
      {check.orders.length === 0 ? (
        <p className="callout callout-warning">Nenhum pedido autorizado com saldo em aberto deste fornecedor nesta obra.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {check.orders.map(order => {
            const checked = selected.includes(order.id);
            return (
              <li key={order.id}>
                <label
                  className={`flex min-h-11 items-start gap-3 rounded-xl border bg-white px-3.5 py-3 ${
                    checked ? 'border-primary ring-2 ring-primary-ring' : 'border-slate-200'
                  } ${disabled ? 'cursor-not-allowed opacity-70' : 'cursor-pointer hover:border-brand-300'}`}
                >
                  <input
                    type="checkbox"
                    className="mt-0.5 h-5 w-5 shrink-0 accent-primary"
                    checked={checked}
                    disabled={disabled}
                    onChange={() => onToggle(order.id)}
                  />
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="font-semibold text-slate-900 tabular-nums">
                      PP {order.id}
                      {order.date ? ` · pedido de ${formatDate(order.date)}` : ''}
                    </span>
                    <span className="text-[13px] text-slate-500 tabular-nums">
                      {PURCHASE_ORDER_STATUS_LABEL[order.status] ?? order.status} · {money(order.totalAmount)}
                      {order.buyer ? ` · comprador ${order.buyer}` : ''}
                    </span>
                    {order.cited && <span className="badge-muted mt-1 self-start">Citado na nota</span>}
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** Colunas do confronto na grade larga, no desenho da tela de entrada do Sienge: a nota (descrição, Qtd., Un.,
 * Valor), a entrega do pedido (insumo, Qtd. pendente, Qtd. atendida, Un. de movimento, valor un. nota / pedido) e
 * a situação. A grade só liga quando o painel (`@container`) tem 72rem (a tela vai até 80rem), não pelo tamanho da janela (a tela tem o
 * menu lateral). Abaixo disso cada linha vira um cartão com o mesmo HTML: os blocos da nota e do pedido viram
 * `contents` na grade, o cabeçalho visual some e cada valor leva o rótulo (visível no cartão, só para o leitor
 * de tela na grade). */
const CONFRONT_GRID =
  '@6xl:grid @6xl:grid-cols-[minmax(0,1.4fr)_3.5rem_2.5rem_5.25rem_minmax(0,1.6fr)_4.75rem_6rem_minmax(11.5rem,1.2fr)_5.5rem_5.75rem] @6xl:items-start @6xl:gap-x-2.5';
/** A primeira coluna do pedido abre o grupo com um fio à esquerda, na linha e no cabeçalho. */
const ORDER_START = '@6xl:self-stretch @6xl:border-l @6xl:border-slate-200 @6xl:pl-3';
/** O nome do grupo (Nota fiscal, Pedido de compra) no cartão; na grade larga, o cabeçalho visual diz. */
const GROUP_LABEL = 'text-[11px] font-bold tracking-[0.08em] text-slate-500 uppercase @6xl:sr-only';
const CELL_LABEL = 'block text-xs font-semibold text-slate-500 @6xl:sr-only';
/** As duas listas da linha: 44 px de altura (toque fácil), um pouco mais justas na grade larga. */
const LINE_SELECT = 'field h-11 font-normal @6xl:px-2 @6xl:text-[13px]';

/** Um valor da linha, com o rótulo em cima no cartão (na grade larga, só para o leitor de tela). */
function Cell({ label, className = '', children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <div className={`flex min-w-0 flex-col gap-0.5 text-sm tabular-nums ${className}`}>
      <span className={CELL_LABEL}>{label}</span>
      {children}
    </div>
  );
}

/** Um par de valores do pé do confronto, nota em cima e pedido embaixo. `flagged` só reforça: a diferença está
 * escrita no selo ao lado. */
function Compare(props: { label: string; nfe: string; order: string; flagged?: boolean }) {
  const { label, nfe, order, flagged = false } = props;
  return (
    <div className="flex items-baseline justify-between gap-3 text-sm tabular-nums @3xl:block @3xl:text-right">
      <span className="text-xs font-semibold text-slate-500 @3xl:block">
        {label} <span className="font-normal">(nota / pedido)</span>
      </span>
      <span className="text-right">
        <span className={`block font-semibold ${flagged ? 'text-rose-700' : 'text-slate-900'}`}>
          <span className="sr-only">nota: </span>
          {nfe}
        </span>
        <span className="block text-[13px] text-slate-500">
          <span className="sr-only">pedido: </span>
          {order}
        </span>
      </span>
    </div>
  );
}

function ConfrontTable(props: {
  check: StockEntryCheck;
  choices: EntryPairChoice[];
  disabled: boolean;
  onChoosePair: (nfeIndex: number, value: string) => void;
  onChooseUnit: (nfeIndex: number, symbol: string) => void;
}) {
  const { check, choices, disabled, onChoosePair, onChooseUnit } = props;
  const ids = useId();
  const { confront } = check;
  const groups = groupOrderItems(check.orderItems);
  const nfeTotal = roundMoney(confront.lines.reduce((sum, line) => sum + line.totalNet, 0));
  const nfeFreight = roundMoney(confront.lines.reduce((sum, line) => sum + line.item.freight, 0));
  // O frete do pedido vai pela quantidade na unidade do pedido (a mesma conta do total, em `confrontEntry`).
  const orderFreight = roundMoney(
    confront.lines.reduce(
      (sum, line) => sum + (line.orderItem ? (line.conversion?.quantity ?? line.item.quantity) * line.orderItem.freightUnitPrice : 0),
      0,
    ),
  );
  const diff = roundMoney(nfeTotal - confront.totals.order);
  // Entregas dos pedidos marcados com pendente que nenhuma linha da nota usa: continuam pendentes no pedido.
  const paired = new Set(confront.lines.flatMap(line => (line.orderItem ? [orderItemKey(line.orderItem)] : [])));
  const unattended = check.orderItems.filter(item => item.open > 0 && !paired.has(orderItemKey(item)));
  return (
    <section aria-labelledby={`${ids}title`} className="panel @container min-w-0">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 px-4 py-3">
        <h3 id={`${ids}title`} className="text-[15px] font-semibold text-slate-900">
          Confronto por insumo · {quantity(confront.lines.length)} {confront.lines.length === 1 ? 'item' : 'itens'} da nota
        </h3>
        <span className="text-[13px] text-slate-500">A nota e a entrega do pedido lado a lado; as contas na unidade do pedido</span>
      </div>
      <div aria-hidden className={`hidden px-4 pt-2.5 pb-2 text-xs font-semibold text-slate-500 ${CONFRONT_GRID}`}>
        <span className="col-span-4 pb-1.5 text-slate-700">
          <span className="text-[11px] font-bold tracking-[0.08em] uppercase">Nota fiscal</span> · o que o fornecedor escreveu
        </span>
        <span className={`col-span-5 pb-1.5 text-slate-700 ${ORDER_START}`}>
          <span className="text-[11px] font-bold tracking-[0.08em] uppercase">Pedido de compra</span> · entrega ligada
        </span>
        <span />
        <span>Descrição</span>
        <span className="text-right">Qtd.</span>
        <span>Un.</span>
        <span className="text-right">Valor</span>
        <span className={ORDER_START}>Insumo do pedido</span>
        <span className="text-right">Qtd. pendente</span>
        <span className="text-right">Qtd. atendida</span>
        <span>Un. de movimento</span>
        <span className="text-right">
          Valor un.
          <br />
          nota / pedido
        </span>
        <span>Situação</span>
      </div>
      <ul>
        {confront.lines.map(line => {
          const choice = choices.find(entry => entry.nfeIndex === line.item.index);
          // A escolha da tela aparece na hora; a conferência refeita confirma (ou descarta o que não cabe).
          const pairValue = choice && choice.orderItem !== undefined ? (choice.orderItem ?? '') : (line.pair.orderItem ?? '');
          return (
            <ConfrontRow
              key={line.item.index}
              line={line}
              groups={groups}
              pairValue={pairValue}
              unitValue={choice?.unit ?? null}
              disabled={disabled}
              onChoosePair={next => onChoosePair(line.item.index, next)}
              onChooseUnit={symbol => onChooseUnit(line.item.index, symbol)}
            />
          );
        })}
      </ul>
      {confront.lines.length > 0 && (
        <div
          className={`flex flex-col gap-2 border-t border-slate-200 bg-slate-50 px-4 py-3 @3xl:flex-row @3xl:items-start @3xl:gap-x-10 ${
            unattended.length ? '' : 'rounded-b-2xl'
          }`}
        >
          <p className="text-sm font-semibold text-slate-900 @3xl:mr-auto">Frete e total da nota</p>
          <Compare
            label="Frete"
            nfe={money(nfeFreight)}
            order={money(orderFreight)}
            flagged={Math.abs(nfeFreight - orderFreight) > TOTAL_TOLERANCE + 1e-9}
          />
          <Compare
            label="Total dos itens"
            nfe={money(nfeTotal)}
            order={money(confront.totals.order)}
            flagged={Math.abs(diff) > TOTAL_TOLERANCE + 1e-9}
          />
          <div className="@3xl:min-w-[7.5rem] @3xl:text-right">
            {confront.ok ? (
              <span className={BADGE_TONE.good}>
                <Check size={12} aria-hidden className="mr-1" />
                Bateu
              </span>
            ) : Math.abs(diff) > TOTAL_TOLERANCE + 1e-9 ? (
              <span className={BADGE_TONE.danger}>
                {money(Math.abs(diff))} a {diff > 0 ? 'mais' : 'menos'} na nota
              </span>
            ) : (
              <span className={BADGE_TONE.neutral}>Totais iguais</span>
            )}
          </div>
        </div>
      )}
      {unattended.length > 0 && (
        <div className="rounded-b-2xl border-t border-slate-200 px-4 py-3">
          <h4 className="text-[13px] font-semibold text-slate-700">Entregas dos pedidos que esta nota não atende</h4>
          <ul className="mt-1.5 flex flex-col gap-1 text-[13px] leading-5 text-slate-600">
            {unattended.map(item => (
              <li key={orderItemKey(item)} className="break-words tabular-nums">
                {groups.length > 1 ? `PP ${item.purchaseOrderId} · ` : ''}item {item.itemNumber} · {item.description} ·{' '}
                {`${quantity(item.open)} ${item.unit}`.trim()} pendentes · {unitMoney(item.netPrice)}
                {item.unit ? `/${item.unit}` : ''} · <span className="text-slate-500">continua pendente no pedido</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

interface OrderGroup {
  id: number;
  items: PurchaseOrderItem[];
}
const groupOrderItems = (items: readonly PurchaseOrderItem[]): OrderGroup[] => {
  const groups = new Map<number, PurchaseOrderItem[]>();
  for (const item of items) groups.set(item.purchaseOrderId, [...(groups.get(item.purchaseOrderId) ?? []), item]);
  return [...groups.entries()].map(([id, list]) => ({ id, items: list }));
};

/** Uma linha do confronto: a nota à esquerda (em cima, no cartão) e a entrega do pedido ligada à direita, na
 * unidade do pedido. As cores só reforçam: o erro está escrito na situação. */
function ConfrontRow(props: {
  line: ConfrontLine;
  groups: OrderGroup[];
  /** O item do pedido na lista (`orderItemKey`; vazio é "sem par"), já com a escolha da tela. */
  pairValue: string;
  /** A unidade escolhida na tela para esta linha, se houver. */
  unitValue: string | null;
  disabled: boolean;
  onChoosePair: (value: string) => void;
  onChooseUnit: (symbol: string) => void;
}) {
  const { line, groups, pairValue, unitValue, disabled, onChoosePair, onChooseUnit } = props;
  const { item, orderItem, conversion, issues } = line;
  const kinds = new Set(issues.map(issue => issue.kind));
  const bad = issues.length > 0;
  const name = item.description || `Item ${item.index} da nota`;
  const meta = [`item ${item.index}`, item.code ? `cód. ${item.code}` : '', item.ncm ? `NCM ${item.ncm}` : ''].filter(Boolean).join(' · ');
  const orderUnit = orderItem?.unit ?? '';
  const amount = (value: number, unit: string) => `${quantity(value)} ${unit}`.trim();
  // A conta da quantidade atendida: a razão da unidade de movimento e, quando a nota escreve outra unidade, qual.
  const math = conversion
    ? [
        Math.abs(conversion.ratio - 1) > 1e-9 ? `${quantity(item.quantity)} ${conversion.unit} × ${quantity(conversion.ratio)}` : '',
        sameUnit(item.unit, conversion.unit) ? '' : item.unit.trim() ? `a nota diz ${item.unit}` : 'a nota não diz a unidade',
      ]
        .filter(Boolean)
        .join(' · ')
    : '';
  const pairNote = orderItem
    ? [`insumo ${orderItem.resourceCode || orderItem.resourceId}`, line.pair.origin ? `Par ${PAIR_ORIGIN_LABEL[line.pair.origin]}` : '']
        .filter(Boolean)
        .join(' · ')
    : 'Sem par: escolha o item do pedido ou avise o Suprimentos';
  // O item do pedido acabou de ser trocado na tela: as unidades da linha ainda são do item anterior.
  const pairChanging = pairValue !== (line.pair.orderItem ?? '');
  return (
    <li className={`flex flex-col gap-3 border-t border-slate-100 px-4 py-3.5 ${CONFRONT_GRID} ${bad ? 'bg-danger-soft/50' : ''}`}>
      <div className="flex flex-col gap-3 @3xl:grid @3xl:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)] @6xl:contents">
        <div className="flex min-w-0 flex-col gap-2 rounded-xl border border-slate-200 bg-white p-3 @6xl:contents">
          <p className={GROUP_LABEL}>Nota fiscal</p>
          <div className="min-w-0">
            <p className="text-sm leading-5 font-semibold break-words text-slate-900">{name}</p>
            <p className="text-xs text-slate-500 tabular-nums">{meta}</p>
          </div>
          <div className="grid grid-cols-3 gap-2 @6xl:contents">
            <Cell label="Qtd." className="@6xl:text-right">
              <span className="font-semibold text-slate-900">{quantity(item.quantity)}</span>
            </Cell>
            <Cell label="Un.">
              <span className="font-semibold break-words text-slate-900">{item.unit || '—'}</span>
            </Cell>
            <Cell label="Valor" className="@6xl:text-right">
              <span className="font-semibold text-slate-900">{unitMoney(line.unitNet)}</span>
              <span className={`text-xs ${kinds.has('total') ? 'font-semibold text-rose-700' : 'text-slate-500'}`}>
                total {money(line.totalNet)}
              </span>
            </Cell>
          </div>
        </div>

        <div className="flex min-w-0 flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3 @6xl:contents">
          <p className={GROUP_LABEL}>Pedido de compra</p>
          <div className={`min-w-0 ${ORDER_START}`}>
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-500">
              <span className="@6xl:sr-only">Insumo do pedido</span>
              <select
                value={pairValue}
                disabled={disabled}
                aria-label={`Insumo do pedido para ${name}`}
                onChange={event => onChoosePair(event.target.value)}
                className={LINE_SELECT}
              >
                <option value="">Sem par no pedido</option>
                {groups.map(group => (
                  <optgroup key={group.id} label={`PP ${group.id}`}>
                    {group.items.map(option => (
                      <option key={orderItemKey(option)} value={orderItemKey(option)}>
                        {`Item ${option.itemNumber} · ${option.description} · ${option.unit} · pendente ${quantity(option.open)}`}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </label>
            <p className="mt-1 text-xs text-slate-500 tabular-nums">{pairNote}</p>
          </div>
          <div className="grid grid-cols-2 gap-2 @6xl:contents">
            <Cell label="Qtd. pendente" className="@6xl:text-right">
              <span className="text-slate-700">{orderItem && line.open !== null ? amount(line.open, orderUnit) : '—'}</span>
            </Cell>
            <Cell label="Qtd. atendida" className="@6xl:text-right">
              <span className={`font-bold ${kinds.has('quantidade') || kinds.has('unidade') ? 'text-rose-700' : 'text-slate-900'}`}>
                {conversion ? amount(conversion.quantity, orderUnit) : '—'}
              </span>
              {math && <span className="text-xs text-slate-500">{math}</span>}
            </Cell>
          </div>
          <UnitCell line={line} name={name} value={unitValue} disabled={disabled || pairChanging} onChoose={onChooseUnit} />
          <Cell label={`Valor un. nota / pedido${orderUnit ? ` (por ${orderUnit})` : ''}`} className="@6xl:text-right">
            <span className={`font-semibold ${kinds.has('unitario') ? 'text-rose-700' : 'text-slate-900'}`}>
              <span className="text-xs font-normal text-slate-500 @6xl:sr-only">nota </span>
              {conversion ? unitMoney(conversion.unitNet) : '—'}
            </span>
            <span className="text-[13px] text-slate-500">
              <span className="text-xs @6xl:sr-only">pedido </span>
              {orderItem ? unitMoney(orderItem.netPrice) : '—'}
            </span>
          </Cell>
        </div>
      </div>

      <div className="min-w-0">
        <span className="sr-only">Situação: </span>
        {bad ? (
          <span className={BADGE_TONE.danger}>Não bateu</span>
        ) : (
          <span className={BADGE_TONE.good}>
            <Check size={12} aria-hidden className="mr-1" />
            Bateu
          </span>
        )}
      </div>
      {bad && (
        <ul className="flex flex-col gap-1 text-[13px] leading-5 text-rose-800 @6xl:col-span-full">
          {issues.map((issue, at) => (
            <li key={at} className="flex gap-1.5">
              <span aria-hidden className="font-bold">
                ✕
              </span>
              <span>{issue.message}</span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

/** A coluna "Un. de movimento": as unidades do insumo no cadastro do Sienge, com o fator ("pct · 1 pct = 8 rol"),
 * e de onde veio a da linha. Uma só: o texto, sem lista. Cadastro não lido: a unidade do pedido, dito. Sem par, ou
 * com a unidade travando a linha (a situação diz por quê): traço. */
function UnitCell(props: {
  line: ConfrontLine;
  name: string;
  value: string | null;
  disabled: boolean;
  onChoose: (symbol: string) => void;
}) {
  const { line, name, value, disabled, onChoose } = props;
  const { orderItem, conversion } = line;
  const label = 'Un. de movimento';
  const dash = (
    <Cell label={label}>
      <span className="text-slate-400">—</span>
    </Cell>
  );
  if (!orderItem) return dash;
  const { options, read } = entryUnitOptions(orderItem);
  if (!read)
    return (
      <Cell label={label}>
        <span className="font-semibold text-slate-900">{orderItem.unit || '—'}</span>
        <span className="text-xs text-slate-500">unidade do pedido (cadastro do Sienge não lido)</span>
      </Cell>
    );
  if (!conversion || !options.length) return dash;
  const optionLabel = (unit: UnitOfMovement) => `${unit.symbol} · ${unitFactorLabel(unit, orderItem.units)}`;
  const origin = <span className="mt-1 block text-xs text-slate-500">{UNIT_ORIGIN_LABEL[conversion.origin]}</span>;
  if (options.length === 1)
    return (
      <div className="min-w-0">
        <span className={CELL_LABEL}>{label}</span>
        <span className="flex min-h-11 items-center text-sm font-semibold text-slate-900 @6xl:text-[13px]">
          {optionLabel(options[0].unit)}
        </span>
        {origin}
      </div>
    );
  const find = (symbol: string | null) =>
    symbol ? options.find(option => sameUnitSymbol(option.unit.symbol, symbol))?.unit.symbol : undefined;
  const selected = find(value) ?? find(conversion.unit) ?? options[0].unit.symbol;
  return (
    <div className="min-w-0">
      <label className="flex flex-col gap-1 text-xs font-semibold text-slate-500">
        <span className="@6xl:sr-only">{label}</span>
        <select
          value={selected}
          disabled={disabled}
          aria-label={`Unidade de movimento de ${name}`}
          onChange={event => onChoose(event.target.value)}
          className={LINE_SELECT}
        >
          {options.map(option => (
            <option key={option.unit.symbol} value={option.unit.symbol}>
              {optionLabel(option.unit)}
            </option>
          ))}
        </select>
      </label>
      {origin}
    </div>
  );
}

/** O pé da conferência: "Tudo bateu" ou "Avisar o Suprimentos" à esquerda; "Salvar entrada", a confirmação e
 * o envio sem confirmação à direita. */
function EntryActions(props: {
  ids: string;
  check: StockEntryCheck;
  /** A conferência está refazendo, ou a última falhou: o confronto da tela não vale para salvar nem avisar. */
  stale: boolean;
  locked: boolean;
  notifying: boolean;
  notice: StockEntryNoticeResponse | null;
  noticeError: string | null;
  confirming: boolean;
  launching: boolean;
  launchError: { message: string; final: boolean } | null;
  uncertain: string | null;
  saveButton: RefObject<HTMLButtonElement | null>;
  confirmButton: RefObject<HTMLButtonElement | null>;
  onNotify: () => void;
  onSave: () => void;
  onConfirm: () => void;
  onCancel: () => void;
  onAskAgain: () => void;
  onOpenEntries: () => void;
}) {
  const { ids, check, stale, locked, notifying, notice, noticeError, confirming, launching, launchError, uncertain } = props;
  const { saveButton, confirmButton, onNotify, onSave, onConfirm, onCancel, onAskAgain, onOpenEntries } = props;
  const { confront } = check;
  const ok = confront.ok;
  const orders = selectedOrdersOf(check);
  const count = confront.lines.length;
  const canNotify = !ok && orders.length > 0 && !stale && !locked && !notifying && notice === null;
  const canSave = ok && check.canLaunch && !stale && !locked && !launchError?.final;
  const saveHint = launching
    ? 'Lançando no Sienge… Não feche nem recarregue esta tela.'
    : !ok
      ? 'Nada foi enviado ao Sienge. Os insumos só entram no estoque quando a nota bater com o pedido.'
      : !check.canLaunch
        ? check.launchBlocked
          ? 'O lançamento está indisponível: veja o motivo abaixo.'
          : 'O lançamento no Sienge não está disponível agora.'
        : stale
          ? 'Espere a conferência terminar antes de salvar.'
          : launchError?.final
            ? 'Esta nota não pode ser salva: veja o motivo abaixo.'
            : `Lança a nota de compra no Sienge, ligada ${orders.length > 1 ? 'aos' : 'ao'} ${ordersList(orders)}, e ${count === 1 ? 'o insumo entra' : `os ${quantity(count)} insumos entram`} no estoque. Parcelas, vencimento e boleto ficam para o financeiro, no Sienge.`;

  const onConfirmKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    onCancel();
  };

  return (
    <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
      <div className="flex min-w-0 flex-col gap-2">
        {ok ? (
          <p role="status" className="callout callout-success">
            <strong>Tudo bateu</strong> com {ordersPhrase(orders)}: {insumos(count)}, com quantidade, custo unitário, custo total e frete
            iguais aos do pedido.
          </p>
        ) : (
          <>
            <button type="button" className={NOTIFY_CLASS} disabled={!canNotify} aria-describedby={`${ids}notify`} onClick={onNotify}>
              {notifying ? <LoaderCircle size={18} aria-hidden className="animate-spin" /> : <Send size={18} aria-hidden />}
              {notifying ? 'Avisando o Suprimentos…' : notice ? 'Aviso enviado' : 'Avisar o Suprimentos'}
            </button>
            <p id={`${ids}notify`} className="text-[13px] leading-5 text-slate-500">
              {orders.length === 0
                ? 'Marque o pedido de compra para avisar o Suprimentos.'
                : 'Manda e-mail ao Suprimentos e ao engenheiro da obra com a nota, o pedido e as diferenças. A entrada fica como “Divergente” em “Entradas”, e a nota pode ser bipada de novo depois de corrigida.'}
            </p>
            {noticeError && (
              <p role="alert" className="callout callout-danger">
                {noticeError}
              </p>
            )}
            {notice && <NoticeResult notice={notice} />}
          </>
        )}
      </div>

      <div className="flex min-w-0 flex-col gap-2">
        {uncertain ? (
          <div role="alert" className="callout callout-danger flex flex-col gap-3">
            <p>
              <strong>Confira antes de qualquer nova tentativa.</strong> {uncertain}
            </p>
            <p className="text-[13px]">
              Em “Entradas” a nota aparece como lançada, lançando ou com falha. “Consultar este envio” pergunta ao servidor pelo mesmo
              envio: se a nota já foi lançada, ele só devolve o resultado, sem lançar de novo.
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="button-secondary min-h-11" disabled={launching} onClick={onAskAgain}>
                {launching ? <LoaderCircle size={15} aria-hidden className="animate-spin" /> : <RefreshCw size={15} aria-hidden />}
                {launching ? 'Consultando…' : 'Consultar este envio'}
              </button>
              <button type="button" className="button-ghost min-h-11" disabled={launching} onClick={onOpenEntries}>
                Ver entradas
              </button>
            </div>
          </div>
        ) : confirming ? (
          <div
            role="group"
            aria-labelledby={`${ids}confirm`}
            onKeyDown={onConfirmKey}
            className="callout callout-warning flex flex-col gap-3"
          >
            <p id={`${ids}confirm`} className="text-[15px] font-semibold">
              Lançar a nota nº {check.note.number} no Sienge? O Obra 360 não desfaz este lançamento.
            </p>
            <p className="text-[13px]">
              Vai a nota de compra ligada {orders.length > 1 ? 'aos' : 'ao'} {ordersList(orders)}, com {insumos(count)}. Para corrigir
              depois, só no Sienge.
            </p>
            <div className="flex flex-wrap gap-2">
              <button ref={confirmButton} type="button" className={`${SAVE_CLASS} sm:w-auto`} onClick={onConfirm}>
                Lançar no Sienge
              </button>
              <button type="button" className="button-ghost min-h-[52px]" onClick={onCancel}>
                Voltar e conferir
              </button>
            </div>
          </div>
        ) : (
          <>
            <button
              ref={saveButton}
              type="button"
              className={`${SAVE_CLASS} inline-flex items-center justify-center gap-2`}
              disabled={!canSave}
              aria-describedby={`${ids}save`}
              onClick={onSave}
            >
              {launching && <LoaderCircle size={18} aria-hidden className="animate-spin" />}
              {launching ? 'Lançando no Sienge…' : ok ? 'Salvar entrada' : 'Salvar entrada (travado)'}
            </button>
            <p id={`${ids}save`} role={launching ? 'status' : undefined} className="text-[13px] leading-5 text-slate-500">
              {saveHint}
            </p>
            {check.launchBlocked && (
              <p role="status" className="callout callout-warning">
                {check.launchBlocked}
              </p>
            )}
            {launchError && (
              <p role="alert" className="callout callout-danger">
                {launchError.message}
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/** O resultado de "Avisar o Suprimentos". Sem ninguém marcado, a divergência fica registrada mesmo assim. */
function NoticeResult({ notice }: { notice: StockEntryNoticeResponse }) {
  if (notice.recipients === 0)
    return (
      <p role="status" className="callout callout-warning">
        A divergência ficou registrada em “Entradas”, mas ninguém recebeu e-mail: nenhuma pessoa está marcada em “Aviso de divergência de
        nota” (Configurações → Acessos). Peça a um administrador para marcar o Suprimentos e o engenheiro da obra, e avise por outro meio.
      </p>
    );
  if (notice.notified === 0)
    return (
      <p role="status" className="callout callout-warning">
        A divergência ficou registrada em “Entradas”, mas o e-mail não entrou na fila. Avise o Suprimentos por outro meio.
      </p>
    );
  return (
    <p role="status" className="callout callout-success">
      Aviso enviado a {notice.notified === 1 ? '1 pessoa' : `${quantity(notice.notified)} pessoas`}. A divergência ficou registrada em
      “Entradas”.
    </p>
  );
}

/** Passo D: lançada (verde, com o que entrou no estoque), falha (âmbar) ou recusada (rosa).
 *
 * Desde 11/12/2026 a lançada distingue o insumo que o Sienge deixou FORA do estoque (`moved: false`): a nota e a baixa
 * do pedido valem, mas a posição não muda, porque o Sienge decide por insumo se movimenta estoque. No primeiro
 * lançamento real a tela dizia "+10 un" com saldo 0; agora diz "Não entrou" e explica (`STOCK_ENTRY_MESSAGES.unmoved`).
 * `moved: null` (a leitura dos itens da nota falhou) mostra como antes. */
function ResultPanel({ result, check, actorName }: { result: StockEntryLaunchResponse; check: StockEntryCheck; actorName: string }) {
  const ids = useId();
  if (result.status === 'failed')
    return (
      <div role="alert" className="callout callout-warning flex flex-col gap-1.5">
        <p className="text-[15px] font-semibold">
          Falha no lançamento
          {result.invoiceSequential ? `: a nota de compra ${result.invoiceSequential} ficou no Sienge sem os itens` : ''}
        </p>
        <p>{result.message}</p>
      </div>
    );
  if (result.status === 'refused')
    return (
      <div role="alert" className="callout callout-danger flex flex-col gap-1.5">
        <p className="text-[15px] font-semibold">O Sienge não lançou a nota</p>
        <p>{result.message}</p>
      </div>
    );
  const count = result.stock.length || check.confront.lines.length;
  const unmoved = result.stock.filter(line => line.moved === false);
  const entered =
    unmoved.length === 0
      ? count === 1
        ? 'O insumo entrou no estoque.'
        : `Os ${quantity(count)} insumos entraram no estoque.`
      : unmoved.length >= count
        ? count === 1
          ? 'O insumo não entrou no estoque do Sienge.'
          : 'Nenhum dos insumos entrou no estoque do Sienge.'
        : `${quantity(count - unmoved.length)} de ${quantity(count)} insumos entraram no estoque.`;
  const when = result.duplicate ? `em ${formatTimestamp(result.launchedAt)}` : `às ${stockTime(result.launchedAt)}`;
  return (
    <>
      <div role="status" className="callout callout-success flex flex-col gap-2">
        <p className="text-[15px] font-semibold">
          {result.duplicate
            ? `Esta nota já tinha sido lançada no Sienge por este mesmo envio, ${when}: nada foi lançado de novo.`
            : `Nota lançada no Sienge ${when}.`}{' '}
          {entered}
        </p>
        <dl className="grid gap-x-4 gap-y-1 text-[13.5px] sm:grid-cols-2">
          <div>
            <dt className="inline">Nota de compra no Sienge: </dt>
            <dd className="inline font-semibold tabular-nums">{result.invoiceSequential ?? 'número não informado'}</dd>
          </div>
          <div>
            <dt className="inline">{result.purchaseOrderIds.length > 1 ? 'Pedidos' : 'Pedido'}: </dt>
            <dd className="inline font-semibold tabular-nums">{ordersList(result.purchaseOrderIds)}</dd>
          </div>
          {actorName && (
            <div>
              <dt className="inline">Lançada por: </dt>
              <dd className="inline font-semibold">{actorName}</dd>
            </div>
          )}
          <div>
            <dt className="inline">Valor: </dt>
            <dd className="inline font-semibold tabular-nums">{money(result.total)}</dd>
          </div>
        </dl>
        <p className="text-[13px]">Falta o financeiro, no Sienge: parcelas, vencimento, boleto e título.</p>
      </div>

      {unmoved.length > 0 && (
        <div role="status" className="callout callout-warning flex flex-col gap-1.5">
          <p className="text-[15px] font-semibold">{unmoved.length === 1 ? 'Insumo fora do estoque' : 'Insumos fora do estoque'}</p>
          <p>{STOCK_ENTRY_MESSAGES.unmoved(unmoved.length)}</p>
          <ul className="list-disc pl-5 text-[13.5px]">
            {unmoved.map(line => (
              <li key={line.resourceId}>
                {line.description} <span className="text-slate-600 tabular-nums">(insumo {line.resourceId})</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {result.stockError && (
        <p role="status" className="callout callout-warning">
          A nota entrou no Sienge, mas a posição não pôde ser relida agora: {result.stockError} Confira a posição em alguns minutos.
        </p>
      )}

      {result.stock.length > 0 && (
        <section aria-labelledby={`${ids}stock`} className="panel min-w-0">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 px-4 py-3">
            <h3 id={`${ids}stock`} className="text-[15px] font-semibold text-slate-900">
              O que entrou no estoque
            </h3>
            <span className="text-[13px] text-slate-500">Posição relida do Sienge logo depois do lançamento</span>
          </div>
          {/* Celular: um cartão por insumo, com o saldo de agora à vista (na tabela rolada ele ficava fora da tela). */}
          <ul className="md:hidden">
            {result.stock.map(line => (
              <li key={line.resourceId} className="flex flex-col gap-1.5 border-t border-slate-100 px-4 py-3 first:border-t-0">
                <p className="text-sm leading-5 font-semibold text-slate-900">
                  {line.description}
                  <span className="block text-xs font-normal text-slate-500 tabular-nums">insumo {line.resourceId}</span>
                </p>
                <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-[13px] tabular-nums">
                  <dt className="text-slate-500">Entrou</dt>
                  <EnteredCell line={line} as="dd" className="text-right" />
                  <dt className="text-slate-500">Custo unitário</dt>
                  <dd className="text-right text-slate-700">{money(line.unitNet)}</dd>
                  <dt className="text-slate-500">Saldo antes</dt>
                  <dd className="text-right text-slate-700">{line.before === null ? '—' : `${quantity(line.before)} ${line.unit}`}</dd>
                  <dt className="text-slate-500">Saldo agora</dt>
                  <dd className="text-right font-semibold text-slate-900">
                    {line.after === null ? '—' : `${quantity(line.after)} ${line.unit}`}
                  </dd>
                </dl>
              </li>
            ))}
          </ul>
          <div className="hidden overflow-x-auto md:block">
            <table className="data-table min-w-[640px]">
              <thead>
                <tr>
                  <th scope="col">Insumo</th>
                  <th scope="col" className="text-right">
                    Entrou
                  </th>
                  <th scope="col" className="text-right">
                    Custo unitário
                  </th>
                  <th scope="col" className="text-right">
                    Saldo antes
                  </th>
                  <th scope="col" className="text-right">
                    Saldo agora
                  </th>
                </tr>
              </thead>
              <tbody>
                {result.stock.map(line => (
                  <tr key={line.resourceId}>
                    <th scope="row">
                      {line.description}
                      <span className="block text-xs font-normal text-slate-500 tabular-nums">insumo {line.resourceId}</span>
                    </th>
                    <EnteredCell line={line} as="td" className="text-right whitespace-nowrap" />
                    <td className="text-right whitespace-nowrap tabular-nums">{money(line.unitNet)}</td>
                    <td className="text-right whitespace-nowrap tabular-nums">
                      {line.before === null ? '—' : `${quantity(line.before)} ${line.unit}`}
                    </td>
                    <td className="text-right font-semibold whitespace-nowrap text-slate-900 tabular-nums">
                      {line.after === null ? '—' : `${quantity(line.after)} ${line.unit}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}

/** A célula "Entrou" da tela D: a quantidade em verde; o insumo que o Sienge deixou fora do estoque (11/12/2026) diz
 * "Não entrou" em âmbar, com a quantidade que a nota baixou do pedido embaixo. */
function EnteredCell({ line, as: Tag, className }: { line: StockEntryStockLine; as: 'td' | 'dd'; className: string }) {
  const amount = `${quantity(line.entered)} ${line.unit}`;
  if (line.moved === false)
    return (
      <Tag className={`${className} tabular-nums`}>
        <span className="font-bold text-amber-800">Não entrou</span>
        <span className="block text-xs font-normal text-slate-500">{amount} baixados do pedido</span>
      </Tag>
    );
  return <Tag className={`${className} font-bold text-emerald-700 tabular-nums`}>+{amount}</Tag>;
}
