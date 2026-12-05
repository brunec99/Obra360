import {
  groupRows,
  type OrcamentoElementRow,
  type OrcamentoModel,
  type OrcamentoQuantitySum,
  type RowGroup,
} from '@/domain/orcamento-models';
import type { XlsxSheet, XlsxValue } from '@/domain/xlsx-writer';

/** Número com no máximo 3 casas (o Excel mostra o resto como quiser). */
const round = (value: number) => Math.round(value * 1000) / 1000;
const opt = (value: number | null) => (value === null ? null : round(value));

const groupTable = (title: string, groups: RowGroup[]): XlsxValue[][] => [
  [title, 'Elementos', 'Volume (m³)', 'Área (m²)', 'Comprimento (m)'],
  ...groups.map(g => [g.key, g.rows.length, round(g.volume), round(g.area), round(g.length)]),
];

/**
 * Relatório dos elementos selecionados (pelo filtro ou com Shift+clique) no Modelo federado: resumo, por pavimento,
 * todos os quantitativos e a lista de elementos. As quantidades principais seguem as regras do Orçamento 4D (IFC
 * quando existe, senão a geometria; parede com uma face; laje e piso com a área de cima).
 */
export function selectionSheets({
  title,
  rows,
  sums,
  models,
  elevations,
}: {
  title: string;
  rows: readonly OrcamentoElementRow[];
  sums: readonly OrcamentoQuantitySum[];
  models: readonly OrcamentoModel[];
  elevations: ReadonlyMap<string, number>;
}): XlsxSheet[] {
  const discipline = new Map(models.map(model => [model.id, model.discipline]));
  const total = (pick: (row: OrcamentoElementRow) => number | null) => round(rows.reduce((sum, row) => sum + (pick(row) ?? 0), 0));
  const resumo: XlsxValue[][] = [
    [title],
    [`${rows.length.toLocaleString('pt-BR')} elementos`],
    [],
    ['Total', 'Elementos', 'Volume (m³)', 'Área (m²)', 'Comprimento (m)'],
    ['Seleção', rows.length, total(r => r.volume), total(r => r.area), total(r => r.length)],
    [],
    ...groupTable('Grupo', groupRows(rows, 'group')),
    [],
    ...groupTable('Tipo', groupRows(rows, 'type')),
    [],
    ['Área: paredes com uma face; lajes, pisos e forros com a face de cima. Fonte: quantidades do IFC, senão a geometria.'],
  ];
  return [
    { name: 'Resumo', rows: resumo, header: 0, widths: [60, 12, 14, 14, 16] },
    { name: 'Por pavimento', rows: groupTable('Pavimento', groupRows(rows, 'storey', elevations)), widths: [36, 12, 14, 14, 16] },
    {
      name: 'Quantitativos',
      rows: [
        ['Quantitativo', 'Origem', 'Unidade', 'Total', 'Elementos com o valor'],
        ...sums.map(s => [s.name, s.source === 'ifc' ? 'IFC' : 'Geometria', s.unit, round(s.total), s.items]),
      ],
      widths: [36, 12, 10, 16, 20],
    },
    {
      name: 'Elementos',
      rows: [
        [
          'Disciplina',
          'Grupo',
          'Classe IFC',
          'Tipo',
          'Nome',
          'Pavimento',
          'Volume (m³)',
          'Área (m²)',
          'Comprimento (m)',
          'GlobalId',
          'Express ID',
        ],
        ...rows.map(r => [
          discipline.get(r.modelId) ?? '',
          r.group,
          r.ifcClass,
          r.typeName ?? '',
          r.name ?? '',
          r.storey ?? '',
          opt(r.volume),
          opt(r.area),
          opt(r.length),
          r.globalId ?? '',
          r.expressId,
        ]),
      ],
      widths: [18, 12, 18, 40, 48, 22, 12, 12, 14, 24, 11],
    },
  ];
}
