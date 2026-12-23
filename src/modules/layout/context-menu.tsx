'use client';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { usePathname, useRouter } from 'next/navigation';
import {
  ArrowLeft,
  Check,
  ChevronRight,
  ClipboardPaste,
  Copy,
  ExternalLink,
  HelpCircle,
  Link2,
  Presentation,
  Printer,
  RotateCw,
  Scissors,
  Sparkles,
  type LucideIcon,
} from 'lucide-react';
import { compactMenu, formatShortcut, nextEnabled, placeMenu, placeSubmenu, type MenuLine } from '@/domain/context-menu';
import { claudiaDraftTarget, sendDraftToClaudia } from '@/modules/agente/claudia-draft';
import { usePlanning } from '@/modules/planejamento/planning-provider';
import { useTour } from '@/modules/tour/tour-provider';
import { meetingModeOn, toggleMeetingMode } from './meeting-mode';
import { useToast } from './toast';
import { SUPPORT, WORK_TABS } from './work-nav';

/* Menu do botão direito (22/12/2026, modelo "Menu do botão direito", aprovado com as regras 1 a 16).
 *
 * Um provedor só, na moldura das telas logadas (`src/app/(app)/layout.tsx`), escuta o botão direito da página:
 * - em cima de um item que a tela conhece (tarefa, bloco, linha da semana, card), a tela chama `open` no
 *   `onContextMenu` dele e o menu do item abre (regra 2);
 * - em qualquer outro ponto abre o menu geral (regra 11);
 * - campos de texto, texto selecionado, links, fotos, janelas abertas e Shift + botão direito ficam com o menu
 *   do navegador (regra 3); no celular nada muda (regra 1).
 * O teclado abre o mesmo menu pela tecla de menu e por Shift+F10 (regra 8) e anda nele com ↑↓, Enter e Esc
 * (regra 9). Cada item só chama a ação que a tela já tem (regra 5). */

export interface ContextMenuItem {
  type?: 'item';
  label: string;
  icon?: LucideIcon;
  /** Ícone na cor da marca (a Claudia). */
  accent?: boolean;
  /** Atalho que já existe na tela, com "+": "Mod+C" (Ctrl no Windows, ⌘ no Mac), "Shift+F2", "Delete". */
  shortcut?: string;
  danger?: boolean;
  disabled?: boolean;
  /** Marca a opção atual com ✓ (o apontamento da linha, a coluna do card, o modo reunião ligado). */
  checked?: boolean;
  onSelect?: () => void;
  /** Lista que abre ao lado ("Mover para ›"). */
  submenu?: ContextMenuLine[];
}
export type ContextMenuLine = MenuLine<ContextMenuItem>;
type Line = ContextMenuItem | { type: 'separator' };

export interface ContextMenuSpec {
  /** Linha de cima, em cinza: o que foi clicado ("7 · Alvenaria 9º pav.", "3 tarefas marcadas"). */
  title?: string;
  items: ContextMenuLine[];
  /** Acrescenta o menu geral embaixo: espaço vazio com algo próprio daquele ponto (pavimento e dia na LOB). */
  withGeneral?: boolean;
}
/** A tela pode passar uma função: ela roda só quando o menu vai mesmo abrir (e pode selecionar a linha antes). */
export type ContextMenuSource = ContextMenuSpec | (() => ContextMenuSpec | null | undefined);
export interface ContextMenuOptions {
  /** Campo de texto embaixo do clique. 'native' (padrão) devolve ao navegador; 'clipboard' (planilhas, regra 4)
   * abre o menu da tela com Recortar, Copiar e Colar do campo no topo. */
  fields?: 'native' | 'clipboard';
  /** Texto selecionado embaixo do clique. 'native' (padrão) devolve ao navegador (regra 3); 'menu' fica com o menu
   * do item, para a grade que tem a própria seleção e o próprio Copiar (no médio prazo, o Shift+clique que marca
   * várias linhas também pinta uma seleção de texto do navegador, e o menu das linhas marcadas não abria). */
  selection?: 'native' | 'menu';
}

export interface ScreenPrintAction {
  /** Rótulo no menu geral ("Imprimir em A3", "PDF do planejamento"). */
  label: string;
  shortcut?: string;
  run: () => void;
}

interface ContextMenuApi {
  /** Abre o menu do item no ponto do evento. Devolve false, sem tocar no evento, quando o ponto fica com o
   * navegador ou quando a fonte não devolve menu (aí vale o menu geral). */
  open: (event: ReactMouseEvent | MouseEvent, source: ContextMenuSource, options?: ContextMenuOptions) => boolean;
  /** Abre logo abaixo do elemento (para quem trata a tecla de menu por conta própria). */
  openAt: (element: Element, source: ContextMenuSource) => boolean;
  close: () => void;
  registerPrint: (action: () => ScreenPrintAction | null) => () => void;
}

const noopApi: ContextMenuApi = { open: () => false, openAt: () => false, close: () => {}, registerPrint: () => () => {} };
const Context = createContext<ContextMenuApi | null>(null);

/** O menu do botão direito nas telas. Fora da moldura logada (impressão, campo, QR) não faz nada. */
export function useContextMenu(): ContextMenuApi {
  return useContext(Context) ?? noopApi;
}

/** A aba diz o que "Gerar PDF desta aba" faz no menu geral (regra 11). Sem registro, vale a impressão do
 * navegador. O registro acompanha a tela montada; a ação mais recente vale. */
export function useScreenPrint(action: ScreenPrintAction | null) {
  const { registerPrint } = useContext(Context) ?? noopApi;
  const latest = useRef(action);
  useEffect(() => {
    latest.current = action;
  });
  const active = action !== null;
  useEffect(() => (active ? registerPrint(() => latest.current) : undefined), [active, registerPrint]);
}

/** "Perguntar à Claudia sobre …" com a pergunta pronta (regra 12). Sem Claudia na tela (quem não é admin, fora
 * de uma obra), devolve null e o item some. Chame dentro da fonte do menu, na hora de abrir. */
export function claudiaMenuItem(label: string, question: string): ContextMenuItem | null {
  if (!claudiaDraftTarget()) return null;
  return { label, icon: Sparkles, accent: true, onSelect: () => void sendDraftToClaudia(question) };
}

// ─── Quem fica com o navegador ──────────────────────────────────────────────────────────────────────────

const TEXT_INPUT_TYPES = new Set(['text', 'search', 'email', 'url', 'tel', 'password', 'number']);
type TextField = HTMLInputElement | HTMLTextAreaElement | HTMLElement;

/** Campo onde se digita texto (regra 3). Data, caixa de marcar, botão e lista não contam. */
function textFieldOf(target: Element | null): TextField | null {
  const field = target?.closest<HTMLElement>('input, textarea, [contenteditable]:not([contenteditable="false"])');
  if (!field) return null;
  if (field instanceof HTMLInputElement && !TEXT_INPUT_TYPES.has(field.type)) return null;
  return field;
}

/** Link, foto, vídeo, desenho (o modelo 3D trata o próprio botão direito), área marcada pela tela ou texto
 * selecionado em volta do clique: o menu do navegador é o que serve. */
function browserOwns(target: Element, ignoreSelection = false): boolean {
  if (target.closest('[data-native-menu], a[href], img, video, audio, canvas, iframe')) return true;
  if (ignoreSelection) return false;
  const selection = window.getSelection();
  return !!selection && !selection.isCollapsed && selection.toString().trim() !== '' && selection.containsNode(target, true);
}

/** Janela aberta por cima da tela (card aberto, informações da tarefa, a Claudia): o menu geral não entra. */
const insideModal = (target: Element) => !!target.closest('dialog[open], [role="dialog"], [role="alertdialog"], [aria-modal="true"]');

/** Celular, caneta e Shift + botão direito: nada muda (regras 1 e 3). */
function menuAllowed(event: MouseEvent): boolean {
  if (event.shiftKey) return false;
  const pointer = (event as PointerEvent).pointerType;
  if (pointer === 'touch' || pointer === 'pen') return false;
  if ((event as { sourceCapabilities?: { firesTouchEvents?: boolean } }).sourceCapabilities?.firesTouchEvents) return false;
  return !window.matchMedia?.('(hover: none)').matches;
}

// ─── Área de transferência dos campos (regra 4) ────────────────────────────────────────────────────────

async function writeClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

const isInputLike = (field: TextField): field is HTMLInputElement | HTMLTextAreaElement =>
  field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement;

/** Troca o trecho do campo como a digitação faria: o React (campo controlado) e o desfazer do navegador veem a
 * mudança. `insertText` é o caminho do navegador; sem ele, o valor é gravado e o evento de entrada disparado. */
function replaceInField(field: TextField, text: string) {
  if (document.execCommand('insertText', false, text)) return;
  if (!isInputLike(field)) return;
  const start = field.selectionStart ?? field.value.length;
  const end = field.selectionEnd ?? start;
  const next = field.value.slice(0, start) + text + field.value.slice(end);
  const proto = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(field, next);
  field.dispatchEvent(new Event('input', { bubbles: true }));
}

// ─── Provedor ───────────────────────────────────────────────────────────────────────────────────────────

interface OpenMenu {
  key: number;
  point: { x: number; y: number };
  title?: string;
  lines: Line[];
  /** Aberto de um campo: o foco fica no campo, como no menu do navegador, e o teclado anda pelo menu. */
  keepFocus: boolean;
  returnFocus: HTMLElement | null;
  container: Element;
  /** A tela em que abriu: trocar de tela fecha o menu. */
  pathname: string;
}

const subscribeNothing = () => () => {};
const isMacClient = () => /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);
const useIsMac = () => useSyncExternalStore(subscribeNothing, isMacClient, () => false);

/** Rótulo da tela aberta, para a pergunta da Claudia ("1.2 Cronograma de médio prazo"). */
function screenLabel(pathname: string): string {
  if (pathname.startsWith('/configuracoes')) return 'Configurações';
  if (pathname.startsWith('/dashboard')) return 'Dashboard geral';
  const match = pathname.match(/^\/obras\/[^/]+(?:\/([^/]+))?/);
  if (!match) return 'Obras';
  const tab = WORK_TABS.find(t => t.section === (match[1] ?? 'dashboard'));
  if (tab) return `${tab.number} ${tab.label}`;
  return SUPPORT.find(s => s.section === match[1])?.label ?? 'Obra';
}

export function ContextMenuProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const planning = usePlanning();
  const tour = useTour();
  const { toast } = useToast();
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const sequence = useRef(0);
  const prints = useRef<Array<() => ScreenPrintAction | null>>([]);
  const keyboardOpenedAt = useRef(-Infinity);
  const lastTarget = useRef<Element | null>(null);
  const currentPath = useRef(pathname);
  useEffect(() => {
    currentPath.current = pathname;
  }, [pathname]);

  const workName = useMemo(() => {
    const workId = pathname.match(/^\/obras\/([^/]+)/)?.[1];
    if (!workId || planning.state !== 'ready') return undefined;
    return planning.planning.data.works.find(work => work.id === decodeURIComponent(workId))?.name;
  }, [pathname, planning]);

  const copyText = useCallback(
    async (text: string, done: string) => {
      if (await writeClipboard(text)) toast({ title: done, tone: 'success' });
      else toast({ title: 'O navegador não liberou a cópia', description: text, tone: 'danger' });
    },
    [toast],
  );

  /** Menu geral (regra 11). Montado na hora de abrir, com o estado do momento. */
  const generalLines = useCallback((): ContextMenuLine[] => {
    const mac = isMacClient();
    let print: ScreenPrintAction | null = null;
    for (const get of prints.current) print = get() ?? print;
    const label = screenLabel(window.location.pathname);
    const question = `Sobre a tela ${label}${workName ? ` da obra ${workName}` : ''}: o que ela mostra agora e o que merece a minha atenção?`;
    const claudia = claudiaDraftTarget();
    const scope = lastTarget.current?.closest('[data-tour-scope]') ?? null;
    return [
      { label: 'Voltar', icon: ArrowLeft, shortcut: mac ? 'Mod+[' : 'Alt+←', onSelect: () => router.back() },
      { label: 'Atualizar a tela', icon: RotateCw, shortcut: mac ? 'Mod+R' : 'F5', onSelect: () => window.location.reload() },
      { type: 'separator' },
      { label: 'Copiar o link desta tela', icon: Link2, onSelect: () => void copyText(window.location.href, 'Link copiado') },
      { label: 'Abrir em nova aba', icon: ExternalLink, onSelect: () => window.open(window.location.href, '_blank', 'noopener') },
      { type: 'separator' },
      print
        ? { label: print.label, icon: Printer, shortcut: print.shortcut, onSelect: print.run }
        : {
            label: 'Imprimir ou salvar em PDF',
            icon: Printer,
            shortcut: 'Mod+P',
            // Um quadro depois: o menu já saiu da página quando o navegador tira a foto da impressão.
            onSelect: () => requestAnimationFrame(() => setTimeout(() => window.print(), 0)),
          },
      { label: 'Modo reunião', icon: Presentation, checked: meetingModeOn(), onSelect: toggleMeetingMode },
      { type: 'separator' },
      claudia && {
        label: 'Perguntar à Claudia sobre esta tela',
        icon: Sparkles,
        accent: true,
        shortcut: claudia.shortcut,
        onSelect: () => void sendDraftToClaudia(question),
      },
      tour.available && { label: 'Como usar esta tela', icon: HelpCircle, onSelect: () => tour.start(scope) },
    ];
  }, [copyText, router, tour, workName]);

  /** Recortar, Copiar e Colar do campo clicado (regra 4), com a seleção guardada na hora do clique. */
  const fieldLines = useCallback(
    (field: TextField): ContextMenuLine[] => {
      const inputLike = isInputLike(field);
      const editable = inputLike ? !field.readOnly && !field.disabled : field.isContentEditable;
      let start = 0;
      let end = 0;
      let selected = '';
      let range: Range | null = null;
      if (inputLike) {
        try {
          start = field.selectionStart ?? 0;
          end = field.selectionEnd ?? start;
        } catch {
          // Campo de número não tem seleção.
        }
        selected = field.value.slice(start, end);
      } else {
        const selection = window.getSelection();
        selected = selection?.toString() ?? '';
        range = selection && selection.rangeCount ? selection.getRangeAt(0).cloneRange() : null;
      }
      const restore = () => {
        field.focus({ preventScroll: true });
        if (inputLike) {
          try {
            field.setSelectionRange(start, end);
          } catch {}
        } else if (range) {
          const selection = window.getSelection();
          selection?.removeAllRanges();
          selection?.addRange(range);
        }
      };
      const paste = async () => {
        try {
          const text = await navigator.clipboard.readText();
          restore();
          replaceInField(field, text);
        } catch {
          restore();
          toast({ title: 'O navegador não liberou a colagem', description: 'Use Ctrl+V (⌘V no Mac) no campo.', tone: 'info' });
        }
      };
      return [
        {
          label: 'Recortar',
          icon: Scissors,
          shortcut: 'Mod+X',
          disabled: !editable || !selected,
          onSelect: () =>
            void writeClipboard(selected).then(ok => {
              if (!ok) return;
              restore();
              replaceInField(field, '');
            }),
        },
        {
          label: 'Copiar',
          icon: Copy,
          shortcut: 'Mod+C',
          disabled: !selected,
          onSelect: () => void writeClipboard(selected).then(() => restore()),
        },
        { label: 'Colar', icon: ClipboardPaste, shortcut: 'Mod+V', disabled: !editable, onSelect: () => void paste() },
      ];
    },
    [toast],
  );

  const show = useCallback(
    (spec: ContextMenuSpec, point: { x: number; y: number }, target: Element | null, field: TextField | null) => {
      const lines = compactMenu<ContextMenuItem>([
        ...(field ? fieldLines(field) : []),
        { type: 'separator' },
        ...spec.items,
        { type: 'separator' },
        ...(spec.withGeneral ? generalLines() : []),
      ]);
      if (!lines.some(line => !('type' in line && line.type === 'separator'))) return false;
      lastTarget.current = target;
      const active =
        document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
      sequence.current += 1;
      setMenu({
        key: sequence.current,
        point,
        title: spec.title,
        lines,
        keepFocus: !!field,
        returnFocus: active,
        container: document.fullscreenElement ?? document.body,
        pathname: currentPath.current,
      });
      return true;
    },
    [fieldLines, generalLines],
  );

  /** Depois de abrir pelo teclado, o Windows ainda manda o seu próprio botão direito: esse eco é descartado. */
  const keyboardEcho = (event: MouseEvent) => event.isTrusted && performance.now() - keyboardOpenedAt.current < 800;

  const open = useCallback<ContextMenuApi['open']>(
    (event, source, options) => {
      const native = 'nativeEvent' in event ? event.nativeEvent : event;
      if (native.defaultPrevented || !menuAllowed(native)) return false;
      if (keyboardEcho(native)) {
        native.preventDefault();
        return true;
      }
      const target = native.target instanceof Element ? native.target : null;
      if (!target || target.closest('[data-context-menu]')) return false;
      const field = textFieldOf(target);
      if (field ? (options?.fields ?? 'native') === 'native' : browserOwns(target, options?.selection === 'menu')) return false;
      const spec = typeof source === 'function' ? source() : source;
      if (!spec) return false;
      if (!show(spec, { x: native.clientX, y: native.clientY }, target, field)) return false;
      native.preventDefault();
      return true;
    },
    [show],
  );

  const openAt = useCallback<ContextMenuApi['openAt']>(
    (element, source) => {
      const spec = typeof source === 'function' ? source() : source;
      if (!spec) return false;
      const rect = element.getBoundingClientRect();
      const opened = show(spec, { x: rect.left, y: Math.min(rect.bottom, window.innerHeight - 8) }, element, null);
      if (opened) keyboardOpenedAt.current = performance.now();
      return opened;
    },
    [show],
  );

  const close = useCallback(() => setMenu(null), []);
  const registerPrint = useCallback((action: () => ScreenPrintAction | null) => {
    prints.current.push(action);
    return () => {
      prints.current = prints.current.filter(item => item !== action);
    };
  }, []);

  // Botão direito em qualquer ponto que nenhuma tela tratou: o menu geral (regra 2). Fica na janela, depois de
  // todos os elementos e do próprio React, que já rodou o `onContextMenu` das telas.
  useEffect(() => {
    const onContextMenu = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('[data-context-menu]')) {
        event.preventDefault();
        return;
      }
      if (event.defaultPrevented || !menuAllowed(event) || !target) return;
      if (keyboardEcho(event)) {
        event.preventDefault();
        return;
      }
      if (textFieldOf(target) || browserOwns(target) || insideModal(target)) return;
      if (show({ items: [], withGeneral: true }, { x: event.clientX, y: event.clientY }, target, null)) event.preventDefault();
    };
    window.addEventListener('contextmenu', onContextMenu);
    return () => window.removeEventListener('contextmenu', onContextMenu);
  }, [show]);

  // Tecla de menu e Shift+F10 (regra 8): o Mac não tem a tecla e nem todo navegador manda o botão direito por
  // elas. Vira um botão direito no elemento com foco, logo abaixo dele, e cada tela responde como ao mouse.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat) return;
      if (!(event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey)))
        return;
      const focused = document.activeElement;
      const element = focused instanceof HTMLElement && focused !== document.body ? focused : document.querySelector<HTMLElement>('#main');
      if (!element || element.closest('[data-context-menu]')) return;
      const rect = element.getBoundingClientRect();
      const x = Math.min(Math.max(rect.left + 8, 8), window.innerWidth - 8);
      const y =
        rect.bottom > 0 && rect.bottom < window.innerHeight ? rect.bottom : Math.min(Math.max(rect.top + 24, 8), window.innerHeight - 8);
      const synthetic = new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        composed: true,
        clientX: x,
        clientY: y,
        button: 2,
      });
      if (!element.dispatchEvent(synthetic)) {
        event.preventDefault();
        keyboardOpenedAt.current = performance.now();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const api = useMemo<ContextMenuApi>(() => ({ open, openAt, close, registerPrint }), [open, openAt, close, registerPrint]);
  return (
    <Context.Provider value={api}>
      {children}
      {menu && menu.pathname === pathname && createPortal(<MenuSurface key={menu.key} menu={menu} onClose={close} />, menu.container)}
    </Context.Provider>
  );
}

// ─── O menu desenhado ───────────────────────────────────────────────────────────────────────────────────

const isItem = (line: Line): line is ContextMenuItem => !('type' in line && line.type === 'separator');
const itemsOf = (lines: Line[]) => lines.filter(isItem);

interface Level {
  lines: Line[];
  active: number;
}

function MenuSurface({ menu, onClose }: { menu: OpenMenu; onClose: () => void }) {
  const mac = useIsMac();
  const rootRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLDivElement>(null);
  const subRef = useRef<HTMLDivElement>(null);
  const [main, setMain] = useState<Level>({ lines: menu.lines, active: menu.keepFocus ? -1 : firstEnabled(menu.lines) });
  // Submenu aberto: o índice (entre os itens) da linha que o abriu e o item ativo dentro dele.
  const [sub, setSub] = useState<{ parent: number; lines: Line[]; active: number } | null>(null);
  const [mainPos, setMainPos] = useState<{ left: number; top: number } | null>(null);
  const [subPos, setSubPos] = useState<{ left: number; top: number } | null>(null);
  const focusInSub = useRef(false);

  const finish = useCallback(
    (restore: boolean) => {
      onClose();
      if (restore && !menu.keepFocus && menu.returnFocus?.isConnected) menu.returnFocus.focus({ preventScroll: true });
    },
    [menu, onClose],
  );

  const activate = useCallback(
    (item: ContextMenuItem, level: 'main' | 'sub', index: number) => {
      if (item.disabled) return;
      if (item.submenu) {
        if (level === 'main') {
          const lines = compactMenu<ContextMenuItem>(item.submenu);
          setSub({ parent: index, lines, active: firstEnabled(lines) });
          focusInSub.current = true;
        }
        return;
      }
      finish(true);
      item.onSelect?.();
    },
    [finish],
  );

  // Posição: mede depois de desenhar e acomoda na tela (regra 9).
  useLayoutEffect(() => {
    const box = mainRef.current?.getBoundingClientRect();
    if (!box) return;
    setMainPos(placeMenu(menu.point, box, { width: window.innerWidth, height: window.innerHeight }));
  }, [menu.point]);
  useLayoutEffect(() => {
    if (!sub) return;
    const row = mainRef.current?.querySelector<HTMLElement>(`[data-menu-index="${sub.parent}"]`)?.getBoundingClientRect();
    const box = subRef.current?.getBoundingClientRect();
    if (!row || !box) return;
    setSubPos(placeSubmenu(row, box, { width: window.innerWidth, height: window.innerHeight }));
  }, [sub]);

  // Foco no item ativo, a não ser que o menu tenha aberto de um campo (aí o foco fica no campo).
  useEffect(() => {
    if (menu.keepFocus || !mainPos) return;
    const inSub = sub && focusInSub.current;
    const ref = inSub ? subRef : mainRef;
    const index = inSub ? sub.active : main.active;
    ref.current?.querySelector<HTMLElement>(`[data-menu-index="${index}"]`)?.focus({ preventScroll: true });
  }, [main.active, sub, mainPos, menu.keepFocus]);

  // Teclado (regra 9) e o que fecha o menu: clique fora, rolagem, janela que muda de tamanho ou perde o foco.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const inSub = !!sub && focusInSub.current;
      const lines = inSub ? sub!.lines : main.lines;
      const items = itemsOf(lines);
      const active = inSub ? sub!.active : main.active;
      const move = (index: number) => {
        if (index < 0) return;
        if (inSub) setSub(current => (current ? { ...current, active: index } : current));
        else {
          setMain(current => ({ ...current, active: index }));
          setSub(null);
        }
      };
      const disabled = items.map(item => !!item.disabled);
      switch (event.key) {
        case 'Escape':
          if (inSub) {
            focusInSub.current = false;
            setSub(null);
          } else finish(true);
          break;
        case 'ArrowDown':
          move(nextEnabled(disabled, active < 0 ? -1 : active, 1));
          break;
        case 'ArrowUp':
          move(nextEnabled(disabled, active < 0 ? 0 : active, -1));
          break;
        case 'Home':
          move(nextEnabled(disabled, -1, 1));
          break;
        case 'End':
          move(nextEnabled(disabled, 0, -1));
          break;
        case 'ArrowRight':
          if (!inSub && items[active]?.submenu) activate(items[active], 'main', active);
          else return;
          break;
        case 'ArrowLeft':
          if (!inSub) return;
          focusInSub.current = false;
          setSub(null);
          break;
        case 'Enter':
        case ' ':
          if (event.key === ' ' && menu.keepFocus) return finish(false);
          if (items[active]) activate(items[active], inSub ? 'sub' : 'main', active);
          else if (event.key === 'Enter') return finish(false);
          break;
        case 'Tab':
          finish(true);
          return;
        case 'Shift':
        case 'Control':
        case 'Alt':
        case 'Meta':
          return;
        default:
          // Qualquer outra tecla fecha o menu e segue para a tela, como no menu do navegador.
          finish(false);
          return;
      }
      event.preventDefault();
      event.stopPropagation();
    };
    const inside = (target: EventTarget | null) => target instanceof Node && !!rootRef.current?.contains(target);
    const onPointerDown = (event: PointerEvent) => {
      if (!inside(event.target)) finish(false);
    };
    // Só a rolagem da pessoa fecha (roda do mouse ou dedo): a tela pode rolar sozinha até a linha que o
    // botão direito acabou de selecionar, e isso não pode fechar o menu que está abrindo.
    const onScroll = (event: Event) => {
      if (!inside(event.target)) finish(false);
    };
    const onLeave = () => finish(false);
    window.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('wheel', onScroll, { capture: true, passive: true });
    window.addEventListener('touchmove', onScroll, { capture: true, passive: true });
    window.addEventListener('resize', onLeave);
    window.addEventListener('blur', onLeave);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('wheel', onScroll, true);
      window.removeEventListener('touchmove', onScroll, true);
      window.removeEventListener('resize', onLeave);
      window.removeEventListener('blur', onLeave);
    };
  }, [activate, finish, main, menu.keepFocus, sub]);

  const renderLines = (lines: Line[], level: 'main' | 'sub', activeIndex: number) => {
    let index = -1;
    return lines.map((line, position) => {
      if (!isItem(line)) return <div key={`sep-${position}`} role="separator" className="my-1 h-px bg-slate-200" />;
      index += 1;
      const itemIndex = index;
      const Icon = line.checked ? Check : line.icon;
      const expanded = level === 'main' && sub?.parent === itemIndex;
      const active = itemIndex === activeIndex || expanded;
      return (
        <button
          key={`${position}-${line.label}`}
          type="button"
          role={line.checked !== undefined ? 'menuitemcheckbox' : 'menuitem'}
          aria-checked={line.checked !== undefined ? line.checked : undefined}
          aria-disabled={line.disabled || undefined}
          aria-haspopup={line.submenu ? 'menu' : undefined}
          aria-expanded={line.submenu ? expanded : undefined}
          tabIndex={-1}
          data-menu-index={itemIndex}
          onPointerMove={() => {
            if (level === 'main') {
              if (main.active !== itemIndex) setMain(current => ({ ...current, active: itemIndex }));
              if (line.submenu && !expanded && !line.disabled) {
                focusInSub.current = false;
                setSub({ parent: itemIndex, lines: compactMenu<ContextMenuItem>(line.submenu), active: -1 });
              } else if (!line.submenu && sub) setSub(null);
            } else {
              focusInSub.current = true;
              if (sub?.active !== itemIndex) setSub(current => (current ? { ...current, active: itemIndex } : current));
            }
          }}
          onClick={() => activate(line, level, itemIndex)}
          // O contorno de foco global (globals.css, fora das camadas do Tailwind) vence o utilitário: aqui quem mostra
          // o item ativo é o fundo cinza, no mouse e no teclado, como nos menus do sistema operacional.
          style={{ outline: 'none' }}
          className={`flex w-full items-center gap-2.5 whitespace-nowrap px-3 py-1.5 text-left text-sm focus:outline-none ${
            line.disabled ? 'cursor-default text-slate-400' : line.danger ? 'cursor-pointer text-danger' : 'cursor-pointer text-slate-700'
          } ${active && !line.disabled ? 'bg-slate-100' : ''}`}
        >
          {Icon ? (
            <Icon
              aria-hidden="true"
              className={`size-4 shrink-0 ${line.disabled ? 'text-slate-300' : line.danger ? 'text-danger' : line.checked || line.accent ? 'text-primary' : 'text-slate-500'}`}
            />
          ) : (
            <span aria-hidden="true" className="size-4 shrink-0" />
          )}
          <span className="min-w-0 flex-1 truncate">{line.label}</span>
          {line.shortcut && (
            <span className={`pl-6 text-xs ${line.disabled ? 'text-slate-300' : line.danger ? 'text-danger' : 'text-slate-500'}`}>
              {formatShortcut(line.shortcut, mac)}
            </span>
          )}
          {line.submenu && <ChevronRight aria-hidden="true" className="-mr-1 size-4 shrink-0 text-slate-400" />}
        </button>
      );
    });
  };

  const surface =
    'fixed z-[1000] max-h-[calc(100vh-16px)] min-w-56 max-w-sm overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg shadow-brand-950/15';
  return (
    <div
      ref={rootRef}
      data-context-menu
      onContextMenu={event => event.preventDefault()}
      // O clique não tira o foco de onde ele está (o campo, quando o menu abriu de um campo).
      onMouseDown={event => event.preventDefault()}
    >
      <div
        ref={mainRef}
        role="menu"
        aria-label={menu.title ?? 'Menu'}
        className={surface}
        style={{ left: mainPos?.left ?? menu.point.x, top: mainPos?.top ?? menu.point.y, visibility: mainPos ? 'visible' : 'hidden' }}
      >
        {menu.title && (
          <div
            role="presentation"
            className="mb-1 max-w-sm truncate border-b border-slate-200 px-3 pb-2 pt-1.5 text-xs font-semibold text-slate-500"
          >
            {menu.title}
          </div>
        )}
        {renderLines(main.lines, 'main', main.active)}
      </div>
      {sub && (
        <div
          ref={subRef}
          role="menu"
          aria-label={itemsOf(main.lines)[sub.parent]?.label}
          className={surface}
          style={{ left: subPos?.left ?? 0, top: subPos?.top ?? 0, visibility: subPos ? 'visible' : 'hidden' }}
        >
          {renderLines(sub.lines, 'sub', sub.active)}
        </div>
      )}
    </div>
  );
}

function firstEnabled(lines: Line[]) {
  return nextEnabled(
    itemsOf(lines).map(item => !!item.disabled),
    -1,
    1,
  );
}
