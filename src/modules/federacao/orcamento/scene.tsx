'use client';
import './visualizador.css';
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type * as ThreeNS from 'three';
import {
  BoxSelect,
  ChevronDown,
  ChevronRight,
  Crosshair,
  Focus,
  Grid3x3,
  Keyboard,
  Layers,
  Maximize,
  Maximize2,
  Minimize,
  RotateCcw,
  Ruler,
  Trash2,
  X,
} from 'lucide-react';
import {
  storeyElevations,
  type OrcamentoElementRow,
  type OrcamentoModel,
  type OrcamentoSelection,
  type OrcamentoStorey,
} from '@/domain/orcamento-models';
import { ElementPanel } from './element-panel';
import { FilterPanel, type FilterChoice } from './filter-panel';
import { downloadGeometry } from './geometry';
import { CORES_ENCAIXE, formatarArea, formatarMetros, type EstadoMedicao, type ModoMedicao } from './medicao-regras';
import { faixaDosNiveis, prioridadeDaDisciplina, type Nivel } from './niveis';
import { SelectionPanel } from './selection-panel';
import { digitando } from './digitando';
// Do visualizador só os tipos: o módulo traz `three` e o That Open, e só entra pelo `import()` da montagem da cena.
// Um import de valor aqui põe as duas bibliotecas no JavaScript de entrada da página.
import type { EstiloModelo, MapaElementos, ModoOcultos, Selecionado, Visualizador } from './visualizador';

/**
 * Os modelos do Orçamento 4D da obra na mesma cena, com o painel de modelos (liga/desliga, cor e opacidade), a caixa
 * de corte (também de um pavimento a outro), a medição (distância e área, com trava ortogonal), o filtro de
 * elementos, a seleção de um ou de vários elementos com o resumo e o relatório em Excel, os níveis, a grade e a tela
 * cheia. Veio do Orçamento 4D (app/src/components/Viewer3D.tsx); a diferença é de onde saem os dados: lá o navegador
 * fala com o banco, aqui tudo passa pelas rotas `/api/ifc/orcamento`, que conferem o acesso do Obra 360.
 *
 * Desde 04/12/2026 (sugestões da equipe da Takt), cada disciplina só é baixada e aberta quando é ligada: abrir as 19
 * do Tauá de uma vez travava o navegador. O que fica ligado é lembrado neste navegador, por obra; na primeira visita
 * abre só a Arquitetura.
 */

// Preferências de visualização: só no navegador de cada pessoa.
const styleKey = (modelId: string) => `obra360:federado:estilo:${modelId}`;
const enabledKey = (workId: string) => `obra360:federado:ligados:${workId}`;
const HIDDEN_MODE_KEY = 'obra360:federado:ocultos';
const GRID_KEY = 'obra360:federado:grade';
const LEVELS_KEY = 'obra360:federado:niveis';

function readItem(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function writeItem(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* sem armazenamento: vale só nesta sessão */
  }
}
function readStyle(modelId: string): EstiloModelo | null {
  try {
    const value = readItem(styleKey(modelId));
    if (!value) return null;
    const parsed = JSON.parse(value) as Partial<EstiloModelo>;
    const opacidade = Number(parsed.opacidade);
    return {
      cor: typeof parsed.cor === 'string' && /^#[0-9a-f]{6}$/i.test(parsed.cor) ? parsed.cor : null,
      opacidade: Number.isFinite(opacidade) ? Math.min(1, Math.max(0.1, opacidade)) : 1,
    };
  } catch {
    return null;
  }
}
/** Disciplinas ligadas da última vez nesta obra; na primeira visita, só a Arquitetura (ou a Estrutura). */
function readEnabled(workId: string, models: OrcamentoModel[]): Set<string> {
  const withGeometry = models.filter(model => model.parts > 0);
  try {
    const raw = readItem(enabledKey(workId));
    if (raw) {
      const ids = JSON.parse(raw) as unknown;
      if (Array.isArray(ids)) return new Set(withGeometry.filter(model => ids.includes(model.id)).map(model => model.id));
    }
  } catch {
    /* preferência corrompida: volta ao padrão */
  }
  const first =
    withGeometry.find(model => prioridadeDaDisciplina(model.discipline) === 0) ??
    withGeometry.find(model => prioridadeDaDisciplina(model.discipline) === 1);
  return new Set(first ? [first.id] : []);
}
const NO_STYLE: EstiloModelo = { cor: null, opacidade: 1 };
const NO_MEASURES: EstadoMedicao = { medidas: [], areas: [], emAndamento: false, pontosArea: 0 };

/** Modelos baixados e abertos ao mesmo tempo (cada um ocupa um worker do Fragments). */
const MODELS_IN_PARALLEL = 3;

interface Box {
  min: [number, number, number];
  max: [number, number, number];
}
const fromBox = (box: ThreeNS.Box3): Box => ({ min: box.min.toArray(), max: box.max.toArray() });
// Y é a altura no 3D (Fragments/three.js)
const AXES = [
  { i: 1, name: 'Altura', color: '#22c55e' },
  { i: 0, name: 'Comprimento', color: '#ef4444' },
  { i: 2, name: 'Largura', color: '#2563eb' },
] as const;
const meters = (value: number) => value.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const megabytes = (bytes: number) => `${Math.max(1, Math.round(bytes / 1048576)).toLocaleString('pt-BR')} MB`;
const message = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));
const revisionOf = (model: OrcamentoModel) => `${model.revision}:${model.parts}`;
const toMap = (items: readonly { modelId?: string; modeloId?: string; expressId: number }[]): MapaElementos => {
  const out: MapaElementos = {};
  for (const item of items) {
    const id = item.modelId ?? item.modeloId ?? '';
    (out[id] ??= new Set()).add(item.expressId);
  }
  return out;
};

const SHORTCUTS: [string, string][] = [
  ['C', 'liga/desliga a caixa de corte'],
  ['M', 'medir distância'],
  ['A', 'medir área'],
  ['O', 'trava ortogonal da medição'],
  ['N', 'mostra os níveis'],
  ['G', 'grade do chão'],
  ['F', 'tela cheia'],
  ['Ctrl+Z', 'desfaz o último ponto ou medida'],
  ['Esc', 'cancela a medida ou limpa a seleção'],
  ['Shift+clique', 'soma elementos à seleção (Ctrl ou ⌘ também)'],
];

export function OrcamentoScene({ workId, workName, models }: { workId: string; workName: string; models: OrcamentoModel[] }) {
  const root = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const viewer = useRef<Visualizador | null>(null);
  const three = useRef<typeof ThreeNS | null>(null);
  const [ready, setReady] = useState(false);
  const [unsupported, setUnsupported] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // --- disciplinas: ligadas (lembradas por obra), carregando e carregadas
  const withGeometry = useMemo(() => models.filter(model => model.parts > 0), [models]);
  const [enabled, setEnabled] = useState<Set<string>>(() => readEnabled(workId, models));
  const [loaded, setLoaded] = useState<Set<string>>(new Set());
  const [progress, setProgress] = useState<Record<string, number>>({});
  const loadedRevision = useRef(new Map<string, string>());
  const inFlight = useRef(new Set<string>());
  const queue = useRef<OrcamentoModel[]>([]);
  const running = useRef(0);
  const framed = useRef(false);
  const controller = useRef(new AbortController());
  const enabledRef = useRef(enabled);
  // declarado antes dos efeitos de carga: quando eles rodam, a referência já tem as disciplinas ligadas atuais
  useEffect(() => {
    enabledRef.current = enabled;
  }, [enabled]);

  const [styles, setStyles] = useState<Record<string, EstiloModelo>>(() =>
    Object.fromEntries(models.map(model => [model.id, readStyle(model.id)]).filter(([, style]) => style)),
  );
  const [panelOpen, setPanelOpen] = useState<boolean | null>(null);
  const open = panelOpen ?? true;
  const [hiddenMode, setHiddenMode] = useState<ModoOcultos>(() =>
    readItem(HIDDEN_MODE_KEY) === 'transparente' ? 'transparente' : 'oculto',
  );

  // --- caixa de corte (referencial da caixa, em metros)
  const [limits, setLimits] = useState<Box | null>(null);
  const [cut, setCut] = useState<Box | null>(null);
  const [cutOpen, setCutOpen] = useState(false);
  const [noSelection, setNoSelection] = useState(false);
  const [preparingCut, setPreparingCut] = useState(false);
  const [levelFrom, setLevelFrom] = useState('');
  const [levelTo, setLevelTo] = useState('');

  // --- medição
  const [measuring, setMeasuring] = useState(false);
  const [measureMode, setMeasureMode] = useState<ModoMedicao>('distancia');
  const [ortho, setOrtho] = useState(false);
  const [measures, setMeasures] = useState<EstadoMedicao>(NO_MEASURES);

  // --- vista: níveis, grade, tela cheia, atalhos
  const [storeys, setStoreys] = useState<OrcamentoStorey[]>([]);
  const [levels, setLevels] = useState<Nivel[] | null>(null);
  const [showLevels, setShowLevels] = useState(() => readItem(LEVELS_KEY) === '1');
  const [showGrid, setShowGrid] = useState(() => readItem(GRID_KEY) !== '0');
  const [fullscreen, setFullscreen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  // --- seleção e filtro
  const [selection, setSelection] = useState<Selecionado[]>([]);
  const [selectionOrigin, setSelectionOrigin] = useState('');
  const [selectionData, setSelectionData] = useState<{ data: OrcamentoSelection | null; error: string }>({ data: null, error: '' });
  const [isolated, setIsolated] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [filtering, setFiltering] = useState(false);
  const selectionRequest = useRef(0);

  const report = (cause: unknown) => setError(message(cause));
  const hasLoaded = loaded.size > 0;
  const idle = !ready || !hasLoaded;
  const disciplineOf = useMemo(() => new Map(models.map(model => [model.id, model.discipline])), [models]);
  const elevations = useMemo(() => storeyElevations(storeys), [storeys]);

  // ---------------------------------------------------------------------------------------------------------------
  // Visualizador
  // ---------------------------------------------------------------------------------------------------------------
  useEffect(() => {
    let stopped = false;
    let created: Visualizador | undefined;
    const revisions = loadedRevision.current;
    const flying = inFlight.current;
    // um controlador por montagem: o modo estrito do React monta, desmonta e monta de novo, e um controlador já
    // cancelado faria todo download morrer antes de começar
    const abort = new AbortController();
    controller.current = abort;
    // three e o That Open só entram no navegador, e só quando a cena é aberta
    void Promise.all([import('./visualizador'), import('three')])
      .then(([module, threeModule]) => {
        if (stopped || !host.current) return;
        try {
          created = new module.Visualizador(host.current);
        } catch {
          setUnsupported(true);
          return;
        }
        created.onSelecao = itens => {
          setSelection(itens);
          setSelectionOrigin(itens.length > 1 ? 'Selecionados no 3D com Shift+clique' : '');
          setSelectionData({ data: null, error: '' });
        };
        created.onCorteAlterado = box => setCut(box ? fromBox(box) : null);
        created.onMedidas = setMeasures;
        void created.setModoOcultos(readItem(HIDDEN_MODE_KEY) === 'transparente' ? 'transparente' : 'oculto').catch(report);
        created.setGrade(readItem(GRID_KEY) !== '0');
        three.current = threeModule;
        viewer.current = created;
        setReady(true);
      })
      .catch(() => {
        if (!stopped) setError('Não foi possível iniciar o visualizador. Recarregue a página.');
      });
    return () => {
      stopped = true;
      abort.abort();
      created?.dispose();
      viewer.current = null;
      revisions.clear();
      flying.clear();
      // as cargas da montagem anterior terminam sozinhas (sinal cancelado) e devolvem a vaga em `running`
      queue.current = [];
      framed.current = false;
      setReady(false);
    };
  }, []);

  // pavimentos (elevação do IFC): níveis, recorte de um pavimento a outro e ordem das tabelas
  useEffect(() => {
    const abort = new AbortController();
    fetch(`/api/ifc/orcamento/pavimentos?workId=${encodeURIComponent(workId)}`, { cache: 'no-store', signal: abort.signal })
      .then(response => (response.ok ? (response.json() as Promise<{ storeys?: OrcamentoStorey[] }>) : { storeys: [] }))
      .then(body => setStoreys(body.storeys ?? []))
      .catch(() => undefined); // sem pavimentos: sem níveis, o resto funciona
    return () => abort.abort();
  }, [workId]);

  // ---------------------------------------------------------------------------------------------------------------
  // Carregamento sob demanda: só as disciplinas ligadas são baixadas e abertas, três de cada vez
  // ---------------------------------------------------------------------------------------------------------------
  const pump = () => {
    const view = viewer.current;
    if (!view) return;
    while (running.current < MODELS_IN_PARALLEL && queue.current.length) {
      const model = queue.current.shift()!;
      // desligada enquanto esperava a vez: fica para quando for ligada de novo
      if (!enabledRef.current.has(model.id) || inFlight.current.has(model.id)) continue;
      running.current++;
      inFlight.current.add(model.id);
      void loadOne(view, model).finally(() => {
        running.current--;
        inFlight.current.delete(model.id);
        setProgress(current => {
          const next = { ...current };
          delete next[model.id];
          return next;
        });
        pump();
        if (!inFlight.current.size && !queue.current.length) void afterLoads(view);
      });
    }
  };

  const loadOne = async (view: Visualizador, model: OrcamentoModel) => {
    const signal = controller.current.signal;
    setProgress(current => ({ ...current, [model.id]: 0 }));
    try {
      const bytes = await downloadGeometry(workId, model, signal, fraction => {
        if (!signal.aborted) setProgress(current => ({ ...current, [model.id]: fraction }));
      });
      if (signal.aborted || viewer.current !== view) return;
      setProgress(current => ({ ...current, [model.id]: 1 }));
      const saved = readStyle(model.id);
      if (saved) await view.setEstiloModelo(model.id, saved);
      // desligada durante o download: entra escondida (fica pronta para quando for ligada)
      if (!enabledRef.current.has(model.id)) await view.setVisivelModelo(model.id, false);
      await view.carregar(model.id, bytes);
      loadedRevision.current.set(model.id, revisionOf(model));
      setLoaded(current => new Set(current).add(model.id));
      // guarda-corpos, escadas...: o clique numa peça seleciona o conjunto
      const query = new URLSearchParams({ workId, modeloId: model.id });
      void fetch(`/api/ifc/orcamento/conjuntos?${query}`, { cache: 'no-store', signal })
        .then(response => (response.ok ? (response.json() as Promise<{ pairs?: [number, number][] }>) : { pairs: [] }))
        .then(body => {
          if (body.pairs?.length) return view.setConjuntos(model.id, body.pairs);
        })
        .catch(() => undefined); // sem os conjuntos, o clique seleciona a peça
    } catch (cause) {
      if (!signal.aborted) setError(`${model.discipline}: ${message(cause)}`);
    }
  };

  /** Depois de uma leva: enquadra na primeira vez e atualiza os limites da caixa de corte (podem ter crescido). */
  const afterLoads = async (view: Visualizador) => {
    if (viewer.current !== view) return;
    if (!framed.current && view.modelosCarregados().length) {
      framed.current = true;
      await view.enquadrarTudo();
    }
    if (view.caixaCorte()) {
      const next = await view.limitesDoCorte();
      if (next && viewer.current === view) setLimits(fromBox(next));
    }
  };

  // a lista de modelos (revisão nova no Orçamento 4D) ou as ligadas mudaram: descarta o velho e enfileira o que falta
  const modelsKey = withGeometry.map(model => `${model.id}:${revisionOf(model)}`).join('|');
  const enabledKeyValue = [...enabled].sort().join('|');
  useEffect(() => {
    const view = viewer.current;
    if (!ready || !view) return;
    void (async () => {
      const byId = new Map(withGeometry.map(model => [model.id, model]));
      for (const id of view.modelosCarregados()) {
        const model = byId.get(id);
        if (model && loadedRevision.current.get(id) === revisionOf(model)) continue;
        if (inFlight.current.has(id)) continue;
        await view.remover(id); // saiu da lista ou recebeu revisão nova
        loadedRevision.current.delete(id);
        setLoaded(current => {
          const next = new Set(current);
          next.delete(id);
          return next;
        });
      }
      const carregados = new Set(view.modelosCarregados());
      for (const model of withGeometry)
        if (
          enabledRef.current.has(model.id) &&
          !carregados.has(model.id) &&
          !inFlight.current.has(model.id) &&
          !queue.current.includes(model)
        )
          queue.current.push(model);
      pump();
    })().catch(report);
    // a lista é descrita por `modelsKey` e as ligadas por `enabledKeyValue`
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modelsKey, enabledKeyValue, ready, workId]);

  const saveEnabled = (next: Set<string>) => {
    setEnabled(next);
    writeItem(enabledKey(workId), JSON.stringify([...next]));
  };
  const toggle = (id: string) => {
    const next = new Set(enabled);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    saveEnabled(next);
    viewer.current?.setVisivelModelo(id, next.has(id)).catch(report);
  };
  const setAll = (on: boolean) => {
    const next = new Set(on ? withGeometry.map(model => model.id) : []);
    saveEnabled(next);
    for (const model of withGeometry) viewer.current?.setVisivelModelo(model.id, on).catch(report);
  };
  const missingBytes = withGeometry.filter(model => !loaded.has(model.id)).reduce((sum, model) => sum + model.byteSize, 0);

  const changeStyle = (id: string, patch: Partial<EstiloModelo>) => {
    const next = { ...(styles[id] ?? NO_STYLE), ...patch };
    const plain = !next.cor && next.opacidade >= 1;
    setStyles(current => ({ ...current, [id]: next }));
    writeItem(styleKey(id), plain ? null : JSON.stringify(next));
    viewer.current?.setEstiloModelo(id, plain ? null : next).catch(report);
  };
  const reset = () => {
    for (const model of models) writeItem(styleKey(model.id), null);
    setStyles({});
    viewer.current?.resetarEstilos().catch(report);
  };
  const changeHiddenMode = (mode: ModoOcultos) => {
    setHiddenMode(mode);
    writeItem(HIDDEN_MODE_KEY, mode);
    viewer.current?.setModoOcultos(mode).catch(report);
  };

  // ---------------------------------------------------------------------------------------------------------------
  // Caixa de corte
  // ---------------------------------------------------------------------------------------------------------------
  const applyCut = (box: Box | null) => {
    const api = three.current;
    setCut(box);
    if (!api) return;
    viewer.current?.setCaixaCorte(box ? new api.Box3(new api.Vector3(...box.min), new api.Vector3(...box.max)) : null);
  };
  /** Limites no referencial da caixa (girada com o prédio); na primeira vez lê a geometria, o que leva um instante. */
  const prepareLimits = async () => {
    const view = viewer.current;
    if (!view) return null;
    setPreparingCut(true);
    try {
      return await view.limitesDoCorte();
    } finally {
      if (viewer.current === view) setPreparingCut(false);
    }
  };
  const turnCutOn = async () => {
    const next = await prepareLimits().catch(cause => {
      report(cause);
      return null;
    });
    if (!next) return;
    setLimits(fromBox(next));
    // no celular o painel aberto cobriria o 3D: começa recolhido (as alças continuam no modelo)
    setCutOpen(window.innerWidth > 900);
    applyCut(fromBox(next));
  };
  const turnCutOff = () => {
    applyCut(null);
    setCutOpen(false);
    setLevelFrom('');
    setLevelTo('');
  };
  const fitToSelection = async () => {
    const view = viewer.current;
    const next = await prepareLimits().catch(cause => {
      report(cause);
      return null;
    });
    const box = await view?.caixaDaSelecao().catch(() => null);
    setNoSelection(!box);
    if (!box || !next) return;
    setLimits(fromBox(next));
    applyCut(fromBox(box.intersect(next)));
  };
  const changeRange = (axis: number, from: number, to: number) => {
    if (!cut) return;
    const next: Box = { min: [...cut.min], max: [...cut.max] };
    next.min[axis] = from;
    next.max[axis] = to;
    applyCut(next);
  };
  /** De um pavimento a outro (pé-direito duplo): a altura da caixa vai do piso do primeiro ao teto do último. */
  const changeLevels = (from: string, to: string) => {
    setLevelFrom(from);
    setLevelTo(to);
    if (!cut || !limits || !levels?.length || (from === '' && to === '')) return;
    const a = Number(from === '' ? to : from),
      b = Number(to === '' ? from : to);
    const [low, high] = faixaDosNiveis(levels, a, b, limits.min[1], limits.max[1]);
    changeRange(1, low, high);
  };

  // ---------------------------------------------------------------------------------------------------------------
  // Medição
  // ---------------------------------------------------------------------------------------------------------------
  const turnMeasuring = (on: boolean, mode?: ModoMedicao) => {
    setMeasuring(on);
    if (mode) {
      setMeasureMode(mode);
      viewer.current?.setModoMedicao(mode);
    }
    viewer.current?.setMedicao(on);
  };
  const changeMeasureMode = (mode: ModoMedicao) => {
    setMeasureMode(mode);
    viewer.current?.setModoMedicao(mode);
  };
  const changeOrtho = (on: boolean) => {
    setOrtho(on);
    viewer.current?.setOrtogonal(on).catch(report);
  };

  // ---------------------------------------------------------------------------------------------------------------
  // Níveis e grade
  // ---------------------------------------------------------------------------------------------------------------
  const cutOn = !!cut;
  const loadedKey = [...loaded].sort().join('|');
  useEffect(() => {
    const view = viewer.current;
    if (!ready || !view) return;
    let stopped = false;
    void (async () => {
      if ((!showLevels && !cutOn) || !storeys.length || !loadedKey) {
        await view.mostrarNiveis(null);
        return;
      }
      const pavs = storeys
        .filter(storey => storey.elevation !== null)
        .map(storey => ({
          modeloId: storey.modelId,
          nome: storey.name,
          elevacao: storey.elevation!,
          prioridade: prioridadeDaDisciplina(disciplineOf.get(storey.modelId) ?? ''),
        }));
      const next = await view.calcularNiveis(pavs);
      if (stopped) return;
      setLevels(next);
      await view.mostrarNiveis(showLevels ? next : null);
    })().catch(report);
    return () => {
      stopped = true;
    };
    // os modelos à mostra mudam o contorno dos níveis (enabledKeyValue)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, showLevels, cutOn, storeys, loadedKey, enabledKeyValue]);

  const toggleLevels = () => {
    const next = !showLevels;
    setShowLevels(next);
    writeItem(LEVELS_KEY, next ? '1' : '0');
  };
  const toggleGrid = () => {
    const next = !showGrid;
    setShowGrid(next);
    writeItem(GRID_KEY, next ? '1' : '0');
    viewer.current?.setGrade(next);
  };

  // tela cheia: a cena inteira (3D e painéis)
  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === root.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);
  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else void root.current?.requestFullscreen?.().catch(() => setNotice('O navegador não liberou a tela cheia.'));
  };

  // ---------------------------------------------------------------------------------------------------------------
  // Seleção e filtro
  // ---------------------------------------------------------------------------------------------------------------
  const fetchSelection = async (body: unknown): Promise<OrcamentoSelection> => {
    const response = await fetch('/api/ifc/orcamento/elementos', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
    });
    const result = (await response.json().catch(() => ({}))) as Partial<OrcamentoSelection> & { error?: unknown };
    if (!response.ok) throw new Error(typeof result.error === 'string' ? result.error : 'Não foi possível ler os elementos.');
    return { rows: result.rows ?? [], sums: result.sums ?? [] };
  };

  // vários elementos selecionados no 3D (ou refinados): lê os dados deles para o resumo
  const selectionKey = selection.length > 1 && !selectionData.data && !selectionData.error ? selection : null;
  useEffect(() => {
    if (!selectionKey) return;
    const request = ++selectionRequest.current;
    const timer = setTimeout(() => {
      const items: Record<string, number[]> = {};
      for (const item of selectionKey) (items[item.modeloId] ??= []).push(item.expressId);
      fetchSelection({ workId, items })
        .then(data => {
          if (request === selectionRequest.current) setSelectionData({ data, error: '' });
        })
        .catch(cause => {
          if (request === selectionRequest.current) setSelectionData({ data: null, error: message(cause) });
        });
    }, 250);
    return () => clearTimeout(timer);
  }, [selectionKey, workId]);

  const applyFilter = async (choice: FilterChoice, isolate: boolean) => {
    const view = viewer.current;
    if (!view) return;
    setFiltering(true);
    setError('');
    const request = ++selectionRequest.current;
    try {
      const models = withGeometry.filter(model => enabled.has(model.id) && loaded.has(model.id)).map(model => model.id);
      const data = await fetchSelection({ workId, filter: { models, group: choice.group, storey: choice.storey, text: choice.text } });
      if (request !== selectionRequest.current || viewer.current !== view) return;
      const label = [choice.group, choice.storey, choice.text && `“${choice.text}”`].filter(Boolean).join(' · ') || 'todos os elementos';
      if (!data.rows.length) {
        setNotice(`Nenhum elemento com o filtro ${label} nas disciplinas ligadas.`);
        return;
      }
      const map = toMap(data.rows);
      await view.selecionarVarios(map);
      if (isolate) await view.isolar(map);
      else if (isolated) await view.isolar(null);
      setIsolated(isolate);
      setSelection(data.rows.map(row => ({ modeloId: row.modelId, expressId: row.expressId })));
      setSelectionOrigin(`Filtro: ${label}`);
      setSelectionData({ data, error: '' });
      setNotice('');
      void view.enquadrarSelecao();
    } catch (cause) {
      if (request === selectionRequest.current) setNotice(message(cause));
    } finally {
      setFiltering(false);
    }
  };

  const narrow = (rows: OrcamentoElementRow[], label: string) => {
    const view = viewer.current;
    if (!view) return;
    const map = toMap(rows);
    void view.selecionarVarios(map);
    if (isolated) void view.isolar(map);
    const items = rows.map(row => ({ modeloId: row.modelId, expressId: row.expressId }));
    setSelection(items);
    setSelectionOrigin(current => `${current || 'Seleção'} › ${label}`);
    setSelectionData({ data: null, error: '' });
    if (items.length === 1) setSelectionOrigin('');
  };

  const changeIsolation = (on: boolean) => {
    const view = viewer.current;
    if (!view) return;
    setIsolated(on);
    void view.isolar(on ? toMap(selection) : null);
  };

  const clearSelection = () => {
    selectionRequest.current++;
    setSelection([]);
    setSelectionOrigin('');
    setSelectionData({ data: null, error: '' });
    viewer.current?.selecionar(null).catch(report);
    if (isolated) {
      setIsolated(false);
      viewer.current?.isolar(null).catch(report);
    }
  };

  // filtro: grupos e pavimentos das disciplinas ligadas e já abertas
  const filterModels = withGeometry.filter(model => enabled.has(model.id) && loaded.has(model.id));
  const filterGroups = useMemo(() => {
    const totals = new Map<string, number>();
    for (const model of filterModels)
      for (const [name, total] of Object.entries(model.groups)) totals.set(name, (totals.get(name) ?? 0) + total);
    return [...totals].sort((a, b) => a[0].localeCompare(b[0], 'pt-BR'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadedKey, enabledKeyValue, models]);
  const filterStoreys = useMemo(() => {
    const ids = new Set(filterModels.map(model => model.id));
    const names = [...new Set(storeys.filter(storey => ids.has(storey.modelId)).map(storey => storey.name))];
    return names.sort(
      (a, b) =>
        (elevations.get(a) ?? Number.POSITIVE_INFINITY) - (elevations.get(b) ?? Number.POSITIVE_INFINITY) ||
        a.localeCompare(b, 'pt-BR', { numeric: true }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadedKey, enabledKeyValue, storeys, elevations]);

  // ---------------------------------------------------------------------------------------------------------------
  // Atalhos de teclado (fora dos campos de texto); Ctrl+Z, Enter e Backspace da medição ficam no visualizador
  // ---------------------------------------------------------------------------------------------------------------
  const keys = useRef<Record<string, () => void>>({});
  useEffect(() => {
    keys.current = {
      c: () => (cut ? turnCutOff() : !idle && !preparingCut && void turnCutOn()),
      m: () => (measuring && measureMode === 'distancia' ? turnMeasuring(false) : !idle && turnMeasuring(true, 'distancia')),
      a: () => (measuring && measureMode === 'area' ? turnMeasuring(false) : !idle && turnMeasuring(true, 'area')),
      o: () => changeOrtho(!ortho),
      n: toggleLevels,
      g: toggleGrid,
      f: toggleFullscreen,
      escape: () => {
        if (shortcutsOpen) setShortcutsOpen(false);
        else if (!measuring) clearSelection();
      },
    };
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (digitando(event.target) || event.ctrlKey || event.metaKey || event.altKey) return;
      const action = keys.current[event.key.toLowerCase()];
      if (!action) return;
      if (event.key !== 'Escape') event.preventDefault();
      action();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const loadingCount = Object.keys(progress).length;
  const loadingText = Object.entries(progress)
    .map(([id, fraction]) => `${disciplineOf.get(id) ?? ''} ${fraction >= 1 ? 'abrindo' : `${Math.round(fraction * 100)}%`}`)
    .join(' · ');
  const single = selection.length === 1 ? selection[0] : null;
  const allOn = withGeometry.length > 0 && withGeometry.every(model => enabled.has(model.id));

  return (
    <div ref={root} className={`f3d h-full w-full ${fullscreen ? 'cheia' : ''}`} data-tour="federado-cena">
      <div
        ref={host}
        className="f3d-canvas"
        role="img"
        aria-label="Modelo federado em 3D. Arraste para orbitar, role para aproximar e clique numa peça para ver os dados dela."
      />
      {unsupported && <div className="f3d-vazio">WebGL não está disponível neste navegador: o modelo 3D não pode ser exibido.</div>}
      {!unsupported && ready && withGeometry.length === 0 && (
        <div className="f3d-vazio">Os modelos desta obra ainda não têm geometria gravada no Orçamento 4D.</div>
      )}
      {!unsupported && ready && withGeometry.length > 0 && enabled.size === 0 && !loadingCount && (
        <div className="f3d-vazio">Ligue no painel Modelos as disciplinas que quer ver. Cada uma é baixada só quando é ligada.</div>
      )}
      <div className="f3d-esquerda">
        <div className="f3d-painel f3d-modelos" data-tour="federado-modelos">
          <button type="button" className="f3d-titulo" aria-expanded={open} onClick={() => setPanelOpen(!open)}>
            {open ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />}
            <strong>Modelos</strong>{' '}
            <span className="f3d-meta">
              {enabled.size} de {withGeometry.length} ligados
            </span>
          </button>
          {open && withGeometry.length > 0 && (
            <div className="f3d-acoes f3d-acoes-topo">
              <button
                type="button"
                disabled={!ready || allOn}
                onClick={() => setAll(true)}
                title={
                  missingBytes
                    ? `Liga todas; as que ainda não foram abertas somam ${megabytes(missingBytes)} na primeira vez`
                    : 'Liga todas'
                }
              >
                Ligar todas
              </button>
              <button type="button" disabled={!ready || enabled.size === 0} onClick={() => setAll(false)}>
                Desligar todas
              </button>
            </div>
          )}
          {open &&
            models.map(model => {
              const style = styles[model.id] ?? NO_STYLE;
              const shown = enabled.has(model.id);
              const missing = model.parts === 0;
              const percent = Math.round(style.opacidade * 100);
              const fraction = progress[model.id];
              return (
                <div key={model.id} className={`f3d-camada ${missing ? 'sem-geometria' : ''}`}>
                  <label
                    title={`${model.discipline} — ${model.file}${
                      missing
                        ? ' (sem geometria no Orçamento 4D)'
                        : !loaded.has(model.id)
                          ? ` · ${megabytes(model.byteSize)} para baixar na primeira vez`
                          : shown
                            ? ''
                            : hiddenMode === 'oculto'
                              ? ' (oculta, não clicável)'
                              : ' (transparente, não clicável)'
                    }`}
                  >
                    <input type="checkbox" checked={shown && !missing} disabled={missing || !ready} onChange={() => toggle(model.id)} />
                    <span className="f3d-camada-nome">{model.discipline}</span>
                    {fraction !== undefined && (
                      <span className="f3d-carregando" role="status">
                        {fraction >= 1 ? 'abrindo' : `${Math.round(fraction * 100)}%`}
                      </span>
                    )}
                  </label>
                  <input
                    type="color"
                    value={style.cor ?? '#cbd5e1'}
                    title="Cor do modelo"
                    aria-label={`Cor de ${model.discipline}`}
                    disabled={missing}
                    className={style.cor ? '' : 'sem-cor'}
                    onChange={event => changeStyle(model.id, { cor: event.target.value })}
                  />
                  <input
                    type="range"
                    min={0.1}
                    max={1}
                    step={0.05}
                    value={style.opacidade}
                    disabled={missing}
                    aria-label={`Opacidade de ${model.discipline}`}
                    title={`Opacidade ${percent}%${style.opacidade < 1 ? ' (o clique atravessa para o que está opaco atrás)' : ''}`}
                    onChange={event => changeStyle(model.id, { opacidade: Number(event.target.value) })}
                  />
                  <span className="f3d-meta f3d-pct">{percent}%</span>
                </div>
              );
            })}
          {models.length === 0 && <span className="f3d-meta">Nenhum modelo pronto</span>}
          {open && models.length > 0 && (
            <label
              className="f3d-opcao"
              title="Desmarcada, a disciplina não pega o clique: dá para selecionar o que está embutido nela (eletroduto na parede, por exemplo). Com a opacidade abaixo de 100%, o clique também a atravessa quando há algo opaco atrás."
            >
              <input
                type="checkbox"
                checked={hiddenMode === 'oculto'}
                onChange={event => changeHiddenMode(event.target.checked ? 'oculto' : 'transparente')}
              />
              <span>Desmarcadas somem em vez de ficar transparentes</span>
            </label>
          )}
          {open && (
            <div className="f3d-acoes">
              <button type="button" disabled={idle} onClick={() => void viewer.current?.recentralizar()}>
                Enquadrar tudo
              </button>
              <button type="button" disabled={idle} onClick={reset} title="Volta cores e opacidade ao original">
                <RotateCcw size={13} aria-hidden /> Resetar cores
              </button>
            </div>
          )}
        </div>

        <div className={`f3d-painel f3d-corte ${cut ? 'ativo' : ''}`} data-tour="federado-corte">
          <div className="f3d-linha-titulo">
            <button
              type="button"
              className="f3d-titulo"
              onClick={() => (cut ? setCutOpen(!cutOpen) : void turnCutOn())}
              disabled={!cut && (idle || preparingCut)}
              title="Recorta o modelo por uma caixa alinhada às paredes do prédio: arraste as bolinhas nas faces ou use as barras (atalho C)"
            >
              {cut ? (
                cutOpen ? (
                  <ChevronDown size={14} aria-hidden />
                ) : (
                  <ChevronRight size={14} aria-hidden />
                )
              ) : (
                <BoxSelect size={14} aria-hidden />
              )}
              <strong>Caixa de corte</strong>
              <kbd className="f3d-tecla">C</kbd>
            </button>
            <label className="f3d-chave" title={cut ? 'Desligar a caixa de corte' : 'Ligar a caixa de corte'}>
              <input
                type="checkbox"
                aria-label="Caixa de corte"
                checked={!!cut}
                disabled={idle || preparingCut}
                onChange={event => (event.target.checked ? void turnCutOn() : turnCutOff())}
              />
            </label>
          </div>
          {preparingCut && <span className="f3d-meta f3d-dica">Alinhando a caixa às paredes do prédio…</span>}
          {cut && cutOpen && limits && (
            <>
              {levels && levels.length > 1 && (
                <div
                  className="f3d-pavimentos"
                  title="Recorta a altura de um pavimento a outro: do piso do primeiro até logo abaixo do piso seguinte ao último"
                >
                  <span>Pavimentos</span>
                  <select aria-label="Do pavimento" value={levelFrom} onChange={event => changeLevels(event.target.value, levelTo)}>
                    <option value="">de…</option>
                    {levels.map((level, index) => (
                      <option key={index} value={index}>
                        {level.nome}
                      </option>
                    ))}
                  </select>
                  <select aria-label="Até o pavimento" value={levelTo} onChange={event => changeLevels(levelFrom, event.target.value)}>
                    <option value="">até…</option>
                    {levels.map((level, index) => (
                      <option key={index} value={index}>
                        {level.nome}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {AXES.map(({ i, name, color }) => {
                const low = limits.min[i],
                  high = limits.max[i];
                const step = Math.max((high - low) / 400, 0.01);
                return (
                  <div key={i} className="f3d-eixo">
                    <div className="f3d-eixo-rotulo">
                      <span>
                        <i style={{ background: color }} />
                        {name}
                      </span>
                      <span className="f3d-meta">
                        {meters(cut.min[i] - low)} a {meters(cut.max[i] - low)} m
                      </span>
                    </div>
                    <div className="f3d-faixa" style={{ '--cor': color } as CSSProperties}>
                      <div
                        className="f3d-faixa-trilho"
                        style={{
                          left: `${((cut.min[i] - low) / (high - low || 1)) * 100}%`,
                          right: `${100 - ((cut.max[i] - low) / (high - low || 1)) * 100}%`,
                        }}
                      />
                      <input
                        type="range"
                        min={low}
                        max={high}
                        step={step}
                        value={cut.min[i]}
                        aria-label={`${name}: início`}
                        onChange={event => changeRange(i, Math.min(Number(event.target.value), cut.max[i] - step), cut.max[i])}
                      />
                      <input
                        type="range"
                        min={low}
                        max={high}
                        step={step}
                        value={cut.max[i]}
                        aria-label={`${name}: fim`}
                        onChange={event => changeRange(i, cut.min[i], Math.max(Number(event.target.value), cut.min[i] + step))}
                      />
                    </div>
                  </div>
                );
              })}
              <div className="f3d-acoes">
                <button type="button" onClick={() => void fitToSelection()} title="Caixa em volta do elemento selecionado no 3D">
                  <Crosshair size={13} aria-hidden /> Ajustar à seleção
                </button>
                <button
                  type="button"
                  onClick={() => {
                    applyCut(limits);
                    setLevelFrom('');
                    setLevelTo('');
                  }}
                  title="Volta a caixa ao tamanho do modelo"
                >
                  <Maximize2 size={13} aria-hidden /> Modelo inteiro
                </button>
              </div>
              {noSelection && <span className="f3d-meta f3d-dica">Clique numa peça do 3D para ajustar a caixa a ela.</span>}
              <span className="f3d-meta f3d-dica so-largo">
                A caixa corta nos três sentidos: as seis bolinhas nas faces movem cada corte (altura, comprimento e largura).
              </span>
            </>
          )}
        </div>

        <div className={`f3d-painel f3d-medicao ${measuring ? 'ativo' : ''}`} data-tour="federado-medir">
          <div className="f3d-linha-titulo">
            <button
              type="button"
              className="f3d-titulo"
              onClick={() => turnMeasuring(!measuring)}
              disabled={!measuring && idle}
              title="Mede a distância entre dois pontos ou a área de um polígono, encaixando em vértices e arestas (atalhos M e A)"
            >
              <Ruler size={14} aria-hidden />
              <strong>Medir</strong>
              {measures.medidas.length + measures.areas.length > 0 && (
                <span className="f3d-meta">{measures.medidas.length + measures.areas.length}</span>
              )}
              <kbd className="f3d-tecla">M</kbd>
            </button>
            <label className="f3d-chave" title={measuring ? 'Desligar a medição (apaga as medidas)' : 'Ligar a medição'}>
              <input
                type="checkbox"
                aria-label="Medir"
                checked={measuring}
                disabled={!measuring && idle}
                onChange={event => turnMeasuring(event.target.checked)}
              />
            </label>
          </div>
          {measuring && (
            <>
              <div className="f3d-segmentos" role="group" aria-label="O que medir">
                {(
                  [
                    ['distancia', 'Distância'],
                    ['area', 'Área'],
                  ] as const
                ).map(([value, label]) => (
                  <button key={value} type="button" aria-pressed={measureMode === value} onClick={() => changeMeasureMode(value)}>
                    {label}
                  </button>
                ))}
              </div>
              <label
                className="f3d-opcao"
                title="Trava a medida no eixo do prédio em que ela mais anda: vertical (altura) ou ao longo das paredes. Evita a medida torta de uma superfície até uma aresta. Atalho O."
              >
                <input type="checkbox" checked={ortho} onChange={event => changeOrtho(event.target.checked)} />
                <span>Ortogonal (trava na vertical ou ao longo das paredes)</span>
              </label>
              <span className="f3d-meta f3d-dica">
                {measureMode === 'area'
                  ? measures.pontosArea
                    ? `${measures.pontosArea} ${measures.pontosArea === 1 ? 'ponto' : 'pontos'}. Feche no primeiro ponto, com duplo clique ou Enter. Backspace tira o último.`
                    : 'Clique nos cantos da área, um por um.'
                  : measures.emAndamento
                    ? 'Clique no segundo ponto. Esc cancela.'
                    : 'Clique em dois pontos do modelo.'}{' '}
                Ctrl+Z desfaz.
              </span>
              <span className="f3d-legenda">
                <span>
                  <i style={{ background: CORES_ENCAIXE.vertice }} />
                  vértice
                </span>
                <span>
                  <i style={{ background: CORES_ENCAIXE.aresta }} />
                  aresta
                </span>
                <span>
                  <i style={{ background: CORES_ENCAIXE.face }} />
                  superfície
                </span>
              </span>
              {measureMode === 'area' && measures.pontosArea >= 3 && (
                <div className="f3d-acoes">
                  <button type="button" onClick={() => viewer.current?.fecharArea()}>
                    Fechar a área
                  </button>
                </div>
              )}
              {measures.medidas.map((measure, index) => (
                <div key={measure.id} className="f3d-medida">
                  <span className="f3d-meta">{index + 1}</span>
                  <b>{formatarMetros(measure.distancia)}</b>
                  <span className="f3d-meta" title="Horizontal (no plano do piso) e vertical (diferença de altura)">
                    H {formatarMetros(measure.horizontal)} · V {formatarMetros(measure.vertical)}
                  </span>
                  <button
                    type="button"
                    onClick={() => viewer.current?.removerMedida(measure.id)}
                    title="Apagar esta medida"
                    aria-label={`Apagar a medida ${index + 1}`}
                  >
                    <X size={12} aria-hidden />
                  </button>
                </div>
              ))}
              {measures.areas.map((area, index) => (
                <div key={area.id} className="f3d-medida">
                  <span className="f3d-meta">A{index + 1}</span>
                  <b>{formatarArea(area.area)}</b>
                  <span className="f3d-meta" title="Perímetro, com o lado que fecha o polígono">
                    perímetro {formatarMetros(area.perimetro)} · {area.vertices} lados
                  </span>
                  <button
                    type="button"
                    onClick={() => viewer.current?.removerMedida(area.id)}
                    title="Apagar esta área"
                    aria-label={`Apagar a área ${index + 1}`}
                  >
                    <X size={12} aria-hidden />
                  </button>
                </div>
              ))}
              {measures.medidas.length + measures.areas.length > 0 && (
                <div className="f3d-acoes">
                  <button type="button" onClick={() => viewer.current?.limparMedidas()}>
                    <Trash2 size={13} aria-hidden /> Limpar medidas
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        <FilterPanel
          open={filterOpen}
          onToggle={() => setFilterOpen(!filterOpen)}
          groups={filterGroups}
          storeys={filterStoreys}
          disabled={idle || filterModels.length === 0}
          busy={filtering}
          onApply={(choice, isolate) => void applyFilter(choice, isolate)}
        />
      </div>

      {single && <ElementPanel workId={workId} selection={single} models={models} onClose={clearSelection} />}
      {selection.length > 1 && (
        <SelectionPanel
          data={selectionData.data}
          error={selectionData.error}
          selected={selection.length}
          origin={selectionOrigin}
          models={models}
          elevations={elevations}
          isolated={isolated}
          workName={workName}
          onIsolate={changeIsolation}
          onFrame={() => void viewer.current?.enquadrarSelecao()}
          onNarrow={narrow}
          onClose={clearSelection}
        />
      )}

      <div className="f3d-ferramentas" role="toolbar" aria-label="Vista" data-tour="federado-ferramentas">
        <button
          type="button"
          aria-pressed={showLevels}
          onClick={toggleLevels}
          disabled={!ready}
          title="Níveis: o contorno de cada pavimento com o nome e a elevação (atalho N)"
          aria-label="Mostrar os níveis"
        >
          <Layers size={18} aria-hidden />
        </button>
        <button
          type="button"
          aria-pressed={showGrid}
          onClick={toggleGrid}
          disabled={!ready}
          title="Grade do chão (atalho G)"
          aria-label="Mostrar a grade"
        >
          <Grid3x3 size={18} aria-hidden />
        </button>
        <button
          type="button"
          aria-pressed={fullscreen}
          onClick={toggleFullscreen}
          title={fullscreen ? 'Sair da tela cheia (F ou Esc)' : 'Tela cheia (atalho F)'}
          aria-label="Tela cheia"
        >
          {fullscreen ? <Minimize size={18} aria-hidden /> : <Maximize size={18} aria-hidden />}
        </button>
        <button
          type="button"
          aria-pressed={shortcutsOpen}
          onClick={() => setShortcutsOpen(!shortcutsOpen)}
          title="Atalhos de teclado"
          aria-label="Atalhos de teclado"
        >
          <Keyboard size={18} aria-hidden />
        </button>
        <button
          type="button"
          data-tour="federado-recentralizar"
          onClick={() => void viewer.current?.recentralizar()}
          disabled={idle}
          title={cut ? 'Recentralizar na caixa de corte' : 'Recentralizar: enquadra todos os modelos visíveis'}
          aria-label="Recentralizar a vista"
        >
          <Focus size={18} aria-hidden />
        </button>
      </div>
      {shortcutsOpen && (
        <div className="f3d-atalhos" role="dialog" aria-label="Atalhos de teclado">
          <div className="f3d-elemento-cabecalho">
            <strong>Atalhos de teclado</strong>
            <button type="button" onClick={() => setShortcutsOpen(false)} aria-label="Fechar">
              <X size={14} aria-hidden />
            </button>
          </div>
          <table>
            <tbody>
              {SHORTCUTS.map(([key, text]) => (
                <tr key={key}>
                  <td>
                    <kbd className="f3d-tecla">{key}</kbd>
                  </td>
                  <td>{text}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="f3d-avisos">
        {loadingCount > 0 && (
          <div className="f3d-status" role="status">
            Carregando {loadingCount === 1 ? 'modelo' : `${loadingCount} modelos`}… <span className="f3d-meta">{loadingText}</span>
          </div>
        )}
        {showLevels && levels !== null && levels.length === 0 && hasLoaded && (
          <div className="f3d-status">Para mostrar os níveis, ligue a Arquitetura ou a Estrutura: eles são posicionados pelas lajes.</div>
        )}
        {isolated && selection.length <= 1 && (
          <div className="f3d-status">
            Mostrando só o resultado do filtro.{' '}
            <button type="button" className="f3d-link" onClick={() => changeIsolation(false)}>
              Mostrar tudo
            </button>
          </div>
        )}
        {notice && (
          <div className="f3d-status" role="status">
            {notice}{' '}
            <button type="button" className="f3d-link" onClick={() => setNotice('')} aria-label="Fechar o aviso">
              <X size={12} aria-hidden />
            </button>
          </div>
        )}
        {error && (
          <div className="f3d-status erro" role="alert">
            {error}{' '}
            <button type="button" className="f3d-link" onClick={() => setError('')} aria-label="Fechar o erro">
              <X size={12} aria-hidden />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
