import type { ManualSection } from './types';

/** Manual da FVS (01/12/2026). A FVS (Fichas de Verificação de Serviço) é um sistema à parte, do Hub de Engenharia,
 * feito e mantido pelo Thiago (AIRON Labs); o Obra 360 tem o item do menu que a abre (V1.5.1). A leitura da Claudia geral
 * (`consultar_fvs`) está pronta no ramo `fvs-claudia` e entra quando a variável FVS_OBRA360_TOKEN estiver no servidor;
 * aí esta seção volta a ter as partes "O que a Claudia lê da FVS" e "Quando a Claudia não consegue ler". Escrito a
 * partir do e-mail do Thiago de 01/12/2026. O índice do manual está perto do limite do teste: por isso uma seção só.
 * Quando as datas de liberação passarem a vir do Obra 360 (depende do de-para e da regra de conflito), a parte
 * "Datas de liberação" muda. */
export const sections: ManualSection[] = [
  {
    id: 'fvs-sistema',
    title: 'FVS: onde fica, como abrir e de onde vêm as datas',
    summary: 'Item 2.6 do menu abre a FVS (sistema à parte, mesmo login do Portal); as datas de liberação são digitadas na FVS.',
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
    ],
    screen: 'fvs',
    body: `## O que é a FVS

A FVS (Fichas de Verificação de Serviço) é o sistema de qualidade da obra: as fichas de cada serviço em cada local, as **NCs** (não conformidades), os painéis, a Evolução e a **Auditoria PQT**. Ela **não é uma aba do Obra 360**: é um sistema à parte, em fvs.atrincorporadora.com.br, com o mesmo login do Portal Inteligência. Quem libera a FVS para cada pessoa é o Portal, não o Obra 360.

### Como abrir

No menu da obra, no grupo **2 · Controles de obra**, o item **2.6 · FVS** (com o ícone de link) abre a FVS numa aba nova do navegador. Quem usou a FVS há pouco naquele navegador entra direto; quem não usou passa pelo Portal e clica na FVS. O item aparece para todos; se a FVS não abrir, a liberação da pessoa é pedida no Portal.

### A Claudia e a FVS

Por enquanto a Claudia **não lê** a FVS: fichas, NCs e auditorias se consultam na própria FVS. A leitura pela Claudia está pronta e entra quando a chave de acesso for colocada no servidor do Obra 360.

### Datas de liberação

Na FVS, cada data de liberação é digitada na **tela de cronograma da FVS**, presa a um local e a um modelo de ficha da própria FVS. Esses locais e serviços são cadastros da FVS, **diferentes** dos locais e serviços da Linha de Balanço do Obra 360. Por enquanto as datas **não vêm do planejamento do Obra 360**: para isso falta ligar cada local e cada serviço das duas pontas e decidir qual data vale quando as duas forem diferentes.`,
  },
];
