'use client';
import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ArrowLeft, Minus, Plus, Search } from 'lucide-react';
import {
  cleanStockCode,
  cleanStockText,
  formatStockMoney,
  formatStockQuantity,
  STOCK_LIMITS,
  STOCK_READ_ONLY_MESSAGE,
  STOCK_UNITS,
  stockKey,
  stockLedgerOf,
  type StockCode,
  type StockItem,
} from '@/domain/stock';
import { useConfirm } from '@/modules/layout/confirm';
import { useToast } from '@/modules/layout/toast';
import { findStockCode, searchStockItems, type StockExecute, type StockView } from './api';
import { CameraScanner } from './camera-scanner';
import {
  addScan,
  buildScanCommand,
  classifyScanText,
  emptyScanBatch,
  removeScanLine,
  scanCodeLabel,
  scanKindLoss,
  scanLineProblem,
  scanOverdraw,
  scanQuantity,
  scanTotalValue,
  setScanKind,
  setScanPrice,
  setScanQuantity,
  stepScanQuantity,
  type ScanBatch,
  type ScanKind,
} from './scan-model';

/** DESLIGADA desde a correção de rumo de 30/11/2026 (`STOCK_SCAN_ENABLED`, em `domain/stock.ts`): a
 * posição do estoque vem só do Sienge, e a casca da aba não abre esta tela. O código fica no lugar para ser
 * religado na próxima etapa, quando "Registrar" passar a gravar no Sienge: a saída bipada vira movimento de
 * consumo, com a apropriação escolhida à mão, e a entrada bipada vira conferência do recebimento (no Sienge
 * a entrada nasce da nota fiscal).
 *
 * Tela de bipar da aba 2.5, Estoque (30/11/2026). Uma tela só para o celular (câmera) e para o computador
 * com leitor de mão: o leitor é um teclado, digita o código no campo "Código ou nome do insumo" e aperta
 * Enter. Cada leitura soma 1 na linha do insumo; o lote só vai para o servidor no "Registrar".
 *
 * Foco: o campo recebe o foco ao abrir e depois de cada ação da tela (botões, registrar, fechar um quadro),
 * e qualquer tecla digitada fora de um campo vai para ele. Nada tira o foco de quem está digitando
 * quantidade, preço ou outro campo. No celular o foco automático vem com o teclado virtual desligado
 * (`inputmode="none"`); o teclado abre quando a pessoa toca no campo. */

const messageOf = (error: unknown) => (error instanceof Error ? error.message : 'Falha na comunicação com o servidor.');
const countLabel = (count: number) => (count === 1 ? '1 insumo' : `${count} insumos`);
const KIND_NOUN: Record<ScanKind, string> = { in: 'entrada', out: 'saída' };
const OTHER_UNIT = '__outra__';
const SEARCH_MIN = 2;

/** Um quadro aberto por cima da lista: código sem cadastro (`code`) ou insumo novo sem código (`code` nulo). */
interface Pending {
  code: string | null;
  name: string;
}
interface Matches {
  query: string;
  items: StockItem[];
  /** O texto também pode ser um código que ainda não está no cadastro. */
  code: string | null;
}

export function ScanView(props: { workId: string; data: StockView; execute: StockExecute; onClose: () => void }) {
  const { workId, data, execute, onClose } = props;
  const { toast } = useToast();
  const confirm = useConfirm();
  const ids = useId();

  const [batch, setBatch] = useState<ScanBatch>(() => emptyScanBatch('in'));
  const batchRef = useRef(batch);
  const update = useCallback((change: (current: ScanBatch) => ScanBatch) => {
    const next = change(batchRef.current);
    batchRef.current = next;
    setBatch(next);
  }, []);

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
  // Insumos e códigos achados no cadastro da empresa que a obra ainda não tinha: a obra só passa a
  // enxergá-los depois do registro, então a tela guarda para mostrar o nome e reconhecer a próxima bipada.
  const [extra, setExtra] = useState<{ items: Record<string, StockItem>; codes: Record<string, string> }>({ items: {}, codes: {} });
  const extraRef = useRef(extra);

  const itemsById = useMemo(() => {
    const map = new Map<string, StockItem>(Object.entries(extra.items));
    for (const item of data.items) map.set(item.id, item);
    return map;
  }, [data.items, extra.items]);
  const ledger = useMemo(() => stockLedgerOf(data), [data]);
  const balanceOf = (itemId: string) => ledger.byItem.get(itemId)?.balance ?? 0;
  const categories = useMemo(
    () => [...new Set(data.items.map(item => item.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR')),
    [data.items],
  );

  const input = useRef<HTMLInputElement>(null);
  const panelOpen = pending.length > 0;
  const focusCode = useCallback(() => {
    // O atraso deixa o diálogo de confirmação fechar e devolver o foco antes.
    window.setTimeout(() => {
      const element = input.current;
      if (!element || element.offsetParent === null) return;
      if (window.matchMedia('(pointer: coarse)').matches) element.setAttribute('inputmode', 'none');
      element.focus({ preventScroll: true });
    }, 60);
  }, []);

  useEffect(() => {
    if (data.canEdit) focusCode();
  }, [data.canEdit, focusCode]);

  // Tecla digitada fora de um campo (a pessoa clicou num canto da tela e passou o leitor) vai para o campo.
  useEffect(() => {
    if (!data.canEdit || panelOpen) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.key.length !== 1 || event.key === ' ') return;
      const active = document.activeElement;
      if (active instanceof HTMLElement && (/^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName) || active.isContentEditable)) return;
      if (document.querySelector('dialog[open]')) return;
      input.current?.focus({ preventScroll: true });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [data.canEdit, panelOpen]);

  // Fechar ou recarregar a página com lote na tela: o navegador pergunta antes.
  const hasLines = batch.lines.length > 0;
  useEffect(() => {
    if (!hasLines) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hasLines]);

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

  const addItem = (item: StockItem, code = '') => {
    if (!item.active) {
      setError(`${item.name} está inativo no cadastro. Peça a um administrador para reativar.`);
      return;
    }
    update(current => addScan(current, item.id, code));
    const line = batchRef.current.lines[0];
    setFreshId(item.id);
    setError(null);
    setNotice(`Somou 1 em ${item.name}. Agora ${line.quantity} ${item.unit}.`);
  };

  const askUnknown = (code: string | null, name = '') => {
    setPending(current => (current.some(entry => entry.code === code) ? current : [...current, { code, name }]));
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
      setError(`Não deu para buscar "${query}": ${messageOf(failure)}`);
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
      setError(`Não deu para procurar o código ${code}: ${messageOf(failure)} Bipe de novo.`);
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

  const resolved = (item: StockItem, code: string | null) => {
    remember([item], code ? [{ code, itemId: item.id }] : []);
    setPending(current => current.slice(1));
    addItem(item, code ?? '');
    focusCode();
  };

  const switchKind = async (kind: ScanKind) => {
    if (kind !== batchRef.current.kind) {
      const loss = scanKindLoss(batchRef.current);
      const go =
        !loss.length ||
        (await confirm({
          title: `Mudar para ${KIND_NOUN[kind]}?`,
          description: `Os insumos e as quantidades continuam na tela. O que sai: ${loss.join(' e ')}.`,
          confirmLabel: `Mudar para ${KIND_NOUN[kind]}`,
          cancelLabel: 'Continuar como está',
        }));
      if (go) {
        update(current => setScanKind(current, kind));
        setError(null);
        setNotice(`Agora a tela registra ${KIND_NOUN[kind]}.`);
      }
    }
    focusCode();
  };

  const register = async () => {
    if (sendingRef.current) return;
    const sent = batchRef.current;
    const result = buildScanCommand(sent, itemId => itemsById.get(itemId)?.name ?? 'Insumo');
    if (!result.ok) {
      setError(result.message);
      if (result.itemId) setFreshId(result.itemId);
      return;
    }
    sendingRef.current = true;
    setSending(true);
    setError(null);
    try {
      await execute(result.command);
      const done = `${sent.kind === 'in' ? 'Entrada' : 'Saída'} de ${countLabel(sent.lines.length)} registrada`;
      toast({ title: done, description: 'Pode bipar o próximo.' });
      update(() => emptyScanBatch(sent.kind));
      setFreshId(null);
      setMatches(null);
      setNotice(`${done}. Pode bipar o próximo.`);
    } catch (failure) {
      setError(`Não foi possível registrar: ${messageOf(failure)} Os insumos bipados continuam na tela.`);
    } finally {
      sendingRef.current = false;
      setSending(false);
      focusCode();
    }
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
    onClose();
  };

  const backOnEnter = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    focusCode();
  };

  if (!data.canEdit)
    return (
      <div className="mx-auto flex w-full max-w-xl flex-col gap-4">
        <div>
          <p className="eyebrow">Aba 2.5 · Estoque</p>
          <h2 className="page-title">Bipar insumos</h2>
        </div>
        <p className="callout callout-info">
          {STOCK_READ_ONLY_MESSAGE} Você pode consultar a posição e as movimentações do estoque normalmente.
        </p>
        <button type="button" className="button-ghost min-h-11 self-start" onClick={onClose}>
          <ArrowLeft size={16} aria-hidden />
          Voltar à posição
        </button>
      </div>
    );

  const isIn = batch.kind === 'in';
  const actionTone = isIn ? 'bg-success hover:bg-emerald-800' : 'bg-warning hover:bg-amber-800';
  const actionLabel = sending
    ? 'Registrando…'
    : hasLines
      ? `Registrar ${KIND_NOUN[batch.kind]} de ${countLabel(batch.lines.length)}`
      : `Registrar ${KIND_NOUN[batch.kind]}`;
  const actionClass = `min-h-[52px] w-full rounded-xl px-4 text-base font-bold text-white shadow-sm transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${actionTone}`;
  const total = scanTotalValue(batch);
  const rowGrid = isIn
    ? 'lg:grid lg:grid-cols-[minmax(0,1fr)_7.5rem_5rem_11.5rem_8.5rem_4.5rem]'
    : 'lg:grid lg:grid-cols-[minmax(0,1fr)_7.5rem_5rem_11.5rem_4.5rem]';
  const modeButton = (kind: ScanKind, label: string, tone: string) => (
    <button
      type="button"
      aria-pressed={batch.kind === kind}
      onClick={() => void switchKind(kind)}
      className={`min-h-[52px] rounded-xl border-2 text-base font-bold transition-colors lg:min-h-16 lg:text-[17px] ${
        batch.kind === kind ? tone : 'border-slate-300 bg-white text-slate-600 hover:border-slate-400'
      }`}
    >
      {label}
    </button>
  );

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 lg:gap-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="eyebrow">Aba 2.5 · Estoque</p>
          <h2 className="page-title">{panelOpen ? (pending[0].code ? 'Código novo' : 'Insumo novo') : 'Bipar insumos'}</h2>
          {!panelOpen && (
            <p className="mt-1 hidden text-sm text-slate-500 lg:block">
              Câmera do celular ou leitor de código de barras ligado ao computador, por USB ou Bluetooth
            </p>
          )}
        </div>
        <button type="button" className="button-ghost min-h-11" onClick={() => void close()}>
          <ArrowLeft size={16} aria-hidden />
          Voltar à posição
        </button>
      </header>

      {panelOpen && (
        <UnknownCode
          key={pending[0].code ?? `nome:${pending[0].name}`}
          workId={workId}
          code={pending[0].code}
          initialName={pending[0].name}
          categories={categories}
          execute={execute}
          onDone={resolved}
          onCancel={() => {
            setPending(current => current.slice(1));
            focusCode();
          }}
        />
      )}

      <div hidden={panelOpen} className="flex flex-col gap-4 lg:gap-5">
        <div className="grid gap-3 lg:grid-cols-[300px_minmax(0,1fr)] lg:gap-4">
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="O que você está registrando">
            {modeButton('in', 'Entrada', 'border-success bg-success text-white')}
            {modeButton('out', 'Saída', 'border-warning bg-warning text-white')}
          </div>

          <CameraScanner
            className="lg:order-3 lg:col-span-2"
            paused={panelOpen || sending}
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
          </div>
        </div>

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
                          {item.category ? ` · ${item.category}` : ''} · saldo hoje {formatStockQuantity(balanceOf(item.id))}
                        </span>
                      </span>
                      <span className="shrink-0 text-[13px] font-semibold text-brand-700">Somar 1</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="button-secondary min-h-11"
                onClick={() => {
                  askUnknown(matches.code, matches.code ? '' : matches.query);
                  setMatches(null);
                }}
              >
                {matches.code ? `Nenhum destes: cadastrar o código ${matches.code}` : 'Cadastrar um insumo novo'}
              </button>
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
                  <span className="text-right">Saldo hoje</span>
                  <span>Quantidade</span>
                  {isIn && <span>Preço unitário</span>}
                  <span />
                </div>
                <ul>
                  {batch.lines.map(line => {
                    const item = itemsById.get(line.itemId);
                    const name = item?.name ?? 'Insumo';
                    const unit = item?.unit ?? '';
                    const balance = balanceOf(line.itemId);
                    const problem = scanLineProblem(line, batch.kind);
                    const quantity = scanQuantity(line);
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
                            <span className="lg:hidden"> · saldo hoje {formatStockQuantity(balance)}</span>
                          </p>
                          {scanOverdraw(line, batch.kind, balance) && (
                            <p className="mt-0.5 text-xs font-medium text-amber-800">
                              Saldo {formatStockQuantity(balance)}: vai ficar para conferir.
                            </p>
                          )}
                          {problem && (quantity === null ? line.quantity !== '' : true) && (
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
                        {isIn && (
                          <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-500">
                            <span aria-hidden>R$</span>
                            <input
                              type="text"
                              inputMode="decimal"
                              aria-label={`Preço unitário de ${name}, em reais (opcional)`}
                              placeholder="Preço"
                              value={line.price}
                              onChange={event => update(current => setScanPrice(current, line.itemId, event.target.value))}
                              onKeyDown={backOnEnter}
                              autoComplete="off"
                              className="field h-11 w-24 px-2 text-right text-sm tabular-nums"
                            />
                          </label>
                        )}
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
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </section>

          <aside aria-labelledby={`${ids}batch`} className="panel flex min-w-0 flex-[1_1_280px] flex-col gap-3 p-4">
            <h3 id={`${ids}batch`} className="text-[15px] font-semibold text-slate-900">
              Desta {KIND_NOUN[batch.kind]}
            </h3>
            {isIn ? (
              <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
                Nota fiscal ou fornecedor (opcional)
                <input
                  type="text"
                  value={batch.document}
                  maxLength={STOCK_LIMITS.text}
                  onChange={event => update(current => ({ ...current, document: event.target.value }))}
                  onKeyDown={backOnEnter}
                  autoComplete="off"
                  className="field h-11 font-normal"
                />
              </label>
            ) : (
              <>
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
              </>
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
            {total !== null && (
              <p className="text-sm text-slate-600">
                Valor dos insumos com preço: <strong className="font-semibold text-slate-900">{formatStockMoney(total)}</strong>
              </p>
            )}
            <button
              type="button"
              className={`hidden lg:block ${actionClass}`}
              disabled={sending || !hasLines}
              onClick={() => void register()}
            >
              {actionLabel}
            </button>
            <p className="text-xs leading-5 text-slate-500">
              {isIn
                ? 'O preço é opcional: com ele o sistema calcula o valor do estoque. Na saída, este quadro pede quem retirou e o local de aplicação.'
                : 'A saída sai pelo custo médio do insumo, sem digitar preço. Quantidade acima do saldo é registrada e fica marcada para conferir a contagem.'}
            </p>
          </aside>
        </div>

        <p className="callout callout-info hidden lg:block">
          O leitor funciona como um teclado: lê o código e aperta Enter. Não precisa instalar nada. Cada bipada soma 1 na linha do insumo;
          para um palete ou uma carga, bipe uma vez e digite a quantidade. O campo volta a ficar pronto sozinho depois de cada leitura.
        </p>

        <div className="sticky bottom-0 z-10 -mx-1 rounded-t-xl border-t border-slate-200 bg-white px-1 pt-3 pb-3 lg:hidden">
          <button type="button" className={actionClass} disabled={sending || !hasLines} onClick={() => void register()}>
            {actionLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Código lido que ainda não está no cadastro (ou insumo novo sem código, quando `code` é nulo): ligar o
 * código a um insumo que já existe, ou cadastrar um novo. Nos dois casos o insumo já entra no lote. */
function UnknownCode(props: {
  workId: string;
  code: string | null;
  initialName: string;
  categories: string[];
  execute: StockExecute;
  onDone: (item: StockItem, code: string | null) => void;
  onCancel: () => void;
}) {
  const { workId, code, initialName, categories, execute, onDone, onCancel } = props;
  const ids = useId();
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<{ query: string; items: StockItem[] } | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [name, setName] = useState(initialName);
  const [unit, setUnit] = useState<string>(STOCK_UNITS[0]);
  const [otherUnit, setOtherUnit] = useState('');
  const [category, setCategory] = useState('');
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
    if (!code || wanted.length < SEARCH_MIN) return;
    let active = true;
    const timer = window.setTimeout(() => {
      searchStockItems(workId, wanted)
        .then(response => {
          if (!active) return;
          setFound({ query: wanted, items: response.items.filter(item => item.active) });
          setSearchError(null);
        })
        .catch(failure => active && setSearchError(`Não deu para buscar: ${messageOf(failure)}`));
    }, 350);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [code, wanted, workId]);
  const results = found && found.query === wanted ? found.items : null;

  const run = async (action: () => Promise<void>) => {
    if (workingRef.current) return;
    workingRef.current = true;
    setWorking(true);
    setError(null);
    try {
      await action();
    } catch (failure) {
      setError(messageOf(failure));
      workingRef.current = false;
      setWorking(false);
    }
  };
  const link = (item: StockItem) =>
    run(async () => {
      if (!code) return;
      await execute({ type: 'link_code', itemId: item.id, code });
      onDone(item, code);
    });
  const create = () =>
    run(async () => {
      const cleanName = cleanStockText(name);
      const cleanUnit = cleanStockText(unit === OTHER_UNIT ? otherUnit : unit);
      const cleanCategory = cleanStockText(category);
      if (!cleanName) throw new Error('Informe o nome do insumo, com a embalagem.');
      if (!cleanUnit) throw new Error('Informe a unidade do insumo.');
      const applied = await execute({
        type: 'create_item',
        name: cleanName,
        unit: cleanUnit,
        ...(cleanCategory ? { category: cleanCategory } : {}),
        ...(code ? { code } : {}),
      });
      const item = applied.items.find(entry => stockKey(entry.name) === stockKey(cleanName)) ?? applied.items[0];
      if (!item) throw new Error('O insumo foi cadastrado, mas a tela não recebeu a resposta. Bipe de novo.');
      onDone(item, code);
    });

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-4">
      {code ? (
        <div className="callout callout-warning flex flex-col gap-1">
          <span className="text-[15px] font-semibold">Este código ainda não está no cadastro</span>
          <span className="text-xl font-bold tracking-wide break-all text-slate-900 tabular-nums">{code}</span>
          <span className="text-[13px]">Diga uma vez que insumo é. Na próxima bipada o sistema já reconhece, em todas as obras.</span>
        </div>
      ) : (
        <p className="callout callout-info">
          Cadastre o insumo uma vez. Depois ele aparece na busca pelo nome, em todas as obras, e você pode imprimir a etiqueta dele em
          &quot;Insumos e etiquetas&quot;.
        </p>
      )}

      {error && (
        <p role="alert" className="callout callout-danger">
          {error}
        </p>
      )}

      {code && (
        <section aria-labelledby={`${ids}existing`} className="flex flex-col gap-2">
          <h3 id={`${ids}existing`} className="text-[15px] font-semibold text-slate-900">
            É um insumo que já existe?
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
            {results?.length === 0 && (
              <p className="text-sm text-slate-500">Nenhum insumo com esse nome. Tente outra palavra ou cadastre um novo abaixo.</p>
            )}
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
      )}

      <section aria-labelledby={`${ids}new`} className="panel flex flex-col gap-2 p-4">
        <h3 id={`${ids}new`} className="text-[15px] font-semibold text-slate-900">
          {code ? 'Ou cadastrar um insumo novo' : 'Cadastrar um insumo novo'}
        </h3>
        <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
          Nome com a embalagem
          <input
            ref={code ? undefined : first}
            type="text"
            value={name}
            maxLength={STOCK_LIMITS.name}
            onChange={event => setName(event.target.value)}
            placeholder="Ex.: Rejunte cinza · saco 5 kg"
            autoComplete="off"
            className="field h-11 text-[15px] font-normal"
          />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
            Unidade
            <select value={unit} onChange={event => setUnit(event.target.value)} className="field h-11 text-[15px] font-normal">
              {STOCK_UNITS.map(option => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
              <option value={OTHER_UNIT}>outra…</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
            Categoria (opcional)
            <input
              type="text"
              value={category}
              maxLength={STOCK_LIMITS.category}
              onChange={event => setCategory(event.target.value)}
              list={`${ids}categories`}
              placeholder="Ex.: Argamassas"
              autoComplete="off"
              className="field h-11 text-[15px] font-normal"
            />
            <datalist id={`${ids}categories`}>
              {categories.map(option => (
                <option key={option} value={option} />
              ))}
            </datalist>
          </label>
        </div>
        {unit === OTHER_UNIT && (
          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
            Qual unidade?
            <input
              type="text"
              value={otherUnit}
              maxLength={STOCK_LIMITS.unit}
              onChange={event => setOtherUnit(event.target.value)}
              placeholder="Ex.: galão"
              autoComplete="off"
              autoCapitalize="off"
              className="field h-11 text-[15px] font-normal"
            />
          </label>
        )}
        <button type="button" className="button mt-1 min-h-12 text-[15px]" disabled={working} onClick={() => void create()}>
          {working ? 'Gravando…' : 'Cadastrar e continuar bipando'}
        </button>
      </section>

      <p className="callout callout-info text-[13px]">
        Insumo sem código de barras (areia, brita, vergalhão): busque pelo nome na tela de bipar, ou imprima a etiqueta com QR que o sistema
        gera em &quot;Insumos e etiquetas&quot; e cole na baia ou na prateleira.
      </p>

      <button type="button" className="button-ghost min-h-11 self-start" disabled={working} onClick={onCancel}>
        <ArrowLeft size={16} aria-hidden />
        {code ? 'Voltar sem cadastrar este código' : 'Voltar sem cadastrar'}
      </button>
    </div>
  );
}
