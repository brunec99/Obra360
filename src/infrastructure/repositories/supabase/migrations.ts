/** Quais migrações o banco já tem, deduzido do que existe nele. As migrações são aplicadas à mão
 * no painel do Supabase e não deixam registro; o que dá para fazer é perguntar ao banco se cada
 * tabela, coluna ou função que uma migração cria está lá. Cada verificação é um `select` de zero
 * linhas, barato, e o código de erro diz se falta a tabela (42P01/PGRST205), a coluna (42703)
 * ou a função (42883/PGRST202). */
export interface MigrationCheck {
  migration: string;
  label: string;
  /** O que garante que a migração foi aplicada. */
  probe:
    | { kind: 'table'; table: string }
    | { kind: 'column'; table: string; column: string }
    | { kind: 'function'; name: string; args: Record<string, unknown> };
  /** O que para de funcionar sem ela. */
  effect: string;
  /** Faz parte do snapshot: sem ela, nenhuma tela carrega. */
  critical: boolean;
}

export const MIGRATION_CHECKS: MigrationCheck[] = [
  {
    migration: '0001_init',
    label: 'Tabelas do planejamento por vagões',
    probe: { kind: 'table', table: 'wagons' },
    effect: 'Nada funciona.',
    critical: true,
  },
  {
    migration: '0002_commit_planning_profiles',
    label: 'Perfis de usuário',
    probe: { kind: 'table', table: 'profiles' },
    effect: 'Login não provisiona perfil.',
    critical: true,
  },
  {
    migration: '0004_prevision_schedule',
    label: 'Cache do cronograma do Prevision',
    probe: { kind: 'table', table: 'prevision_activities' },
    effect: 'Integrações não lê nem salva o cronograma do Prevision.',
    critical: false,
  },
  {
    migration: '0006_sequence_start_date',
    label: 'Início da sequência',
    probe: { kind: 'column', table: 'production_sequences', column: 'start_date' },
    effect: 'Todas as telas.',
    critical: true,
  },
  {
    migration: '0007_teams_progress_baselines',
    label: 'Equipes, lançamentos, compromissos e linhas de base',
    probe: { kind: 'table', table: 'weekly_commitments' },
    effect: 'Todas as telas.',
    critical: true,
  },
  {
    migration: '0008_ifc_repository',
    label: 'Repositório IFC e regras de vínculo',
    probe: { kind: 'table', table: 'link_rules' },
    effect: 'Todas as telas.',
    critical: true,
  },
  {
    migration: '0009_restriction_lead_time',
    label: 'Lead time das restrições',
    probe: { kind: 'column', table: 'restrictions', column: 'lead_time_days' },
    effect: 'Todas as telas.',
    critical: true,
  },
  {
    migration: '0010_activity_network',
    label: 'Rede de atividades e anotações',
    probe: { kind: 'column', table: 'activities', column: 'notes' },
    effect: 'Todas as telas.',
    critical: true,
  },
  {
    migration: '0012_team_registry',
    label: 'Empresa no cadastro de equipes',
    probe: { kind: 'column', table: 'teams', column: 'company' },
    effect: 'Todas as telas.',
    critical: true,
  },
  {
    migration: '0013_monthly_plan',
    label: 'Plano do mês',
    probe: { kind: 'table', table: 'plan_tasks' },
    effect: 'Todas as telas.',
    critical: true,
  },
  {
    migration: '0014_weekly_from_scratch',
    label: 'Planilha semanal escrita do zero',
    probe: { kind: 'column', table: 'weekly_commitments', column: 'work_id' },
    effect: 'Todas as telas.',
    critical: true,
  },
  {
    migration: '0015_ifc_as_data',
    label: 'IFC transcrito em tabelas',
    probe: { kind: 'table', table: 'ifc_elements' },
    effect: 'Envio de IFC e quantitativo.',
    critical: false,
  },
  {
    migration: '0018_ifc_summary',
    label: 'Soma do quantitativo no banco',
    probe: { kind: 'function', name: 'ifc_version_summary', args: { p_version_id: '__probe__' } },
    effect: 'Quantitativo do modelo.',
    critical: false,
  },
  {
    migration: '0019_ifc_fragments',
    label: 'Geometria convertida (Fragments)',
    probe: { kind: 'table', table: 'ifc_fragments' },
    effect: 'Visualizadores 3D, federação e 4D.',
    critical: false,
  },
  {
    migration: '0020_outline_and_supplier',
    label: 'Item e subitem; fornecedor na planilha',
    probe: { kind: 'column', table: 'plan_tasks', column: 'level' },
    effect: 'Todas as telas.',
    critical: true,
  },
  {
    migration: '0021_ifc_federations',
    label: 'Composições do modelo federado',
    probe: { kind: 'table', table: 'ifc_federations' },
    effect: 'Salvar e abrir composições.',
    critical: false,
  },
  {
    migration: '0022_plan_link_types',
    label: 'Tipos de vínculo do plano do mês',
    probe: { kind: 'column', table: 'plan_dependencies', column: 'link_type' },
    effect: 'Todas as telas.',
    critical: true,
  },
  {
    migration: '0023_plan_revisions',
    label: 'Revisões, calendário e datas reais do plano',
    probe: { kind: 'column', table: 'plan_tasks', column: 'schedule_meta' },
    effect: 'Todas as telas.',
    critical: true,
  },
  {
    migration: '0024_long_term_plans',
    label: 'Planejador de longo prazo',
    probe: { kind: 'table', table: 'long_term_plans' },
    effect: 'Planejador de longo prazo.',
    critical: false,
  },
  {
    migration: '0025_work_settings',
    label: 'Configurações da obra (semana 1)',
    probe: { kind: 'table', table: 'work_settings' },
    effect: 'Semana 1 da numeração do curto prazo.',
    critical: false,
  },
  {
    migration: '0026_long_term_wagons',
    label: 'Geração de vagões pelo plano',
    probe: { kind: 'column', table: 'long_term_plans', column: 'synced_revision' },
    effect: 'Gerar vagões a partir do plano.',
    critical: false,
  },
  {
    migration: '0027_planning_snapshot',
    label: 'Leitura do planejamento numa ida só, por obra',
    probe: { kind: 'function', name: 'planning_snapshot', args: { p_work_ids: [] } },
    effect: 'Sem ela as telas carregam pelo caminho antigo, mais lento.',
    critical: false,
  },
  {
    migration: '0028_terminality',
    label: 'Terminalidade: pendências por apartamento, com fotos',
    probe: { kind: 'table', table: 'terminality_photos' },
    effect: 'A aba 5 (Terminalidade) não carrega nem grava; as demais seguem normais.',
    critical: false,
  },
  {
    migration: '0029_work_location',
    label: 'Local da obra para a previsão do tempo nos PDFs',
    probe: { kind: 'column', table: 'work_settings', column: 'latitude' },
    effect: 'Os PDFs do curto prazo saem sem a faixa do tempo e o local da obra não pode ser salvo.',
    critical: false,
  },
  {
    migration: '0030_test_access',
    label: 'Permissão de teste do médio prazo',
    probe: { kind: 'column', table: 'profiles', column: 'test_access' },
    effect: 'O botão "Permissão de teste" da tela de usuários não grava, e ninguém além de admins e desenvolvedores abre o médio prazo.',
    critical: false,
  },
  {
    migration: '0031_module_access',
    label: 'Módulos liberados por usuário',
    probe: { kind: 'column', table: 'profiles', column: 'module_access' },
    effect:
      'A liberação de módulos na tela de usuários não grava, e ninguém além de admins e desenvolvedores abre os módulos em desenvolvimento.',
    critical: false,
  },
  // 0032_access_requests saiu da conferência em 01/12/2026: o pedido de acesso saiu com a tela de login, e a
  // 0065 apaga a tabela (dado pessoal sem uso, revisão do Thiago).
  {
    migration: '0034_terminality_resolution_note',
    label: 'Descrição da correção na terminalidade',
    probe: { kind: 'column', table: 'terminality_items', column: 'resolution_note' },
    effect: 'Resolver uma pendência com o texto "Como foi corrigido" não grava; sem o texto, resolve normalmente.',
    critical: false,
  },
  {
    migration: '0035_agent',
    label: 'Agente de IA: leituras guardadas, uso por pessoa e limites',
    probe: { kind: 'table', table: 'agent_usage' },
    effect: 'O agente de IA não guarda leituras, não contabiliza o custo nem aplica limites; o radar determinístico continua.',
    critical: false,
  },
  {
    migration: '0036_commitment_order',
    label: 'Ordem das linhas da planilha do curto prazo',
    probe: { kind: 'column', table: 'weekly_commitments', column: 'order_index' },
    effect: 'Inserir linha no meio e arrastar linhas na planilha só valem até recarregar: a ordem não fica gravada.',
    critical: false,
  },
  {
    migration: '0037_delete_work',
    label: 'Exclusão de obra pelo administrador',
    // O ator fictício não é admin: a função recusa antes de tocar em qualquer linha.
    probe: { kind: 'function', name: 'delete_work', args: { p_work_id: '__probe__', p_code: '__probe__', p_actor_id: '__probe__' } },
    effect: 'O botão "Excluir obra" das Configurações da obra responde pedindo a migração; nada é apagado.',
    critical: false,
  },
  {
    migration: '0038_lob',
    label: 'Linha de Balanço, fluxos de serviços e medições com fotos',
    probe: { kind: 'table', table: 'lob_activities' },
    effect: 'As visões Linha de Balanço, Fluxos de serviços e Medições da aba 1 respondem "indisponível"; o Planejador e os vagões seguem.',
    critical: false,
  },
  {
    migration: '0039_commitment_local',
    label: 'Local da linha da planilha do curto prazo',
    probe: { kind: 'column', table: 'weekly_commitments', column: 'local_id' },
    effect:
      'O campo Local da planilha da semana só vale até recarregar: o local não fica gravado, e o filtro de local do PDF não acha linhas.',
    critical: false,
  },
  {
    migration: '0040_safety',
    label: 'Segurança do trabalho: vistorias dos TSTs, com fotos',
    probe: { kind: 'table', table: 'safety_photos' },
    effect: 'A aba 6 (Segurança do trabalho) responde "indisponível" e ninguém pode ser marcado como TST; as demais seguem normais.',
    critical: false,
  },
  {
    migration: '0041_agent_global',
    label: 'Claudia geral: uso de IA sem obra ("Geral (várias obras)")',
    probe: { kind: 'function', name: 'agent_usage_allows_general', args: {} },
    effect:
      'A pergunta da Claudia geral que lê várias obras é gravada na obra da tela (ou na primeira consultada), e a linha "Geral (várias obras)" não aparece em Configurações → Agente de IA; o teto do mês segue somando tudo.',
    critical: false,
  },
  {
    migration: '0043_pending_board',
    label: 'Quadro de Restrições (aba 1.4): quadro Kanban com conversa e checklists',
    probe: { kind: 'table', table: 'pending_cards' },
    effect: 'O Quadro de Restrições (aba 1.4) responde "indisponível"; as demais abas seguem normais.',
    critical: false,
  },
  {
    migration: '0044_lob_costs',
    label: 'Apropriação de custos por pacote de serviço (peso do IDP na Linha de Balanço)',
    probe: { kind: 'table', table: 'lob_cost_items' },
    effect: 'A visão Custos da aba 1 pede a migração e não grava; o avanço físico e o IDP da Linha de Balanço seguem pesados pela duração.',
    critical: false,
  },
  {
    migration: '0045_headcount',
    label: 'Histograma de mão de obra: efetivo diário por empresa e função',
    probe: { kind: 'table', table: 'headcount_entries' },
    effect: 'A aba 7 (Histograma) responde "indisponível"; as demais seguem normais.',
    critical: false,
  },
  {
    migration: '0046_production',
    label: 'Controle de produtividade: serviço, equipe e produção do dia',
    probe: { kind: 'table', table: 'production_entries' },
    effect: 'A aba 8 (Controle de produtividade) responde "indisponível"; as demais seguem normais.',
    critical: false,
  },
  {
    migration: '0047_equipment_checklist',
    label: 'Checklist de equipamentos: modelos, equipamentos da obra e inspeções',
    probe: { kind: 'table', table: 'checklist_runs' },
    effect: 'A aba 9 (Checklist de equipamentos) responde "indisponível"; as demais seguem normais.',
    critical: false,
  },
  {
    migration: '0048_checklist_operator',
    label: 'Checklist de equipamentos: link do operador (QR), assinatura e fotos',
    probe: { kind: 'column', table: 'checklist_equipment', column: 'public_token' },
    effect: 'A aba 9 segue lendo, mas não grava inspeção nem equipamento, e o QR do operador não existe.',
    critical: false,
  },
  {
    migration: '0050_weekly_summary',
    label: 'Resumo semanal por e-mail: chave "Receber o resumo semanal" dos admins',
    probe: { kind: 'column', table: 'profiles', column: 'weekly_summary' },
    effect:
      'O resumo de sábado não é enviado a ninguém e a chave em Configurações → Usuários não grava; o envio avulso pelo botão segue funcionando.',
    critical: false,
  },
  {
    migration: '0051_access_usage',
    label: 'Acessos: tempo de uso por pessoa, tela e obra',
    probe: { kind: 'table', table: 'access_usage' },
    effect:
      'O tempo de uso não é registrado (em silêncio) e a aba "Acessos" do Dashboard geral avisa que a contagem não começou; o resto do sistema segue normal.',
    critical: false,
  },
  {
    migration: '0052_checklist_equipment_models',
    label: 'Checklist de equipamentos: escolher os checklists de cada QR',
    probe: { kind: 'column', table: 'checklist_equipment', column: 'extra_model_ids' },
    effect:
      'Cada equipamento segue recebendo só os checklists do tipo dele, e "Checklists do QR" não grava; o resto da aba 3.2 segue normal.',
    critical: false,
  },
  {
    migration: '0053_checklist_location_release',
    label: 'Checklist de equipamentos: nº do equipamento ou pavimento na inspeção e a liberação (uma única vez)',
    probe: { kind: 'column', table: 'checklist_runs', column: 'location' },
    effect: 'O modelo não grava "pedir o nº do equipamento ou pavimento" nem a periodicidade Liberação; o resto da aba 3.2 segue normal.',
    critical: false,
  },
  {
    migration: '0054_checklist_company_repeat',
    label: 'Checklist de equipamentos: empresa do operador e preenchimento repetido no dia',
    probe: { kind: 'column', table: 'checklist_runs', column: 'operator_company' },
    effect:
      'O checklist pelo QR não grava (a empresa do operador é obrigatória ali) e a segunda inspeção do mesmo checklist no dia é recusada; o resto da aba 3.2 segue normal.',
    critical: false,
  },
  {
    migration: '0057_sienge_link',
    label: 'Ligação da obra com o empreendimento do Sienge (orçamento da visão Custos)',
    probe: { kind: 'column', table: 'work_settings', column: 'sienge_building_id' },
    effect: 'A obra não pode ser ligada ao Sienge e o "Buscar do Sienge" da visão Custos fica indisponível; o resto segue normal.',
    critical: false,
  },
  {
    migration: '0059_daily_report',
    label: 'Diário de Obra: diários, fotos e ligações com o Sienge (tipo de equipe, local e código de usuário)',
    probe: { kind: 'table', table: 'daily_reports' },
    effect: 'O módulo 2.4 (Diário de Obra) responde "indisponível"; o resto segue normal.',
    critical: false,
  },
  {
    migration: '0061_stock',
    label: 'Estoque: cadastro de insumos da empresa, códigos de barras, mínimos e movimentações por obra',
    probe: { kind: 'table', table: 'stock_movements' },
    effect: 'O módulo 2.5 (Estoque) responde "indisponível"; o resto segue normal.',
    critical: false,
  },
  {
    migration: '0062_stock_sienge_resource',
    label: 'Estoque: ligação do cadastro de insumos com o insumo do Sienge (posição lida do Sienge)',
    probe: { kind: 'column', table: 'stock_items', column: 'sienge_resource_id' },
    effect: 'O módulo 2.5 (Estoque) responde "indisponível"; o resto segue normal.',
    critical: false,
  },
  {
    migration: '0063_stock_exits',
    label: 'Estoque: registro do envio de cada saída bipada ao Sienge (idempotência e auditoria)',
    probe: { kind: 'table', table: 'stock_exits' },
    effect: 'A saída bipada do módulo 2.5 (Estoque) fica indisponível; posição, movimentações e análises seguem normais.',
    critical: false,
  },
  {
    migration: '0064_pending_card_tag',
    label: 'Quadro de Restrições: etiqueta da restrição (MAT, MO, SST, Método)',
    probe: { kind: 'column', table: 'pending_cards', column: 'tag' },
    effect: 'O Quadro de Restrições (1.4) abre, mas não cria, não edita nem move card; o resto segue normal.',
    critical: false,
  },
  {
    migration: '0066_presence_lists',
    label: 'Lista de presença com a documentação (Histograma 2.2)',
    probe: { kind: 'table', table: 'presence_group_posts' },
    effect:
      'A lista de presença do Histograma fica indisponível e a conferência das listas do grupo para; o resto do histograma segue normal.',
    critical: false,
  },
  {
    migration: '0067_sienge_accounts',
    label: 'Contas do Sienge: a obra escolhe entre o Sienge da ATR e o da Dreamis (Tauá)',
    probe: { kind: 'column', table: 'work_settings', column: 'sienge_account' },
    // A 0068 (a conta nas chaves) não tem sonda: é troca de restrição. Sem ela, só as gravações da Dreamis param.
    effect:
      'As obras seguem no Sienge da ATR como antes; só não dá para ligar uma obra ao Sienge da Dreamis (Tauá) nem usar o diário e o estoque dela.',
    critical: false,
  },
  {
    migration: '0070_sienge_daily_mode',
    label: 'Diário de Obra: como a mão de obra vai ao Sienge, escolhido por obra (por empresa ou por função)',
    probe: { kind: 'column', table: 'work_settings', column: 'sienge_daily_mode' },
    effect:
      'O Diário de Obra segue no padrão da conta do Sienge de cada obra (ATR por empresa e tipo de equipe; Dreamis por função e insumo); Configurações da obra não deixa escolher o modo.',
    critical: false,
  },
  {
    migration: '0080_lob_scenarios_reference',
    label: 'Linha de Balanço: cenários (cópias do cronograma para testar e adotar) e a linha de base de referência dos indicadores',
    probe: { kind: 'table', table: 'lob_scenarios' },
    effect:
      'O seletor "Cronograma" (cenários) não aparece e o IDP segue a linha de base manual mais recente, como antes; trocar a referência e salvar uma linha de base nova falham.',
    critical: false,
  },
  {
    migration: '0079_lob_link_types_milestones',
    label: 'Linha de Balanço: tipos de ligação (TI, II, TT, IT), marcos (duração zero, num local ou na obra inteira) e prazo do marco',
    probe: { kind: 'column', table: 'lob_dependencies', column: 'link_type' },
    effect:
      'Gravar qualquer ligação ou bloco da Linha de Balanço falha (a versão nova grava o tipo da ligação e o prazo). A leitura segue, com todas as ligações como término → início.',
    critical: false,
  },
  {
    migration: '0078_supply_schedule',
    label:
      'Cronograma de suprimentos: macrofluxo padrão, de-para dos serviços da Linha de Balanço, insumos e lead times, insumos por atividade e contratações',
    probe: { kind: 'table', table: 'supply_contracts' },
    effect:
      'A aba Suprimentos do Dashboard geral, Configurações › Suprimentos e › Macrofluxo padrão, o aviso de atividades que faltam na Linha de Balanço e o quadro de suprimentos da aba 0 ficam indisponíveis. O resto segue normal.',
    critical: false,
  },
  {
    migration: '0075_stock_entry_exclusion',
    label:
      'Estoque: excluir o lançamento de uma entrada de nota (depois de excluída no Sienge) e insumos que o Sienge lançou sem entrada no estoque',
    probe: { kind: 'column', table: 'stock_entries', column: 'exclusion_reason' },
    effect:
      'A entrada de nota do módulo 2.5 (Estoque) fica indisponível: não lista as entradas, não avisa o Suprimentos nem lança a nota no Sienge. Posição, saída bipada, movimentações e análises seguem normais.',
    critical: false,
  },
  {
    migration: '0074_work_contractors',
    label: 'Empreiteiros e equipes: cada empresa da obra ligada ao empreiteiro do cadastro único do Hub (id e CNPJ)',
    probe: { kind: 'table', table: 'work_contractors' },
    effect:
      'Configurações da obra não liga os empreiteiros ao portal do Hub e o painel "NCs da FVS" do curto prazo continua achando a empresa só pelo nome. O resto segue normal.',
    critical: false,
  },
  {
    migration: '0073_safety_reopen',
    label: 'Segurança do trabalho: justificativa da reabertura do apontamento (quando, quem, por quê e quantas vezes)',
    probe: { kind: 'column', table: 'safety_items', column: 'reopen_reason' },
    effect: 'Reabrir um apontamento da aba 3.1 falha ao gravar; lançar, editar, finalizar e excluir seguem normais.',
    critical: false,
  },
  {
    migration: '0072_commitment_fvs_nc',
    label: 'Curto prazo: a linha guarda a NC da FVS que programa (painel "NCs da FVS")',
    probe: { kind: 'column', table: 'weekly_commitments', column: 'fvs_nc_id' },
    effect:
      'Levar uma NC da FVS para a semana cria a linha, mas a ligação não fica gravada: ao recarregar, o painel não diz "na semana N", a mesma NC pode entrar de novo e a linha não mostra a situação da FVS.',
    critical: false,
  },
  {
    migration: '0071_purchase_packages',
    label:
      'Central de compras (sem uso desde 15/12/2026, substituída pelo cronograma de suprimentos da 0078): fica a etiqueta EQP do card do quadro',
    probe: { kind: 'table', table: 'purchase_packages' },
    effect: 'O Quadro de Restrições não grava a etiqueta EQP (as outras etiquetas seguem normais). O resto segue normal.',
    critical: false,
  },
  {
    migration: '0069_stock_entries',
    label: 'Estoque: registro de cada entrada de nota (NF-e) conferida, avisada ou lançada no Sienge (idempotência e auditoria)',
    probe: { kind: 'table', table: 'stock_entries' },
    effect:
      'A entrada de nota do módulo 2.5 (Estoque) fica indisponível: não avisa o Suprimentos nem lança a nota no Sienge. Posição, saída bipada, movimentações e análises seguem normais.',
    critical: false,
  },
  {
    migration: '0081_cost_control',
    label: 'Controle de custos: fotos das leituras do Sienge (orçamento atual e parcelas do contas a pagar) por obra e por dia',
    probe: { kind: 'table', table: 'cost_snapshots' },
    effect:
      'A aba 2.1 (Controle de custos) fica indisponível: não lê o Sienge, não grava a foto semanal nem manda o e-mail de segunda-feira. O resto segue normal.',
    critical: false,
  },
  {
    migration: '0082_diario_responsaveis',
    label: 'Responsáveis pelo Diário de Obra: quem recebe o lembrete das 10h e das 15h, por obra',
    probe: { kind: 'table', table: 'daily_report_responsibles' },
    effect:
      'A seção "Responsáveis pelo Diário de Obra" das Configurações da obra fica indisponível e nenhum lembrete do diário sai. O Diário de Obra segue normal.',
    critical: false,
  },
  {
    migration: '0083_user_classes',
    label: 'Classes de usuário: o que cada classe acessa e as classes de cada pessoa',
    probe: { kind: 'table', table: 'user_classes' },
    effect:
      'O quadro "Classes de usuário" e a visão Classes da grade de usuários ficam indisponíveis. Os acessos de hoje continuam valendo, mas não dá para mudá-los.',
    critical: false,
  },
];

export type MigrationStatus = { migration: string; label: string; effect: string; critical: boolean; applied: boolean; detail?: string };

const missingTable = (code?: string) => code === '42P01' || code === 'PGRST205';
const missingColumn = (code?: string) => code === '42703';
const missingFunction = (code?: string) => code === '42883' || code === 'PGRST202';

/** Interpreta o resultado de uma sondagem: ausente quando o código diz "não existe"; qualquer
 * outro erro é "não foi possível verificar", e não vira falso negativo. */
export function interpretProbe(check: MigrationCheck, error: { code?: string; message?: string } | null): MigrationStatus {
  const base = { migration: check.migration, label: check.label, effect: check.effect, critical: check.critical };
  if (!error) return { ...base, applied: true };
  const missing =
    check.probe.kind === 'table'
      ? missingTable(error.code)
      : check.probe.kind === 'column'
        ? missingColumn(error.code) || missingTable(error.code)
        : missingFunction(error.code);
  if (missing) return { ...base, applied: false };
  // Função que existe mas recusa o argumento de sondagem também conta como aplicada.
  if (check.probe.kind === 'function' && error.code && !missingFunction(error.code)) return { ...base, applied: true };
  return { ...base, applied: true, detail: `Não foi possível verificar: ${error.message ?? error.code ?? 'erro desconhecido'}` };
}

export function summarizeMigrations(statuses: MigrationStatus[]) {
  const missing = statuses.filter(s => !s.applied);
  return {
    total: statuses.length,
    applied: statuses.length - missing.length,
    missing: missing.map(s => s.migration),
    criticalMissing: missing.filter(s => s.critical).map(s => s.migration),
  };
}
