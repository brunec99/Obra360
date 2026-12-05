'use client';
import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { quantityUnit, type OrcamentoElement, type OrcamentoModel } from '@/domain/orcamento-models';
import type { Selecionado } from './visualizador';

const message = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));
export const formatQuantity = (value: number) => value.toLocaleString('pt-BR', { maximumFractionDigits: 3 });

/** Dados do elemento clicado no 3D: identificação, quantitativos com unidade, propriedades e linhas do orçamento. */
export function ElementPanel({
  workId,
  selection,
  models,
  onClose,
}: {
  workId: string;
  selection: Selecionado;
  models: OrcamentoModel[];
  onClose: () => void;
}) {
  const [state, setState] = useState<{ key: string; element?: OrcamentoElement | null; error?: string }>({ key: '' });
  const [tab, setTab] = useState<'qtd' | 'props' | 'orcamento'>('qtd');
  const key = `${selection.modeloId}:${selection.expressId}`;
  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ workId, modeloId: selection.modeloId, expressId: String(selection.expressId) });
    fetch(`/api/ifc/orcamento/elemento?${query}`, { cache: 'no-store', signal: controller.signal })
      .then(async response => {
        const body = (await response.json().catch(() => ({}))) as { element?: OrcamentoElement | null; error?: unknown };
        if (!response.ok) throw new Error(typeof body.error === 'string' ? body.error : 'Não foi possível ler o elemento.');
        setState({ key, element: body.element ?? null });
      })
      .catch(cause => {
        if (!controller.signal.aborted) setState({ key, error: message(cause) });
      });
    return () => controller.abort();
  }, [workId, selection.modeloId, selection.expressId, key]);

  // a resposta de uma seleção anterior não aparece sob o elemento novo
  const current = state.key === key ? state : { key };
  const element = current.element;
  const model = models.find(candidate => candidate.id === selection.modeloId);
  const properties = element ? Object.entries(element.properties).sort(([a], [b]) => a.localeCompare(b, 'pt-BR')) : [];
  const ifcQuantities = element ? Object.entries(element.ifcQuantities) : [];
  const geometryQuantities = element ? Object.entries(element.geometryQuantities) : [];
  const budget = element?.budget ?? null;
  const lines = budget?.lines ?? [];
  // nome legível: a primeira linha de serviço do orçamento a que a peça está ligada
  const readable = lines.find(line => line.description)?.description;
  return (
    <aside className="f3d-elemento" data-tour="federado-elemento" aria-label="Dados do elemento selecionado">
      <div className="f3d-elemento-cabecalho">
        <strong>{element?.name || `#${selection.expressId}`}</strong>
        <button type="button" onClick={onClose} aria-label="Fechar e limpar a seleção" title="Fechar (Esc)">
          <X size={16} aria-hidden />
        </button>
      </div>
      {readable && (
        <p className="f3d-orcamento-nome" title="Descrição da linha do orçamento a que o elemento está ligado no Orçamento 4D">
          {readable}
        </p>
      )}
      {model && (
        <p className="f3d-meta">
          {model.discipline} · {model.file}
        </p>
      )}
      {current.error && (
        <p className="f3d-meta" role="alert">
          {current.error}
        </p>
      )}
      {element === undefined && !current.error && <p className="f3d-meta">Lendo os dados…</p>}
      {element === null && <p className="f3d-meta">Elemento sem registro no banco (por exemplo, geometria auxiliar do arquivo).</p>}
      {element && (
        <>
          <p className="f3d-meta">{[element.ifcClass, element.typeName, element.storey || 'sem pavimento'].filter(Boolean).join(' · ')}</p>
          {element.materials.length > 0 && <p className="f3d-meta">Material: {element.materials.join(', ')}</p>}
          {element.classifications.length > 0 && <p className="f3d-meta">Classificação: {element.classifications.join(', ')}</p>}
          {element.globalId && (
            <p className="f3d-meta">
              GlobalId: <span className="f3d-guid">{element.globalId}</span>
            </p>
          )}
          <div className="f3d-abas">
            <button type="button" className={tab === 'qtd' ? 'ativa' : ''} aria-pressed={tab === 'qtd'} onClick={() => setTab('qtd')}>
              Quantitativos
            </button>
            <button type="button" className={tab === 'props' ? 'ativa' : ''} aria-pressed={tab === 'props'} onClick={() => setTab('props')}>
              Propriedades ({properties.length})
            </button>
            <button
              type="button"
              className={tab === 'orcamento' ? 'ativa' : ''}
              aria-pressed={tab === 'orcamento'}
              onClick={() => setTab('orcamento')}
              title="Linhas do orçamento a que o elemento está ligado no Orçamento 4D, com o insumo do Sienge"
            >
              Orçamento ({lines.length})
            </button>
          </div>
          {tab === 'orcamento' ? (
            <BudgetLines budget={budget} />
          ) : (
            <table className="f3d-tabela">
              <tbody>
                {tab === 'qtd' ? (
                  <>
                    {ifcQuantities.map(([name, value]) => (
                      <QuantityRow key={`ifc-${name}`} name={name} value={value} source="IFC" />
                    ))}
                    {geometryQuantities.map(([name, value]) => (
                      <QuantityRow key={`geo-${name}`} name={name} value={value} source="geometria" />
                    ))}
                    {ifcQuantities.length + geometryQuantities.length === 0 && (
                      <tr>
                        <td className="f3d-meta">Sem quantitativos neste elemento.</td>
                      </tr>
                    )}
                  </>
                ) : (
                  <>
                    {properties.map(([name, value]) => (
                      <tr key={name}>
                        <td>{name}</td>
                        <td>{String(value)}</td>
                      </tr>
                    ))}
                    {properties.length === 0 && (
                      <tr>
                        <td className="f3d-meta">Sem propriedades neste elemento.</td>
                      </tr>
                    )}
                  </>
                )}
              </tbody>
            </table>
          )}
        </>
      )}
    </aside>
  );
}

function QuantityRow({ name, value, source }: { name: string; value: number; source: 'IFC' | 'geometria' }) {
  const unit = quantityUnit(name);
  return (
    <tr>
      <td>{name}</td>
      <td className="num">
        {formatQuantity(value)}
        {unit && <span className="f3d-unidade"> {unit}</span>}
      </td>
      <td>
        <span className={`f3d-selo ${source === 'geometria' ? 'geometria' : ''}`}>{source}</span>
      </td>
    </tr>
  );
}

function BudgetLines({ budget }: { budget: OrcamentoElement['budget'] }) {
  if (!budget?.lines.length)
    return (
      <p className="f3d-meta f3d-dica">
        Este elemento não entra em nenhuma linha do orçamento: nenhuma regra do Orçamento 4D o liga a um serviço. Para ele contar no
        orçamento, cadastre a regra (ou o insumo, se faltar no Sienge) no Orçamento 4D.
      </p>
    );
  return (
    <div className="f3d-orcamento">
      <p className="f3d-meta">
        Planilha: <b>{budget.name}</b>
        {budget.others.length > 0 && <> · também em {budget.others.join(', ')}</>}
      </p>
      {budget.lines.map((line, index) => (
        <div key={`${line.code}-${index}`} className="f3d-orcamento-linha">
          <div className="f3d-orcamento-topo">
            <span className="f3d-guid">{line.code}</span>
            {line.quantity !== null && (
              <span className="num" title="Quantidade que este elemento leva para a linha">
                {formatQuantity(line.quantity)} {line.unit?.toLowerCase() ?? ''}
              </span>
            )}
          </div>
          <div>{line.description || '(sem descrição)'}</div>
          {line.input && (
            <div className="f3d-meta">
              Insumo <span className="f3d-guid">{line.input.code}</span>
              {line.input.description && line.input.description !== line.description ? ` · ${line.input.description}` : ''}
            </div>
          )}
          {line.composition && (
            <div className="f3d-meta">
              Composição <span className="f3d-guid">{line.composition.code}</span> · {line.composition.description}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
