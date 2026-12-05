'use client';
import { useMemo, useState } from 'react';
import { Download, Eye, EyeOff, Focus, X } from 'lucide-react';
import { groupRows, type OrcamentoElementRow, type OrcamentoModel, type OrcamentoSelection } from '@/domain/orcamento-models';
import { downloadXlsx, fileSlug } from '@/shared/xlsx-download';
import { formatQuantity } from './element-panel';
import { selectionSheets } from './selection-report';

type Tab = 'group' | 'type' | 'storey' | 'sums';
const TABS: [Tab, string][] = [
  ['group', 'Grupo'],
  ['type', 'Tipo'],
  ['storey', 'Pavimento'],
  ['sums', 'Quantitativos'],
];
const n2 = (value: number) => value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const count = (value: number) => value.toLocaleString('pt-BR');

/**
 * Resumo de vários elementos selecionados (pelo filtro ou com Shift+clique): totais de volume, área e comprimento,
 * a divisão por grupo, tipo e pavimento (clicar numa linha seleciona só aqueles), todos os quantitativos somados e o
 * relatório em Excel.
 */
export function SelectionPanel({
  data,
  error,
  selected,
  origin,
  models,
  elevations,
  isolated,
  workName,
  onIsolate,
  onFrame,
  onNarrow,
  onClose,
}: {
  data: OrcamentoSelection | null;
  error: string;
  selected: number;
  origin: string;
  models: OrcamentoModel[];
  elevations: ReadonlyMap<string, number>;
  isolated: boolean;
  workName: string;
  onIsolate: (on: boolean) => void;
  onFrame: () => void;
  onNarrow: (rows: OrcamentoElementRow[], label: string) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<Tab>('group');
  const rows = useMemo(() => data?.rows ?? [], [data]);
  const groups = useMemo(() => (tab === 'sums' ? [] : groupRows(rows, tab, elevations)), [rows, tab, elevations]);
  const totals = useMemo(
    () =>
      rows.reduce(
        (t, row) => ({
          volume: t.volume + (row.volume ?? 0),
          area: t.area + (row.area ?? 0),
          length: t.length + (row.length ?? 0),
        }),
        { volume: 0, area: 0, length: 0 },
      ),
    [rows],
  );
  const exportExcel = () => {
    if (!data) return;
    const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
    downloadXlsx(
      `modelo-federado-${fileSlug(workName)}-${today}`,
      selectionSheets({ title: `${workName} · Modelo federado · ${origin}`, rows: data.rows, sums: data.sums, models, elevations }),
    );
  };
  return (
    <aside className="f3d-elemento f3d-selecao" data-tour="federado-selecao" aria-label="Resumo dos elementos selecionados">
      <div className="f3d-elemento-cabecalho">
        <strong>{count(selected)} elementos selecionados</strong>
        <button type="button" onClick={onClose} aria-label="Limpar a seleção" title="Limpar a seleção (Esc)">
          <X size={16} aria-hidden />
        </button>
      </div>
      <p className="f3d-meta">{origin}</p>
      {error && (
        <p className="f3d-meta f3d-erro" role="alert">
          {error}
        </p>
      )}
      {!data && !error && <p className="f3d-meta">Somando os quantitativos…</p>}
      {data && (
        <>
          <div className="f3d-totais">
            <div title="Volume pelas regras do Orçamento 4D: IFC quando existe, senão a geometria">
              <span>Volume</span>
              <b>{n2(totals.volume)} m³</b>
            </div>
            <div title="Paredes com uma face; lajes, pisos e forros com a face de cima">
              <span>Área</span>
              <b>{n2(totals.area)} m²</b>
            </div>
            <div title="Comprimento de vigas, tubos, eletrodutos e afins">
              <span>Comprimento</span>
              <b>{n2(totals.length)} m</b>
            </div>
          </div>
          <div className="f3d-acoes">
            <button type="button" onClick={exportExcel} title="Resumo, por pavimento, quantitativos e a lista de elementos">
              <Download size={13} aria-hidden /> Excel
            </button>
            <button type="button" onClick={onFrame} title="Aproxima a câmera dos elementos selecionados">
              <Focus size={13} aria-hidden /> Enquadrar
            </button>
            <button
              type="button"
              onClick={() => onIsolate(!isolated)}
              aria-pressed={isolated}
              title={isolated ? 'Volta a mostrar todo o modelo' : 'Esconde o resto e deixa só a seleção à mostra'}
            >
              {isolated ? <Eye size={13} aria-hidden /> : <EyeOff size={13} aria-hidden />} {isolated ? 'Mostrar tudo' : 'Só a seleção'}
            </button>
          </div>
          <div className="f3d-abas">
            {TABS.map(([value, label]) => (
              <button
                key={value}
                type="button"
                className={tab === value ? 'ativa' : ''}
                aria-pressed={tab === value}
                onClick={() => setTab(value)}
              >
                {label}
              </button>
            ))}
          </div>
          {tab === 'sums' ? (
            <table className="f3d-tabela">
              <tbody>
                {data.sums.map(sum => (
                  <tr key={`${sum.source}|${sum.name}`} title={`${count(sum.items)} elementos com o valor`}>
                    <td>{sum.name}</td>
                    <td className="num">
                      {formatQuantity(sum.total)}
                      {sum.unit && <span className="f3d-unidade"> {sum.unit}</span>}
                    </td>
                    <td>
                      <span className={`f3d-selo ${sum.source === 'geo' ? 'geometria' : ''}`}>
                        {sum.source === 'ifc' ? 'IFC' : 'geometria'}
                      </span>
                    </td>
                  </tr>
                ))}
                {data.sums.length === 0 && (
                  <tr>
                    <td className="f3d-meta">Nenhum quantitativo nestes elementos.</td>
                  </tr>
                )}
              </tbody>
            </table>
          ) : (
            <table className="f3d-tabela f3d-grupos">
              <thead>
                <tr>
                  <th>{TABS.find(([value]) => value === tab)?.[1]}</th>
                  <th className="num">Qtd</th>
                  <th className="num">m³</th>
                  <th className="num">m²</th>
                </tr>
              </thead>
              <tbody>
                {groups.map(group => (
                  <tr
                    key={group.key}
                    className="clicavel"
                    tabIndex={0}
                    title="Clique para selecionar só estes"
                    onClick={() => onNarrow(group.rows, group.key)}
                    onKeyDown={event => {
                      if (event.key === 'Enter') onNarrow(group.rows, group.key);
                    }}
                  >
                    <td>{group.key}</td>
                    <td className="num">{count(group.rows.length)}</td>
                    <td className="num">{group.volume ? n2(group.volume) : '—'}</td>
                    <td className="num">{group.area ? n2(group.area) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {tab !== 'sums' && groups.length > 1 && (
            <p className="f3d-meta f3d-dica">Clique numa linha para selecionar só aqueles elementos.</p>
          )}
        </>
      )}
    </aside>
  );
}
