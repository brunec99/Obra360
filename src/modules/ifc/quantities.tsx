'use client';
import { useEffect, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, Download, Ruler } from 'lucide-react';
import { selectWorkPlanning } from '@/application/use-cases/get-planning';
import { compareStoreys } from '@/domain/storey-order';
import type { XlsxValue } from '@/domain/xlsx-writer';
import { downloadXlsx, fileSlug } from '@/shared/xlsx-download';
import { groupOf } from './groups';
import { usePlanning } from '@/modules/planejamento/planning-provider';
import { Callout, Empty, LoadState, Missing, StatCard } from '@/modules/planejamento/ui';
import { HelpNote } from '@/modules/layout/help-note';
import type { QuantityKind } from './extract-ifc';

interface Distribution {
  nome: string;
  total: number;
}
interface QuantityRow {
  nome: string;
  kind: string;
  unidade: string | null;
  total: number;
  itens: number;
}
interface Summary {
  elementos: number;
  porClasse: Distribution[];
  porPavimento: Distribution[];
  quantidades: QuantityRow[];
}
interface ElementRow {
  express_id: number;
  global_id: string | null;
  ifc_class: string;
  name: string | null;
  object_type: string | null;
  storey: string | null;
}
interface ElementPage {
  pagina: number;
  porPagina: number;
  total: number;
  elementos: ElementRow[];
}

const kindLabels: Record<QuantityKind, string> = {
  area: 'Área',
  volume: 'Volume',
  length: 'Comprimento',
  count: 'Contagem',
  weight: 'Peso',
  time: 'Tempo',
};
const kindLabel = (kind: string) => kindLabels[kind as QuantityKind] ?? kind;
const count = (value: number) => value.toLocaleString('pt-BR');
const amount = (value: number) => value.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
const share = (part: number, whole: number) =>
  whole === 0 ? '—' : `${((part / whole) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
const byText = (a: string, b: string) => a.localeCompare(b, 'pt-BR', { numeric: true });
const dash = (value: string | null) => value ?? '—';

/** O resumo agrupa elemento sem pavimento sob este rótulo, que não é um pavimento de verdade:
 * filtrar por ele devolveria zero linhas, então ele fica fora do seletor de pavimento. */
const SEM_INFO = 'Sem informação';

async function readJson<T>(url: string, fallback: string): Promise<T> {
  const response = await fetch(url, { cache: 'no-store' });
  const body = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response.ok || !body) throw new Error(body?.error ?? fallback);
  return body;
}

/** Linhas por página da consulta de elementos (a rota aceita só estas). */
const PAGE_SIZES = [25, 50, 100, 250, 500];
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
/** Pavimentos de baixo para cima pelo nome; "Sem informação" sempre no fim. */
const byStorey = (a: string, b: string) => (a === SEM_INFO ? 1 : 0) - (b === SEM_INFO ? 1 : 0) || compareStoreys(a, b);

export function IfcQuantities({ workId }: { workId: string }) {
  const context = usePlanning();
  const [modelId, setModelId] = useState('');
  const [versionId, setVersionId] = useState('');
  if (context.state !== 'ready') return <LoadState error={context.state === 'error'} />;
  const { planning } = context;
  const selected = selectWorkPlanning(planning, workId);
  const actor = planning.data.users.find(u => u.id === context.actorId);
  if (!selected || !actor?.workIds.includes(workId)) return <Missing label="Obra não encontrada" />;
  const { data } = planning;

  const models = data.ifcModels
    .filter(m => m.workId === workId)
    .slice()
    .sort((a, b) => byText(a.name, b.name));
  // Trocar de modelo deixa para trás uma versão que não é dele; nesse caso vale a mais nova do modelo escolhido.
  const model = models.find(m => m.id === modelId) ?? models[0];
  const versions = model
    ? data.ifcVersions
        .filter(v => v.modelId === model.id)
        .slice()
        .sort((a, b) => b.version - a.version)
    : [];
  const version = versions.find(v => v.id === versionId) ?? versions[0];

  return (
    <section data-tour="ifc-quantitativo" className="panel mt-6 overflow-hidden" aria-labelledby="quantitativo-title">
      <div className="border-b border-slate-100 px-5 py-3.5">
        <h2 id="quantitativo-title" className="flex items-center gap-2 text-sm font-bold text-slate-800">
          <Ruler size={15} className="text-primary" aria-hidden />
          Quantitativo
        </h2>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
          <p className="text-xs text-slate-500">
            Quantidades somadas, distribuição dos elementos e consulta elemento a elemento, com exportação em Excel.
          </p>
          <HelpNote compact title="Como funciona: quantitativo">
            <p>
              A soma é feita no banco, sobre as tabelas transcritas no envio — o modelo inteiro, não só a página que aparece. Cada
              quantidade declarada no IFC (área, volume, comprimento, contagem, peso) é somada por nome e tipo, com o número de itens que a
              compõem.
            </p>
            <p>
              A distribuição por classe IFC e por pavimento conta os elementos transcritos. Os pavimentos aparecem de baixo para cima
              (fundação, subsolos, térreo, tipos, ático, cobertura), pelo nome; dá para ordenar pela quantidade. Elemento sem pavimento na
              estrutura espacial aparece como “{SEM_INFO}” e fica fora do filtro por pavimento.
            </p>
            <p>
              A consulta elemento a elemento abre recolhida: clique no título para ver a lista, filtrável e paginada (25 a 500 por página).
              O Excel das quantidades leva também a distribuição por classe e por pavimento; o Excel da consulta leva todos os elementos do
              filtro, não só a página da tela.
            </p>
          </HelpNote>
        </div>
      </div>

      {models.length === 0 ? (
        <div className="p-5">
          <Empty>
            Nenhum modelo cadastrado nesta obra. Cadastre o modelo e envie um arquivo IFC no painel de modelos acima para ter quantitativo.
          </Empty>
        </div>
      ) : (
        <div className="p-5">
          <div data-tour="ifc-quant-source" className="flex flex-wrap items-end gap-4">
            <label className="block text-xs font-semibold text-slate-600">
              <span className="mb-1.5 block">Modelo</span>
              <select
                className="field w-full sm:w-72"
                aria-label="Modelo do quantitativo"
                value={model?.id ?? ''}
                onChange={event => {
                  setModelId(event.target.value);
                  setVersionId('');
                }}
              >
                {models.map(item => (
                  <option key={item.id} value={item.id}>
                    {item.name} · {item.discipline}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-semibold text-slate-600">
              <span className="mb-1.5 block">Versão</span>
              <select
                className="field w-full sm:w-72"
                aria-label="Versão do modelo"
                value={version?.id ?? ''}
                disabled={versions.length === 0}
                onChange={event => setVersionId(event.target.value)}
              >
                {versions.length === 0 ? (
                  <option value="">Nenhuma versão enviada</option>
                ) : (
                  versions.map((item, index) => (
                    <option key={item.id} value={item.id}>
                      v{item.version} · {item.fileName}
                      {index === 0 ? ' · versão atual' : ''}
                    </option>
                  ))
                )}
              </select>
            </label>
          </div>

          {version ? (
            <VersionQuantities key={version.id} versionId={version.id} fileStem={`${fileSlug(model.name)}-v${version.version}`} />
          ) : (
            <div className="mt-4">
              <Empty>Este modelo ainda não tem versão enviada. Envie o arquivo IFC no painel de modelos acima.</Empty>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function VersionQuantities({ versionId, fileStem }: { versionId: string; fileStem: string }) {
  const [summary, setSummary] = useState<Summary>();
  const [summaryError, setSummaryError] = useState('');
  const [loadingSummary, setLoadingSummary] = useState(true);
  const [storey, setStorey] = useState('');
  const [ifcClass, setIfcClass] = useState('');
  const [page, setPage] = useState(0);
  const [list, setList] = useState<ElementPage>();
  const [listError, setListError] = useState('');
  const [loadingList, setLoadingList] = useState(false);
  // A consulta abre recolhida: a maioria das visitas quer só as somas, e a lista é uma ida a mais ao banco.
  const [listOpen, setListOpen] = useState(false);
  const [pageSize, setPageSize] = useState(50);
  const [exporting, setExporting] = useState('');

  useEffect(() => {
    let dropped = false;
    setLoadingSummary(true);
    setSummaryError('');
    setSummary(undefined);
    readJson<Summary>(`/api/ifc/elements?versionId=${encodeURIComponent(versionId)}&resumo=1`, 'Falha ao ler o resumo do modelo.')
      .then(body => {
        if (!dropped) setSummary(body);
      })
      .catch((cause: unknown) => {
        if (!dropped) setSummaryError(cause instanceof Error ? cause.message : 'Falha ao ler o resumo do modelo.');
      })
      .finally(() => {
        if (!dropped) setLoadingSummary(false);
      });
    return () => {
      dropped = true;
    };
  }, [versionId]);

  const hasElements = (summary?.elementos ?? 0) > 0;

  useEffect(() => {
    if (!hasElements || !listOpen) {
      setList(undefined);
      return;
    }
    let dropped = false;
    setLoadingList(true);
    setListError('');
    const query = new URLSearchParams({ versionId, pagina: String(page), porPagina: String(pageSize) });
    if (storey) query.set('pavimento', storey);
    if (ifcClass) query.set('classe', ifcClass);
    readJson<ElementPage>(`/api/ifc/elements?${query.toString()}`, 'Falha ao consultar os elementos do modelo.')
      .then(body => {
        if (!dropped) setList(body);
      })
      // A página anterior continua na tela: apagá-la tiraria também os botões de navegação, que são a saída do erro.
      .catch((cause: unknown) => {
        if (!dropped) setListError(cause instanceof Error ? cause.message : 'Falha ao consultar os elementos do modelo.');
      })
      .finally(() => {
        if (!dropped) setLoadingList(false);
      });
    return () => {
      dropped = true;
    };
  }, [versionId, hasElements, listOpen, page, pageSize, storey, ifcClass]);

  if (loadingSummary)
    return (
      <p role="status" className="mt-4 text-xs font-semibold text-primary">
        Somando as quantidades do modelo…
      </p>
    );
  if (summaryError)
    return (
      <div className="mt-4">
        <Callout tone="danger" role="alert">
          {summaryError}
        </Callout>
      </div>
    );
  if (!summary) return null;
  if (summary.elementos === 0)
    return (
      <div className="mt-4">
        <Callout tone="info" role="status">
          Esta versão ainda não foi transcrita para as tabelas de consulta, então não há quantitativo para mostrar. A transcrição acontece
          no envio do arquivo: reenvie o IFC no painel de modelos acima para que os elementos, as propriedades e as quantidades sejam
          gravados.
        </Callout>
      </div>
    );

  const storeys = summary.porPavimento
    .map(p => p.nome)
    .filter(nome => nome !== SEM_INFO)
    .sort(compareStoreys);
  const classes = summary.porClasse
    .map(c => c.nome)
    .slice()
    .sort(byText);
  const semPavimento = summary.porPavimento.find(p => p.nome === SEM_INFO);
  // A faixa exibida sai da página que a rota devolveu, não do estado: enquanto a próxima carrega, a tela mostra a lista que está nela.
  const first = list ? list.pagina * list.porPagina + 1 : 1;
  const last = list ? first + list.elementos.length - 1 : 1;
  const lastPage = list ? Math.max(0, Math.ceil(list.total / list.porPagina) - 1) : 0;

  const exportQuantities = () => {
    const distribution = (head: string, rows: Distribution[], translate?: (nome: string) => string): XlsxValue[][] => [
      translate ? [head, 'Classe IFC', 'Elementos', 'Participação'] : [head, 'Elementos', 'Participação'],
      ...rows.map(row => {
        const part = summary.elementos ? Math.round((row.total / summary.elementos) * 10000) / 10000 : 0;
        return translate ? [translate(row.nome), row.nome, row.total, part] : [row.nome, row.total, part];
      }),
    ];
    downloadXlsx(`quantitativo-${fileStem}-${today()}`, [
      {
        name: 'Quantidades',
        rows: [
          ['Quantidade', 'Tipo', 'Unidade', 'Total', 'Itens'],
          ...summary.quantidades.map(q => [q.nome, kindLabel(q.kind), q.unidade ?? '', q.total, q.itens]),
        ],
        widths: [32, 14, 10, 16, 10],
      },
      { name: 'Por classe', rows: distribution('Elemento', summary.porClasse, groupOf), widths: [18, 28, 12, 14] },
      {
        name: 'Por pavimento',
        rows: distribution(
          'Pavimento',
          summary.porPavimento.slice().sort((a, b) => byStorey(a.nome, b.nome)),
        ),
        widths: [36, 12, 14],
      },
    ]);
  };
  // Todos os elementos do filtro, não só a página da tela: a rota entrega de 5000 em 5000 até o total.
  const exportElements = async () => {
    if (exporting) return;
    setExporting('Lendo os elementos…');
    setListError('');
    try {
      const rows: ElementRow[] = [];
      for (let pagina = 0; ; pagina++) {
        const query = new URLSearchParams({ versionId, pagina: String(pagina), exportar: '1' });
        if (storey) query.set('pavimento', storey);
        if (ifcClass) query.set('classe', ifcClass);
        const body = await readJson<ElementPage>(`/api/ifc/elements?${query.toString()}`, 'Falha ao ler os elementos para o Excel.');
        rows.push(...body.elementos);
        setExporting(`Lendo ${count(rows.length)} de ${count(body.total)}…`);
        if (body.elementos.length < body.porPagina || rows.length >= body.total) break;
      }
      const filter = [storey && `pavimento ${storey}`, ifcClass && `classe ${ifcClass}`].filter(Boolean).join(', ') || 'sem filtro';
      downloadXlsx(
        `elementos-${fileStem}${storey || ifcClass ? `-${fileSlug([storey, ifcClass].filter(Boolean).join(' '))}` : ''}-${today()}`,
        [
          {
            name: 'Elementos',
            rows: [
              ['Express ID', 'GlobalId', 'Elemento', 'Classe IFC', 'Nome', 'Tipo', 'Pavimento'],
              ...rows.map(e => [
                e.express_id,
                e.global_id ?? '',
                groupOf(e.ifc_class),
                e.ifc_class,
                e.name ?? '',
                e.object_type ?? '',
                e.storey ?? '',
              ]),
            ],
            widths: [11, 24, 14, 22, 44, 44, 24],
          },
          {
            name: 'Sobre',
            header: 0,
            rows: [
              ['Arquivo', fileStem],
              ['Filtro', filter],
              ['Elementos', rows.length],
              ['Gerado em', today()],
            ],
            widths: [14, 60],
          },
        ],
      );
    } catch (cause) {
      setListError(cause instanceof Error ? cause.message : 'Falha ao ler os elementos para o Excel.');
    } finally {
      setExporting('');
    }
  };

  return (
    <>
      <div data-tour="ifc-quant-stats" className="my-5 grid gap-4 sm:grid-cols-3">
        <StatCard label="Elementos transcritos" value={count(summary.elementos)} />
        <StatCard label="Classes IFC distintas" value={count(summary.porClasse.length)} />
        <StatCard label="Pavimentos distintos" value={count(storeys.length)} />
      </div>

      <section data-tour="ifc-quant-sums" className="panel overflow-hidden" aria-labelledby="quantitativo-somas-title">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
          <h3 id="quantitativo-somas-title" className="text-sm font-bold text-slate-800">
            Quantidades do modelo
          </h3>
          {summary.quantidades.length > 0 && (
            <button
              data-tour="ifc-quant-export"
              type="button"
              className="button-ghost"
              onClick={exportQuantities}
              title="Quantidades, distribuição por classe e por pavimento"
            >
              <Download size={15} />
              Exportar Excel
            </button>
          )}
        </div>
        {summary.quantidades.length === 0 ? (
          <div className="p-5">
            <Empty>
              Os elementos foram transcritos, mas nenhuma quantidade (área, volume, comprimento…) veio declarada no arquivo. Sem quantidade
              no IFC não há o que somar — o quantitativo desta versão sai apenas por contagem de elementos.
            </Empty>
          </div>
        ) : (
          <div className="overflow-x-auto custom-scrollbar" role="region" aria-label="Quantidades somadas do modelo" tabIndex={0}>
            <table className="data-table min-w-[720px]">
              <thead>
                <tr>
                  {['Quantidade', 'Tipo', 'Unidade', 'Total', 'Itens'].map(l => (
                    <th scope="col" key={l}>
                      {l}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {summary.quantidades.map(q => (
                  <tr key={`${q.nome}|${q.kind}`}>
                    <th scope="row">{q.nome}</th>
                    <td>{kindLabel(q.kind)}</td>
                    <td>
                      {q.unidade ? <span className="badge-muted px-2 py-0.5">{q.unidade}</span> : <span className="text-slate-300">—</span>}
                    </td>
                    <td className="font-semibold tabular-nums text-slate-800">{amount(q.total)}</td>
                    <td className="tabular-nums">{count(q.itens)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div data-tour="ifc-quant-distribution" className="mt-5 grid gap-5 lg:grid-cols-2">
        <DistributionPanel
          title="Elementos por classe IFC"
          label="Distribuição dos elementos por classe IFC"
          rows={summary.porClasse}
          total={summary.elementos}
          head="Elemento"
          translate={groupOf}
        />
        <DistributionPanel
          title="Elementos por pavimento"
          label="Distribuição dos elementos por pavimento"
          rows={summary.porPavimento}
          total={summary.elementos}
          head="Pavimento"
          orderBy={byStorey}
          orderLabel="altura"
        />
      </div>

      {semPavimento && (
        <div className="mt-5">
          <Callout tone="warning" role="status">
            {count(semPavimento.total)} {semPavimento.total === 1 ? 'elemento não tem pavimento' : 'elementos não têm pavimento'} na
            estrutura espacial do arquivo e {semPavimento.total === 1 ? 'aparece' : 'aparecem'} como “{SEM_INFO}”.{' '}
            {semPavimento.total === 1 ? 'Ele fica' : 'Eles ficam'} fora de qualquer filtro por pavimento.
          </Callout>
        </div>
      )}

      <section data-tour="ifc-elements" className="panel mt-5 overflow-hidden" aria-labelledby="quantitativo-elementos-title">
        <div className={`flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 ${listOpen ? 'border-b border-slate-100' : ''}`}>
          <h3 id="quantitativo-elementos-title" className="text-sm font-bold text-slate-800">
            <button
              type="button"
              className="flex items-center gap-1.5"
              aria-expanded={listOpen}
              aria-controls="quantitativo-elementos-corpo"
              onClick={() => setListOpen(value => !value)}
            >
              {listOpen ? <ChevronDown size={15} aria-hidden /> : <ChevronRight size={15} aria-hidden />}
              Consulta de elementos
              <span className="text-xs font-normal text-slate-500">· {count(summary.elementos)} elementos</span>
            </button>
          </h3>
          {listOpen && list && list.total > 0 && (
            <button
              data-tour="ifc-elements-export"
              type="button"
              className="button-ghost"
              disabled={Boolean(exporting)}
              onClick={() => void exportElements()}
              title="Todos os elementos do filtro, não só a página da tela"
            >
              <Download size={15} />
              {exporting || `Exportar Excel (${count(list.total)})`}
            </button>
          )}
        </div>

        {listOpen && (
          <div id="quantitativo-elementos-corpo">
            <div data-tour="ifc-elements-filters" className="flex flex-wrap items-end gap-4 border-b border-slate-100 px-5 py-4">
              <label className="block text-xs font-semibold text-slate-600">
                <span className="mb-1.5 block">Pavimento</span>
                {/* Trocar o filtro muda o conjunto inteiro: manter a página atual mostraria uma faixa que talvez não exista mais. */}
                <select
                  className="field w-full sm:w-56"
                  aria-label="Filtrar elementos por pavimento"
                  value={storey}
                  disabled={storeys.length === 0}
                  onChange={event => {
                    setStorey(event.target.value);
                    setPage(0);
                  }}
                >
                  <option value="">Todos os pavimentos</option>
                  {storeys.map(nome => (
                    <option key={nome} value={nome}>
                      {nome}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-xs font-semibold text-slate-600">
                <span className="mb-1.5 block">Classe IFC</span>
                <select
                  className="field w-full sm:w-56"
                  aria-label="Filtrar elementos por classe IFC"
                  value={ifcClass}
                  onChange={event => {
                    setIfcClass(event.target.value);
                    setPage(0);
                  }}
                >
                  <option value="">Todas as classes</option>
                  {classes.map(nome => (
                    <option key={nome} value={nome}>
                      {groupOf(nome)} · {nome}
                    </option>
                  ))}
                </select>
              </label>
              {(storey || ifcClass) && (
                <button
                  type="button"
                  className="button-ghost"
                  onClick={() => {
                    setStorey('');
                    setIfcClass('');
                    setPage(0);
                  }}
                >
                  Limpar filtros
                </button>
              )}
              <label className="block text-xs font-semibold text-slate-600">
                <span className="mb-1.5 block">Por página</span>
                <select
                  className="field w-full sm:w-28"
                  aria-label="Elementos por página"
                  value={pageSize}
                  onChange={event => {
                    setPageSize(Number(event.target.value));
                    setPage(0);
                  }}
                >
                  {PAGE_SIZES.map(size => (
                    <option key={size} value={size}>
                      {size}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {listError && (
              <div className="px-5 pt-4">
                <Callout tone="danger" role="alert">
                  {listError}
                </Callout>
              </div>
            )}
            {loadingList && !list ? (
              <p role="status" className="px-5 py-4 text-xs font-semibold text-primary">
                Consultando os elementos…
              </p>
            ) : !list ? null : list.total === 0 ? (
              <div className="p-5">
                <Empty>Nenhum elemento com esse filtro nesta versão. Limpe o filtro para ver a lista completa.</Empty>
              </div>
            ) : (
              <>
                <div className="overflow-x-auto custom-scrollbar" role="region" aria-label="Elementos transcritos do modelo" tabIndex={0}>
                  <table className="data-table min-w-[900px]">
                    <thead>
                      <tr>
                        {['Express ID', 'GlobalId', 'Classe IFC', 'Nome', 'Tipo', 'Pavimento'].map(l => (
                          <th scope="col" key={l}>
                            {l}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {list.elementos.map(e => (
                        <tr key={e.express_id}>
                          <th scope="row" className="tabular-nums">
                            {e.express_id}
                          </th>
                          <td className="font-mono text-xs break-all">{dash(e.global_id)}</td>
                          <td className="whitespace-nowrap">
                            {groupOf(e.ifc_class)}
                            <span className="mt-0.5 block text-xs text-slate-400">{e.ifc_class}</span>
                          </td>
                          <td>{dash(e.name)}</td>
                          <td>{dash(e.object_type)}</td>
                          <td className="whitespace-nowrap">{dash(e.storey)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div
                  data-tour="ifc-elements-pages"
                  className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-3.5"
                >
                  <p role="status" className="text-xs text-slate-500">
                    {loadingList ? (
                      'Consultando os elementos…'
                    ) : (
                      <>
                        Mostrando {count(first)} a {count(last)} de {count(list.total)} · página {count(page + 1)} de {count(lastPage + 1)}
                      </>
                    )}
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      className="button-ghost"
                      disabled={loadingList || page === 0}
                      onClick={() => setPage(p => Math.max(0, p - 1))}
                    >
                      <ChevronLeft size={15} />
                      Anterior
                    </button>
                    <button
                      type="button"
                      className="button-ghost"
                      disabled={loadingList || page >= lastPage}
                      onClick={() => setPage(p => p + 1)}
                    >
                      Próxima
                      <ChevronRight size={15} />
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        )}
      </section>
    </>
  );
}

function DistributionPanel({
  title,
  label,
  rows,
  total,
  head,
  translate,
  orderBy,
  orderLabel,
}: {
  title: string;
  label: string;
  rows: Distribution[];
  total: number;
  head: string;
  translate?: (nome: string) => string;
  /** Ordem natural da lista (pavimentos: de baixo para cima); sem ela, fica a do banco (mais elementos primeiro). */
  orderBy?: (a: string, b: string) => number;
  orderLabel?: string;
}) {
  const [natural, setNatural] = useState(true);
  const shown = orderBy && natural ? rows.slice().sort((a, b) => orderBy(a.nome, b.nome)) : rows.slice().sort((a, b) => b.total - a.total);
  return (
    <section className="panel overflow-hidden" aria-label={title}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3.5">
        <h3 className="text-sm font-bold text-slate-800">{title}</h3>
        {orderBy && rows.length > 1 && (
          <div className="flex items-center gap-1 text-xs" role="group" aria-label="Ordenar">
            <span className="text-slate-500">Ordenar:</span>
            {[
              [true, orderLabel ?? 'nome'],
              [false, 'quantidade'],
            ].map(([value, text]) => (
              <button
                key={String(text)}
                type="button"
                aria-pressed={natural === value}
                className={`rounded-md px-2 py-0.5 ${natural === value ? 'bg-primary-soft font-semibold text-primary-ink' : 'text-slate-600 hover:bg-slate-100'}`}
                onClick={() => setNatural(value as boolean)}
              >
                {text}
              </button>
            ))}
          </div>
        )}
      </div>
      {rows.length === 0 ? (
        <div className="p-5">
          <Empty>Nenhuma informação transcrita.</Empty>
        </div>
      ) : (
        <div className="max-h-80 overflow-y-auto custom-scrollbar" role="region" aria-label={label} tabIndex={0}>
          <table className="data-table">
            <thead>
              <tr>
                {[head, 'Elementos', 'Participação'].map(l => (
                  <th scope="col" key={l}>
                    {l}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map(row => (
                <tr key={row.nome}>
                  <th scope="row">
                    {translate ? translate(row.nome) : row.nome}
                    {translate && <span className="mt-0.5 block text-xs font-normal text-slate-400">{row.nome}</span>}
                  </th>
                  <td className="tabular-nums">{count(row.total)}</td>
                  <td className="tabular-nums">{share(row.total, total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
