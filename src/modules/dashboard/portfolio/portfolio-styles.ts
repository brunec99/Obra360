/** Estilo próprio do Dashboard geral (04/11/2026, modelo aprovado "Dashboard geral e escalas de tempo"), somado
 * a `DASHBOARD_STYLE` (as classes `dsh-*` dos quadros, dos cartões e das folhas do PDF). Cores fixas, as mesmas
 * do modelo e da paleta do sistema, porque metade do destino é papel. Prefixo `pf-` (portfólio):
 * - `table.pf-cmp` o comparativo das obras: coluna da obra fixa ao rolar de lado, títulos que ordenam,
 *   `.v` valor em negrito e `.s` linha pequena embaixo; `tr.total` o consolidado;
 * - `.pf-state` o estado da obra (cor e texto);
 * - `table.pf-heat` o mapa de calor (obra × balde e empresa × obra): `td.open` hachurado, `td.none` sem linha,
 *   `.here` o período analisado; `.pf-ramp` a legenda da rampa;
 * - `.pf-rows` linhas por obra (longo prazo, vagões, médio prazo, terminalidade): `.pf-rowx` com nome, gráfico
 *   e números; `.pf-bullet` medido × planejado, `.pf-stackb` barra empilhada, `.pf-pair` abertas × resolvidas;
 * - `.pf-g3` grade de três colunas sobre `.dsh-grid` (causas, responsáveis e tipos de apontamento); `.pf-g4`, de
 *   quatro (cards do Quadro de Restrições por etiqueta, 01/12/2026); `.pf-wrap` deixa o texto quebrar em vez de
 *   cortar;
 * - `.pf-mods-2` os quatro quadros dos demais módulos, dois a dois (um só no celular, regra 16);
 * - `.pf-kpis` contêiner dos cartões do topo; `.dsh-kpis.k7` os sete cartões (regra 8 da segurança, 06/11/2026):
 *   uma linha quando a área do conteúdo tem 1000 px ou mais, quatro por linha abaixo e dois no celular; no
 *   papel, sete colunas;
 * - Segurança do trabalho (aba 6, quadro redesenhado em 23/11/2026): `.pf-sst-box` contêiner do quadro,
 *   `.pf-sst-kpis` os sete cartões (tela e PDF; sete por linha a partir de 1000 px de quadro, o que inclui a folha
 *   do PDF, quatro por linha a partir de 560 px e dois no celular; `.death` o do risco de morte com aberto; o sétimo,
 *   a média de dias para resolver o risco de morte, entrou em 09/12/2026), `.pf-sst-cols` os três
 *   gráficos (três colunas a partir de 1100 px de quadro, as colunas em cima e as duas pizzas embaixo a partir
 *   de 760 px, um por linha abaixo disso), `.pf-cols`/`.pf-col` as colunas de feitos × finalizados por obra,
 *   `.pf-pie` a pizza com a legenda, `table.pf-sstt` a tabela por obra (sobre `pf-cmp`; `.sep` a divisa dos
 *   grupos de colunas). Consulta de contêiner, e não de tela, porque a largura do conteúdo depende da lateral
 *   aberta ou recolhida.
 * - Quadros de 12/11/2026: `.dsh-kpis.k9` oito ou nove cartões em duas linhas (cinco por linha na tela larga e
 *   no papel, três na média, dois no celular); `table.pf-svc` "Serviços medidos em mais de uma obra" (o mapa de
 *   calor sem a rampa de cor: `.strong` a melhor obra da linha, `.tot` a coluna "Todas").
 * - Listas completas de 01/12/2026 (premissa "todo dado no Dashboard geral"): `table.pf-list` as tabelas longas
 *   (sobre `pf-cmp`; `.l` coluna de texto à esquerda, que quebra linha), `.pf-more` o botão "Ver todas (N)",
 *   `.pf-eqs` a barra dos equipamentos por situação, `table.pf-diary` a tabela do Diário de Obra por obra (sobre
 *   `pf-sstt`; desde 20/12/2026, `.rs` a coluna "Responsáveis"), `.pf-span2` bloco em largura total dentro de
 *   `.dsh-cols-21`; no papel, `.pf-flow`/`.pf-band` as faixas de painéis da folha "Controles de obra e SST" (três
 *   colunas; cada painel ocupa uma, duas ou três).
 * - "Prazo · Custo · Qualidade · SST" (01/12/2026): `table.pf-pil` (sobre `pf-cmp`; `td.pc` a célula de um pilar,
 *   com `.v` o número principal, `.pf-state` o tom e `.s` os números de apoio) e `.pf-group-h` o cabeçalho de cada
 *   grupo de quadros (Prazo, Custo, Controles de obra, Qualidade, SST). */
export const PORTFOLIO_STYLE = `
.pf-mods-2 { display: grid; gap: 16px; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); align-items: start; }
.pf-xscroll { overflow-x: auto; max-width: 100%; }
.pf-nodata { margin: 4px 0 0; font-size: 12px; color: #59738a; line-height: 1.45; }
.pf-nodata + .pf-nodata { margin-top: 2px; }
.pf-scope .dsh-tag { margin-left: 2px; }
.t-mut { color: #8ea4b7; font-weight: 500; }

/* Comparativo das obras */
table.pf-cmp { border-collapse: separate; border-spacing: 0; width: 100%; font-size: 12px; font-variant-numeric: tabular-nums; }
.pf-cmp th { text-align: right; font-size: 10px; font-weight: 700; letter-spacing: .05em; text-transform: uppercase; color: #59738a; padding: 0 8px 6px; border-bottom: 1px solid #c4d3df; white-space: nowrap; vertical-align: bottom; background: #fff; }
.pf-cmp th .grp { display: block; font-size: 9px; letter-spacing: .08em; color: #8ea4b7; margin-bottom: 2px; }
.pf-cmp th button { all: unset; cursor: pointer; display: inline-flex; gap: 3px; align-items: center; border-radius: 4px; }
.pf-cmp th button:focus-visible { outline: 2px solid #2a8cc0; outline-offset: 2px; }
.pf-cmp th[aria-sort] button { color: #1a719f; }
.pf-cmp th .ar { display: inline-block; min-width: 8px; color: #1a719f; }
.pf-cmp td { padding: 6px 8px; border-bottom: 1px solid #ebf1f6; text-align: right; white-space: nowrap; background: #fff; }
.pf-cmp th:first-child, .pf-cmp td:first-child { text-align: left; position: sticky; left: 0; z-index: 1; box-shadow: 1px 0 0 #ebf1f6; }
.pf-cmp tbody tr.link { cursor: pointer; }
.pf-cmp tbody tr.link:hover td { background: #f5f9fc; }
.pf-cmp tr.total td { font-weight: 700; background: #f5f8fb; border-top: 1px solid #c4d3df; border-bottom: 0; }
.pf-cmp .ob b, .pf-cmp .ob a { display: block; font-weight: 700; color: #0d1f2b; text-decoration: none; }
.pf-cmp .ob a:hover { color: #1a719f; text-decoration: underline; }
.pf-cmp .ob small { display: block; font-size: 10.5px; font-weight: 500; color: #59738a; }
.pf-cmp .v { font-weight: 700; }
.pf-cmp .s { display: block; font-size: 10px; font-weight: 600; }
.pf-state { display: inline-flex; align-items: center; gap: 5px; font-size: 11px; font-weight: 700; border-radius: 999px; padding: 2px 9px; border: 1px solid; }
.pf-state.good { color: #047857; background: #ecfdf5; border-color: #a7f3d0; }
.pf-state.warn { color: #b45309; background: #fffbeb; border-color: #fde68a; }
.pf-state.bad { color: #be123c; background: #fff1f2; border-color: #fecdd3; }
.pf-state.neutral, .pf-state.here { color: #475569; background: #eef3f7; border-color: #dce6ee; }

/* Mapa de calor */
table.pf-heat { border-collapse: separate; border-spacing: 2px; font-size: 11.5px; font-variant-numeric: tabular-nums; }
.pf-heat th { font-size: 10px; font-weight: 600; color: #59738a; padding: 0 2px 2px; white-space: nowrap; }
.pf-heat th.rowh { text-align: left; padding-right: 8px; font-weight: 700; color: #1b3348; font-size: 11.5px; max-width: 160px; overflow: hidden; text-overflow: ellipsis; }
.pf-heat th.here { color: #8a3f06; }
.pf-heat td { min-width: 42px; height: 26px; text-align: center; border-radius: 3px; font-weight: 600; padding: 0 3px; }
.pf-heat td.open { background: repeating-linear-gradient(45deg, #eef3f7 0 4px, #fff 4px 8px); color: #59738a; font-weight: 500; }
.pf-heat td.none { color: #b6c4d0; font-weight: 500; }
.pf-heat td.here { box-shadow: inset 0 0 0 2px #f3a64a; }
.pf-heat td.strong { font-weight: 700; }
.pf-heat tr.total th { color: #0a364d; }
.pf-ramp { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 6px; font-size: 10.5px; color: #59738a; }
.pf-ramp .bar { display: inline-flex; height: 8px; width: 160px; border-radius: 2px; overflow: hidden; }
.pf-ramp .bar i { flex: 1; }
.pf-ramp .hatch { display: inline-block; width: 12px; height: 10px; vertical-align: -1px; margin-left: 8px; margin-right: 4px; background: repeating-linear-gradient(45deg, #eef3f7 0 3px, #fff 3px 6px); border: 1px solid #c4d3df; }

/* Linhas por obra */
.pf-rows { display: grid; gap: 9px; margin-top: 4px; }
.pf-rowx { display: grid; grid-template-columns: 138px minmax(0, 1fr) auto; gap: 2px 10px; align-items: center; font-size: 12px; font-variant-numeric: tabular-nums; }
.pf-rowx .nm { font-weight: 700; color: #1b3348; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.pf-rowx .nm small { display: block; font-weight: 500; font-size: 10.5px; color: #59738a; overflow: hidden; text-overflow: ellipsis; }
.pf-rowx .meta { text-align: right; white-space: nowrap; font-size: 11.5px; }
.pf-rowx .sub2 { grid-column: 2 / -1; font-size: 11px; color: #59738a; }
.pf-rowx .muted { color: #8ea4b7; font-weight: 500; }
.pf-stackb { display: flex; height: 12px; border-radius: 3px; overflow: hidden; gap: 2px; background: #fff; min-width: 0; }
.pf-stackb b { display: block; height: 100%; }
.pf-stackb a { display: block; height: 100%; }
.pf-stackb a:hover, .pf-stackb a:focus-visible { filter: brightness(0.8); outline: none; }
.pf-rowx a.pf-link { color: inherit; text-decoration: underline; text-decoration-color: currentColor; text-underline-offset: 2px; }
.pf-rowx a.pf-link:hover, .pf-rowx a.pf-link:focus-visible { text-decoration-thickness: 2px; outline: none; }
.pf-bullet { position: relative; height: 16px; background: #eef3f7; border-radius: 3px; min-width: 0; }
.pf-bullet .pl { position: absolute; left: 0; top: 0; bottom: 0; background: #b7d3f6; border-radius: 3px; }
.pf-bullet .me { position: absolute; left: 0; top: 4px; bottom: 4px; background: #1c5cab; border-radius: 2px; }
.pf-pair { display: grid; gap: 3px; min-width: 0; }
.pf-pair > div { display: grid; grid-template-columns: minmax(0, 1fr) 30px; gap: 6px; align-items: center; }
.pf-pair .tr { height: 7px; background: #eef3f7; border-radius: 2px; overflow: hidden; }
.pf-pair .tr b { display: block; height: 100%; border-radius: 2px; }
.pf-pair span.n { text-align: right; font-weight: 700; font-size: 11px; }
.pf-g3 > div { grid-template-columns: minmax(0, 1fr) 46px minmax(0, 1.4fr); gap: 0 10px; }
.pf-g3 .bar { display: block; height: 6px; margin-top: 3px; border-radius: 2px; }
.pf-g3 .cause { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pf-g4 > div { grid-template-columns: minmax(0, 0.8fr) 52px 58px minmax(0, 1.6fr); gap: 0 10px; }

.pf-rowx.total { border-top: 1px solid #c4d3df; padding-top: 7px; }
.pf-rowx.total .nm { color: #0a364d; }
.dsh-grid.pf-wrap .txt { white-space: normal; overflow-wrap: anywhere; }
.dsh-grid.pf-wrap .muted.txt { font-size: 11px; line-height: 1.35; }

/* Sete cartões no topo */
.pf-kpis { container-type: inline-size; }
.dsh .dsh-kpis.k7 { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
@container (min-width: 520px) { .dsh .dsh-kpis.k7 { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
@container (min-width: 1000px) {
  .dsh .dsh-kpis.k7 { grid-template-columns: repeat(7, minmax(0, 1fr)); }
  .dsh .dsh-kpis.k7 .dsh-stat { padding: 11px 12px 12px; }
  .dsh .dsh-kpis.k7 .dsh-stat::before { left: 12px; right: 12px; }
  .dsh .dsh-kpis.k7 .dsh-stat .v { font-size: 22px; gap: 6px; }
}

/* Oito ou nove cartões (12/11/2026): duas linhas */
.dsh .dsh-kpis.k9 { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
@container (min-width: 520px) { .dsh .dsh-kpis.k9 { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
@container (min-width: 1000px) { .dsh .dsh-kpis.k9 { grid-template-columns: repeat(5, minmax(0, 1fr)); } }

/* Quadros de 12/11/2026 */
table.pf-svc td { background: #f5f8fb; color: #1b3348; min-width: 52px; }
table.pf-svc td.none { background: none; }
table.pf-svc td.tot { background: #eaf4fa; color: #0a364d; }
table.pf-svc th.rowh { max-width: 220px; }
.pf-rowx .dsh-tag { vertical-align: 1px; }

/* Listas completas (01/12/2026) */
table.pf-list td.l, table.pf-list th.l { text-align: left; }
table.pf-list td.l { white-space: normal; min-width: 64px; max-width: 280px; overflow-wrap: anywhere; }
table.pf-list td:first-child { min-width: 140px; }
table.pf-list th { padding-top: 0; }
.pf-more { all: unset; cursor: pointer; display: inline-block; margin-top: 6px; font-size: 12px; font-weight: 700; color: #1a719f; border-radius: 4px; }
.pf-more:hover { text-decoration: underline; }
.pf-more:focus-visible { outline: 2px solid #2a8cc0; outline-offset: 2px; }
.pf-eqs { margin: 2px 0 8px; }
.pf-eqs .pf-stackb { height: 14px; }
.dsh-cols-21 > .pf-span2 { grid-column: 1 / -1; }
.pf-ctrl { display: grid; gap: 16px; min-width: 0; }
.pf-group-h { margin: 10px 0 -6px; display: flex; align-items: baseline; gap: 8px; font-size: 12px; font-weight: 800; letter-spacing: .08em; text-transform: uppercase; color: #1a719f; border-bottom: 2px solid #c9e0ee; padding-bottom: 4px; }
.pf-group-h small { font-size: 11px; font-weight: 600; letter-spacing: 0; text-transform: none; color: #59738a; }
table.pf-pil th, table.pf-pil td.pc { text-align: left; }
table.pf-pil td { vertical-align: top; }
table.pf-pil td.pc { white-space: normal; min-width: 170px; }
table.pf-pil td.pc .v { font-weight: 700; }
table.pf-pil td.pc .s { display: block; margin-top: 2px; font-size: 11px; font-weight: 500; color: #59738a; }
table.pf-pil .pf-state { font-size: 10px; padding: 0 7px; vertical-align: 1px; }
.pf-diary th:not(:first-child) { min-width: 56px; }
/* Responsáveis pelo diário (20/12/2026): nomes à esquerda, quebrando linha. */
table.pf-diary th.rs, table.pf-diary td.rs { text-align: left; white-space: normal; min-width: 120px; max-width: 220px; overflow-wrap: anywhere; }

/* Segurança do trabalho (quadro redesenhado em 23/11/2026) */
.pf-sst-box { container-type: inline-size; }
.pf-sst-cols { grid-template-columns: minmax(0, 1fr); }
@container (min-width: 760px) {
  .pf-sst-cols { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
  .pf-sst-cols > .dsh-blk:nth-child(1) { grid-column: 1 / -1; }
}
@container (min-width: 1100px) {
  .pf-sst-cols { grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr) minmax(0, 1fr); }
  .pf-sst-cols > .dsh-blk:nth-child(1) { grid-column: auto; }
}
.pf-sst-box .pf-sst-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; margin: 0; }
@container (min-width: 560px) { .pf-sst-box .pf-sst-kpis { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
@container (min-width: 1000px) { .pf-sst-box .pf-sst-kpis { grid-template-columns: repeat(7, minmax(0, 1fr)); } }
.pf-sst-box .dsh-kpi { border-radius: 10px; padding: 10px 12px 11px; background: #fff; }
.pf-sst-box .dsh-kpi.main { background: #f3f8fe; }
.pf-sst-box .dsh-kpi .l { font-size: 10px; }
.pf-sst-box .dsh-kpi .v { font-size: 26px; }
.pf-sst-box .dsh-kpi .h { font-size: 11.5px; }
.pf-sst-kpis .dsh-kpi .v .dl { font-size: 12px; font-weight: 700; }
.pf-sst-kpis .dsh-kpi.death { border-color: #be123c; background: #fff5f6; }
.pf-cols { display: flex; gap: 6px; margin-top: 6px; }
.pf-col { flex: 1 1 0; min-width: 0; display: grid; grid-template-rows: 150px auto; gap: 4px; text-align: center; }
.pf-col .bars { display: flex; align-items: flex-end; justify-content: center; gap: 3px; border-bottom: 1px solid #c4d3df; min-width: 0; }
.pf-col .c { flex: 1 1 0; max-width: 28px; min-width: 0; height: 100%; display: flex; flex-direction: column; justify-content: flex-end; align-items: center; }
.pf-col .c em { font-style: normal; font-size: 10.5px; font-weight: 700; line-height: 15px; color: #1b3348; font-variant-numeric: tabular-nums; }
.pf-col .c b { display: block; width: 100%; min-height: 1px; border-radius: 3px 3px 0 0; }
.pf-col .nm { font-size: 11px; font-weight: 700; color: #1b3348; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pf-pie { margin-top: 6px; }
.pf-pie .dsh-donut-leg > div { grid-template-columns: 10px minmax(0, 1fr) 34px 36px; }
.pf-pie-note { margin: 8px 0 0; font-size: 11.5px; color: #59738a; }
.pf-pie-note b { color: #1b3348; }
.pf-sstt-scroll { overflow-x: auto; max-width: 100%; margin-top: 4px; }
.pf-sstt th { vertical-align: bottom; white-space: normal; line-height: 1.25; }
.pf-sstt th .grp { white-space: nowrap; }
.pf-sstt th:not(:first-child) { min-width: 62px; max-width: 104px; }
.pf-sstt th .grp { color: #59738a; }
.pf-sstt th.sep, .pf-sstt td.sep, .pf-sstt td.sep ~ td.v { border-left: 1px solid #c4d3df; }
.pf-sstt tr.total td { border-top: 1px solid #c4d3df; }
@container (max-width: 520px) {
  .pf-pie { grid-template-columns: 92px minmax(0, 1fr) !important; }
  .pf-pie svg { width: 92px; height: 92px; }
}

@media (max-width: 1080px) { .pf-mods-2 { grid-template-columns: minmax(0, 1fr); } }
@media (max-width: 640px) {
  .pf-rowx { grid-template-columns: 96px minmax(0, 1fr); }
  .pf-rowx .meta { grid-column: 2; text-align: left; white-space: normal; }
  .pf-rowx .sub2 { grid-column: 2; }
}

/* Papel */
.dsh-paper table.pf-cmp { font-size: 10px; }
.dsh-paper .pf-cmp th { font-size: 7.5px; padding: 0 5px 4px; }
.dsh-paper .pf-cmp th .grp { font-size: 7px; }
.dsh-paper .pf-cmp td { padding: 4px 4px; }
.dsh-paper .pf-cmp .ob small { font-size: 8.5px; }
.dsh-paper .pf-cmp .s { font-size: 8px; }
.dsh-paper .pf-state { font-size: 8.5px; padding: 1px 6px; }
.dsh-paper table.pf-heat { font-size: 10px; border-spacing: 1.5px; }
.dsh-paper .pf-heat th { font-size: 8.5px; }
.dsh-paper .pf-heat th.rowh { font-size: 10px; }
.dsh-paper .pf-heat td { min-width: 34px; height: 21px; }
.dsh-paper .pf-ramp { font-size: 9px; }
.dsh-paper .pf-rows { gap: 6px; }
.dsh-paper .pf-rowx { font-size: 10.5px; grid-template-columns: 124px minmax(0, 1fr) auto; }
.dsh-paper .pf-rowx .meta { font-size: 10px; }
.dsh-paper .pf-rowx .nm small, .dsh-paper .pf-rowx .sub2 { font-size: 9px; }
.dsh-paper .pf-nodata { font-size: 9.5px; }
.dsh-paper .pf-sst > .pf-rowx { grid-template-columns: 74px minmax(0, 1fr) auto; }
.dsh-paper .pf-rowx.total { padding-top: 5px; }
/* Listas completas no papel (01/12/2026): linhas baixas e texto que quebra, para a estimativa de altura da
   impressão (portfolio-print.tsx) valer; as faixas de painéis empilham com o mesmo espaço da folha. */
.dsh-paper table.pf-list { font-size: 9.5px; }
.dsh-paper .pf-list th { font-size: 7.5px; padding: 0 4px 3px; }
.dsh-paper .pf-list td { padding: 2px 4px; line-height: 12px; }
.dsh-paper .pf-list td:first-child { min-width: 0; }
.dsh-paper .pf-list td.l { max-width: none; }
.dsh-paper .pf-flow { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 9px; }
.dsh-paper .pf-band { display: grid; gap: 9px; grid-template-columns: repeat(3, minmax(0, 1fr)); flex: none; }
.dsh-paper table.pf-list.pf-fixed { table-layout: fixed; width: 100%; }
.dsh-paper table.pf-list.pf-fixed td, .dsh-paper table.pf-list.pf-fixed th { white-space: normal; overflow-wrap: anywhere; }
.dsh-paper table.pf-diary { font-size: 8.5px; }
.dsh-paper table.pf-diary th:not(:first-child) { min-width: 0; max-width: none; }
.dsh-paper table.pf-diary th .grp { width: 0; overflow: visible; white-space: nowrap; }
.dsh-paper .pf-diary td { padding: 3px 3px; }
.dsh-paper .pf-diary td.ob { white-space: normal; }
.dsh-paper table.pf-diary th.rs, .dsh-paper table.pf-diary td.rs { min-width: 80px; max-width: 140px; }
.dsh-paper .pf-eqs { margin: 2px 0 4px; }
.dsh-paper .pf-eqs .pf-stackb { height: 10px; }
.dsh-paper table.pf-pil td.pc { min-width: 0; padding: 3px 5px; }
.dsh-paper table.pf-pil td.pc .s { font-size: 8.5px; }
.dsh-paper table.pf-pil .pf-state { font-size: 8px; padding: 0 5px; }
/* Folha "Controles de obra e SST" com dois ou três quadros lado a lado: os números descem para a linha de baixo, senão a coluna do gráfico some. */
.dsh-paper .pf-narrow .pf-rowx { grid-template-columns: 92px minmax(0, 1fr); }
.dsh-paper .pf-narrow .pf-rowx .meta { grid-column: 2; text-align: left; white-space: normal; }
.dsh-paper .pf-narrow .pf-rowx .sub2 { grid-column: 2; }
.dsh-paper .dsh-grid.pf-wrap .muted.txt { font-size: 9.5px; }
.dsh-paper .dsh-kpis.k7 { grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 7px; }
.dsh-paper .dsh-kpis.k7 .dsh-kpi { padding: 6px 8px 7px; }
.dsh-paper .dsh-kpis.k7 .dsh-kpi .v { font-size: 20px; }
.dsh-paper .dsh-kpis.k7 .dsh-kpi .l em { white-space: nowrap; }
.dsh-paper .dsh-kpis.k9 { grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 5px 7px; }
.dsh-paper .dsh-kpis.k9 .dsh-kpi { padding: 4px 8px 5px; }
.dsh-paper .dsh-kpis.k9 .dsh-kpi .v { font-size: 17px; }
.dsh-paper .dsh-kpis.k9 .dsh-kpi .h { font-size: 8.5px; line-height: 1.25; }
.dsh-paper table.pf-svc td { min-width: 40px; }
.dsh-paper .pf-rowx .dsh-tag { font-size: 8.5px; padding: 0 5px; }
.pf-sst-kpis .dsh-kpi .v.t-bad { color: #be123c; }
.pf-sst-kpis .dsh-kpi .v.t-good { color: #047857; }
.dsh-paper .pf-sst-kpis { grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 7px; }
.dsh-paper .pf-sst-kpis .dsh-kpi { padding: 5px 8px 6px; }
.dsh-paper .pf-sst-kpis .dsh-kpi .l { font-size: 8px; }
.dsh-paper .pf-sst-kpis .dsh-kpi .v { font-size: 20px; }
.dsh-paper .pf-sst-kpis .dsh-kpi .v .dl { font-size: 11px; font-weight: 700; }
.dsh-paper .pf-sst-row { grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr) minmax(0, 1fr); flex: none; }
.dsh-paper .pf-col { grid-template-rows: 112px auto; }
.dsh-paper .pf-col .c em { font-size: 9px; line-height: 13px; }
.dsh-paper .pf-col .nm { font-size: 9.5px; }
.dsh-paper .pf-pie svg { width: 100px; height: 100px; margin-top: 0; }
.dsh-paper .pf-pie-note { font-size: 9.5px; margin-top: 5px; }
.dsh-paper .pf-sst-table { flex: 1; }
.dsh-paper .pf-sstt th .grp { font-size: 7px; }
`;
