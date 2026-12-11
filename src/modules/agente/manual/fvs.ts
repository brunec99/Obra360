import type { ManualSection } from './types';

/** Manual da FVS (01/12/2026). A FVS (Fichas de Verificação de Serviço) é um sistema à parte, do Hub de Engenharia,
 * feito e mantido pelo Thiago (AIRON Labs); o Obra 360 tem só o item do menu que a abre e a leitura da Claudia geral
 * (`consultar_fvs`). Escrito a partir do e-mail do Thiago de 01/12/2026, do documento da consulta e da resposta real
 * da FVS. O índice do manual está perto do limite do teste: por isso uma seção só. Quando as datas de liberação
 * passarem a vir do Obra 360 (depende do de-para e da regra de conflito), a parte "Datas de liberação" muda. */
export const sections: ManualSection[] = [
  {
    id: 'fvs-sistema',
    title: 'FVS: onde fica, o que a Claudia lê dela e de onde vêm as datas',
    summary: 'Item 2.6 do menu abre a FVS (sistema à parte); a Claudia lê fichas, NCs, liberações e PQT; datas digitadas na FVS.',
    keywords: [
      'fvs',
      'ficha de verificação',
      'fichas de verificação de serviço',
      'ficha de verificação de serviço',
      'nc',
      'ncs',
      'não conformidade',
      'não conformidades',
      'auditoria pqt',
      'pqt',
      'qualidade',
      'data de liberação',
      'liberação da fvs',
      'onde fica a fvs',
      'como abro a fvs',
      'fvs no menu',
      'claudia fvs',
      'nc no curto prazo',
    ],
    screen: 'fvs',
    body: `## O que é a FVS

A FVS (Fichas de Verificação de Serviço) é o sistema de qualidade da obra: as fichas de cada serviço em cada local, as **NCs** (não conformidades), os painéis, a Evolução e a **Auditoria PQT**. Ela **não é uma aba do Obra 360**: é um sistema à parte, em fvs.atrincorporadora.com.br, com o mesmo login do Portal Inteligência. Quem libera a FVS para cada pessoa é o Portal, não o Obra 360.

### Como abrir

No menu da obra, no grupo **2 · Controles de obra**, o item **2.6 · FVS** (com o ícone de link) abre a FVS numa aba nova do navegador. Quem usou a FVS há pouco naquele navegador entra direto; quem não usou passa pelo Portal e clica na FVS. O item aparece para todos; se a FVS não abrir, a liberação da pessoa é pedida no Portal.

### O que a Claudia lê da FVS

A Claudia geral dos administradores consulta a FVS de qualquer obra, **só para ler**:

- o **painel**: fichas abertas, fechadas, em preenchimento e aguardando assinatura (com as vencidas e as sem data de liberação), NCs registradas, resolvidas e em aberto (graves, vencidas, no prazo), prazo médio para resolver, risco assumido e NCs em aberto por empreiteiro;
- cada **ficha** (serviço, local, empreiteiro, situação, liberação, vencimento e assinatura) e cada **NC** (severidade, local, serviço, empreiteiro, descrição, prazo e origem);
- as **datas de liberação** de cada local × serviço, a meta em dias e se a ficha saiu em dia;
- a **Evolução** mês a mês e as **auditorias PQT** (nota e classificação, depois do "Encerrar e assinar").

Fichas, NCs, assinaturas e datas são lançadas **na própria FVS**: a Claudia não grava nada nela. Com "todas as obras", ela traz o resumo de cada uma; o detalhe é de uma obra por vez.

### Datas de liberação

Na FVS, cada data de liberação é digitada na **tela de cronograma da FVS**, presa a um local e a um modelo de ficha da própria FVS. Esses locais e serviços são cadastros da FVS, **diferentes** dos locais e serviços da Linha de Balanço do Obra 360. Por enquanto as datas **não vêm do planejamento do Obra 360**: para isso falta ligar cada local e cada serviço das duas pontas e decidir qual data vale quando as duas forem diferentes.

### NCs da FVS no curto prazo (09/12/2026)

No Cronograma de curto prazo (1.3), o botão **"NCs da FVS"** abre as não conformidades abertas da obra, por empreiteiro, e "Levar para a semana" transforma cada NC marcada numa linha da semana (Atividade "NC 12 · descrição (local)", empresa do cadastro da obra, término no prazo da NC). O painel inclui as NCs em correção, que contam como abertas. A linha mostra a situação lida da FVS (aberta, em correção, resolvida, por concessão, cancelada), mas quem encerra a NC continua sendo a FVS; o Obra 360 só lê. Detalhes na seção "NCs da FVS" do manual do curto prazo.

Desde 10/12/2026, quando a Claudia lista as NCs de uma obra, cada NC que tem linha na planilha do curto prazo sai com **"programada na semana N (Sim, Não ou sem apontamento)"**, no número de semana da obra, e o começo da lista diz quantas da seleção estão programadas. NC sem essa marca não está na planilha. NC resolvida na FVS não vira Sim sozinha: o Sim e o Não são da obra. As NCs programadas também aparecem contadas na aba 0, no Dashboard geral, no fechamento da semana e no PDF da semana (selo "NC FVS").

### Quando a Claudia não consegue ler

- **"A consulta da FVS ainda não está configurada no servidor"**: falta a chave de acesso no servidor do Obra 360; é com o administrador do servidor.
- **"Esta obra não tem obra correspondente na FVS"**: a obra do Obra 360 não achou obra com a mesma sigla ou o mesmo nome na FVS (a Nova Sede e a SEPAT, por exemplo, não têm FVS).
- **"A FVS não respondeu"**: falha do lado da FVS; tente de novo mais tarde e, se continuar, avise o Thiago com o código que aparece na mensagem.`,
  },
];
