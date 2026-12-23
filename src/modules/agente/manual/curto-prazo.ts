import type { ManualSection } from './types';
import { NON_FULFILLMENT_CAUSES } from '../../../domain/entities';

/** Manual da aba 4, Cronograma de curto prazo (29/10/2026): a planilha semanal com Status, causas, PPC e
 * fechamento. Escrito a partir do código dos componentes e do tour; quando o tour ou a documentação
 * divergiam do código, valeu o código. A lista de causas é montada de `NON_FULFILLMENT_CAUSES` para o
 * manual nunca ficar atrás da lista real. */

const causesList = NON_FULFILLMENT_CAUSES.map(c => '- ' + c).join('\n');

export const sections: ManualSection[] = [
  {
    id: 'curto-prazo-visao-geral',
    title: 'Curto prazo: para que serve e como a tela é organizada',
    summary: 'Aba 1.3 (antiga 4): a planilha da semana, suas duas seções, as colunas, os botões do topo e o que cada papel pode fazer.',
    keywords: [
      'curto prazo',
      'planilha da semana',
      'aba 4',
      'aba 1.3',
      '1.3',
      'grupo prazo',
      '1 · prazo',
      'cronograma de curto prazo',
      'colunas',
      'fechamento',
      'para que serve',
      'onde fica',
      'celular',
      'cartão',
      'modo reunião',
      'consulta',
      'papel',
      'quem pode',
    ],
    screen: 'curto-prazo',
    body: `## Para que serve

A aba 1.3, "Cronograma de curto prazo" (grupo **1 · Prazo** do menu; até 12/11/2026 era a aba 4), é a planilha semanal de produção: o que cada empreiteiro se compromete a fazer na semana, se cumpriu ("Sim" ou "Não") e por quê. Tem a mesma estrutura da planilha do Google Sheets que a obra usava e está em produção desde 07/10/2026. Ela se sustenta sozinha: não depende do plano do mês nem de cadastro feito em outra tela. Cada linha é um compromisso.

## As duas seções

Um seletor no topo troca entre as seções, que ficam no endereço da página (o "Voltar" do navegador funciona):

- **"Planilha da semana"**: onde se planeja e se aponta.
- **"Fechamento"**: lê as mesmas linhas e mostra a série do PPC, o Pareto das causas, as justificativas por causa e "Analisar com IA". Desde 12/12/2026, sem as linhas da ATR ENG (equipes de escritório), com o aviso "As N linhas da ATR ENG (equipes de escritório) ficam fora do PPC, do Pareto e das justificativas".

## As colunas

Na ordem da tela: a alça ⠿ de arrastar a linha e a caixa de marcar (para apontar várias linhas), "Empresa", "Semana", "Início", "Término", "Atividade", "Local" (opcional), "Equipe", os dias "SEG" a "SÁB", "Status", "Causas", "Justificativas", a coluna "Apontamento" (botões "Levar ›" e "Limpar"; só aparece quando a semana já tem algum apontamento ou com "Semanas vizinhas" ligado) e, no fim, a coluna "Ações", com "Inserir linha acima" e o ✕ de excluir. A coluna "Ações" fica presa à borda direita da planilha: continua à vista mesmo quando a planilha é rolada de lado. Os dias não se clicam: ficam marcados com "x" sozinhos, a partir de "Início" e "Término".

## O que fica acima da planilha

- **"Semana analisada"**: a semana exibida; a tela abre na semana atual.
- **"Semana atual: N"** com o link "definir semana 1" (ou "alterar semana 1"), que abre as Configurações da obra.
- **"PPC"**: cumpridos sobre o total da semana; entre parênteses, quantas linhas ainda estão sem Status. Desde 12/12/2026 as linhas da **ATR ENG** (equipes de escritório) não entram na conta: com alguma na semana, aparece "(sem ATR ENG)" ao lado. Elas seguem na planilha e recebem Status normalmente.
- **"Gravando…"**: há gravação ainda subindo.
- **"Desfazer"**: volta a última gravação desta sessão.
- **"Semanas vizinhas"**: mostra a anterior acima e a próxima abaixo.
- **"Como preencher"**: lembrete das células.
- **"Gerenciar empreiteiros e equipes"** ("Consultar recursos" para quem só consulta): abre as Configurações da obra, com o cadastro de empreiteiros e equipes, a capacidade de cada equipe e a semana 1.
- **"PDF do planejamento"** e **"PDF do fechamento"**.
- **"Ajustar à tela"**: só em telas largas; esquece as larguras que a pessoa escolheu e volta ao ajuste automático, em que as colunas acompanham a largura da tela.

Abaixo aparecem, quando houver: o aviso de semana encerrada, o erro da última gravação, o aviso de linhas com "Não" aguardando causa, a barra de "linhas marcadas", "Mostrando X de Y linhas" e a frase sobre a ordem das linhas.

No cabeçalho da aba, "Como funciona" abre a explicação longa e "Como usar" inicia o tour que explica cada botão. O "Modo reunião", na navegação do sistema, aumenta o texto inteiro para projetar a planilha na reunião semanal.

## Quem pode fazer o quê

- **Quem vê a aba**: desde 08/11/2026 o curto prazo é **liberado por pessoa**: aparece para quem tem a obra liberada e o módulo "Curto prazo" numa das suas classes de usuário (desde 20/12/2026, Configurações → Classes de usuário); admin e desenvolvedor veem sempre. Antes era aberto a todos com a obra; quem já o usava em 08/11/2026 continuou com acesso. Sem o módulo, a aba some da lateral, o endereço leva ao Dashboard da obra (aba 0), os PDFs também recusam e um pedido ao servidor responde "Módulo não liberado para você. Peça a liberação a um administrador."
- **Consulta (viewer)**: só lê. Sem caixa de marcar, "Desfazer", linha nova, "Inserir linha acima", alça ⠿, ✕ ou alça de arrastar valores; Status, causa e justificativa desabilitados. Pode gerar os PDFs e ver o Fechamento.
- **Planejador, gestor e admin**: incluem, editam e excluem linhas da semana aberta e apontam em qualquer semana.
- **Admin**: também altera linhas de semana encerrada.

## No celular

Abaixo de 1024 px de largura, cada linha vira um cartão com os mesmos campos: atividade e ✕ no topo, "Empresa" e "Equipe", "Local" (só na obra que tem locais cadastrados), "Semana", "Início" e "Término", os dias como pílulas, "Status" e "Causa", "Justificativa" e os botões de apontamento. A linha nova vira o cartão "Nova linha", com o botão "Adicionar". Os filtros de coluna só existem na tabela de telas largas; a barra de linhas marcadas fica fixa no rodapé; a alça de arrastar não existe no cartão, então use as caixas de marcar para apontar várias linhas.`,
  },
  {
    id: 'curto-prazo-incluir-editar-linhas',
    title: 'Incluir, editar, mover, excluir e filtrar linhas',
    summary:
      'Como criar uma linha (embaixo ou no meio), o obrigatório, as listas de Empresa/Local/Equipe/Semana, o calendário, o funil de filtro e a ordem.',
    keywords: [
      'incluir linha',
      'nova linha',
      'inserir linha no meio',
      'inserir linha acima',
      'arrastar linha',
      'mudar a ordem',
      'subir linha',
      'descer linha',
      'adicionar atividade',
      'empresa',
      'coluna local',
      'local da linha',
      'locais da obra',
      'equipe nova',
      'capacidade 3',
      'semana da linha',
      'início',
      'término',
      'mover de semana',
      'excluir linha',
      'excluir várias',
      'tela maior',
      'monitor ou tv',
      'limpar linha em branco',
      'filtro',
      'funil',
      'classificar',
      'ordem das linhas',
    ],
    screen: 'curto-prazo',
    body: `## Incluir uma linha

A última linha da planilha é a linha em branco (fundo azulado). Escreva o que será feito em "Atividade" ("Escreva a atividade e tecle Enter") e tecle Enter, ou saia da linha: a linha passa a existir. No celular, use o cartão "Nova linha" e "Adicionar".

- **Obrigatório**: só a atividade. Linha sem atividade não existe.
- **Opcionais**: "Empresa", "Local", "Equipe", "Início" e "Término". Sem período, a linha nasce na segunda-feira da semana, com término igual ao início.
- A linha nova entra embaixo e fica embaixo; após o Enter, o foco volta à atividade para a próxima.
- Começou a preencher e desistiu: com algo escrito ou escolhido na linha em branco aparecem "Limpar" e um ✕ no fim dela; os dois, ou a tecla Esc, esvaziam a linha sem criar nada. No celular, o cartão "Nova linha" ganha o botão "Limpar".
- Equipe só depois da empresa.

## Inserir uma linha no meio

O botão "Inserir linha acima" (ícone de linhas com seta, ao lado do ✕, no fim de cada linha) abre uma linha em branco logo acima daquela, já no campo da atividade. Ela começa vazia, como a linha em branco do fim: empresa, local e equipe não são copiados da linha de baixo. Escreva e tecle Enter: a linha entra ali, e a linha em branco continua aberta para a próxima, que entra logo abaixo da criada. Esc ou "Cancelar" fecham sem criar; sair da linha depois de criar também fecha. No celular, o mesmo botão fica no topo do cartão e abre o cartão "Nova linha acima de …", com "Inserir" e "Cancelar". Só na semana analisada e para quem pode editar a semana (encerrada: só administradores).

## As listas suspensas

- **"Empresa"**: junta o cadastro de empreiteiros da obra e os nomes já digitados na planilha (acento e maiúsculas não criam duplicata). Pesquise e escolha, ou digite um nome novo e confirme em "Usar “nome”". Trocar a empresa tira da linha a equipe de outra empresa.
- **"Equipe"**: mostra só as equipes da empresa da linha. Digitar um nome novo e confirmar em "Criar equipe “nome” em Empresa" cria a equipe no cadastro daquela empresa com capacidade inicial de 3 atividades por semana (ajustável em Configurações da obra). Sem empresa, a lista diz "Escolha a empresa primeiro.".
- **"Semana"**: da semana 1 da obra até 4 semanas à frente da atual, mais qualquer semana que já tenha linha.

## O local da linha

"Local" (ao lado de "Atividade") diz onde a atividade acontece. É opcional e vem da mesma lista do longo prazo: os "Locais da obra", de cima para baixo, cadastrados em **Configurações da obra** (seção "Locais da obra", aberta a todos que têm a obra, menos Consulta) ou na aba 1.1, em Linha de Balanço → "Locais da obra". A lista não aceita digitar um local novo; para incluir, renomear ou excluir um local, use as Configurações da obra. Linha sem local mostra a célula vazia; para tirar o local de uma linha, escolha "(sem local)" na lista.

- **Para que serve**: filtrar a planilha pelo funil da coluna "Local" e gerar o PDF só de alguns locais (veja a seção dos PDFs).
- **Obra sem locais**: a lista fica travada e o cabeçalho da coluna explica: "Cadastre os locais em Configurações da obra (Locais da obra)". No celular, o campo "Local" só aparece quando a obra tem locais.
- **Copiar para as vizinhas**: o quadradinho no canto da célula "Local" é a alça do Sheets: arraste para baixo ou para cima e o local passa para as linhas por onde passou. Linhas que não podem ser editadas (semana encerrada para quem não é administrador, semana anterior nas vizinhas) ficam de fora, com aviso.
- **O local acompanha a linha**: "Levar ›" cria a linha da semana seguinte com o mesmo local; trocar a "Semana" da linha mantém o local; o "Desfazer" devolve o local anterior (inclusive "sem local") e a exclusão desfeita recria a linha com o local.
- **Local excluído** (nas Configurações da obra ou na aba 1.1): as linhas que o usavam ficam sem local. Renomear um local muda o nome em todas as linhas.
- Segue a regra das outras células da linha: semana encerrada, só administradores; Consulta só lê.

## Início, Término e o calendário

"Início" é o primeiro dia do compromisso e "Término" o último, sempre dentro da semana da linha. Os "x" de SEG a SÁB vêm desses dois campos: para mudar os dias, mude o período. Se o início ficar depois do término, o término acompanha.

## Mover uma linha de semana

Trocar a "Semana" move a linha inteira: início e término andam o mesmo número de semanas, no mesmo dia da semana, e a linha passa a aparecer na semana escolhida. "Levar ›" é diferente: cria uma cópia na semana seguinte sem mexer na original.

## Editar qualquer célula

Tudo é editável na própria célula: lista grava na hora; texto e data, ao sair do campo ou com Enter. A linha fica em âmbar enquanto grava. Apagar a atividade inteira só devolve o nome anterior; editar não muda a posição da linha.

## Excluir uma linha

O ✕ da coluna "Ações", no fim da linha (sempre à vista, presa à borda direita; no celular, no topo do cartão; o perfil de consulta não vê essa coluna), pergunta "Excluir a linha “…”?" e avisa que o apontamento sai junto e que a série do PPC e o Pareto deixam de contar a linha. O aviso seguinte traz "Desfazer", que devolve a linha ao mesmo lugar. Linha já preenchida, com ou sem Status, pode ser excluída do mesmo jeito.

Para excluir várias de uma vez, marque as caixas das linhas e use **"Excluir N"** na barra de linhas marcadas: uma pergunta só ("Excluir N linhas?"), e um "Desfazer" só devolve todas ao lugar, com o Status que tinham.

Se o ✕ não aparece: a pessoa só consulta, ou a semana está encerrada e ela não é administradora. Para corrigir um Sim ou Não errado, não exclua: troque a célula ou use "Limpar".

## Filtrar e classificar (o funil)

Cada cabeçalho tem o funil do Sheets (o de "Local" filtra pelo nome do local), com "Classificar A→Z", "Classificar Z→A", "Remover classificação" e "Filtrar por valores": caixas por valor com contagem, "Selecionar tudo", "Limpar", pesquisa e "(vazias)" para células em branco. O filtro só vale ao clicar em "OK"; marcar todos os valores é não filtrar. Com filtro ativo aparece "Mostrando X de Y linhas" e "Limpar filtros e classificação". O filtro não altera o PPC do topo, que é sempre da semana inteira. Classificar é ação de uma vez: apontar ou editar depois não move a linha, e as novas continuam entrando embaixo.

## Ordem e larguras

A ordem da planilha é salva e vale para todos: sem ninguém ter mexido, é a de inclusão. Para mudar, segure a alça ⠿ do começo da linha e arraste para cima ou para baixo (o filete azul mostra onde ela cai); com a alça selecionada, as setas ↑ e ↓ movem uma posição. No celular, use as setas de subir e descer do cartão. Arrastar e inserir só existem na semana analisada; o "Desfazer" volta a ordem anterior. Linha que muda de semana entra embaixo na semana nova. "Organizar por empresa" junta as linhas de cada empresa (pela data de início) e o funil classifica, mas os dois só valem na sua tela: a faixa avisa "só nesta tela" e oferece "Salvar esta ordem" (grava para todos) e "Voltar à ordem salva" (desfaz); arrastar ou inserir uma linha também salva a ordem que está na tela. Como toda tela do sistema (desde 10/12/2026; o curto prazo foi o primeiro, em 23/11), esta aba ocupa a largura inteira da janela, e as colunas acompanham essa largura sozinhas: redimensionar a janela ou levá-la para um monitor maior ou para a TV amplia a planilha, e ela se reajusta quando a coluna "Apontamento" aparece ou some. Arraste a borda do cabeçalho para mudar a largura de uma coluna (duplo clique volta ao padrão): a partir daí as larguras são as escolhidas, ficam guardadas no navegador e só crescem ou encolhem na proporção da tela. "Ajustar à tela" esquece as larguras escolhidas e volta ao ajuste automático.`,
  },
  {
    id: 'curto-prazo-apontamento',
    title: 'Apontar Sim ou Não, causa, justificativa, Levar e Limpar',
    summary: 'Como registrar o cumprimento de cada linha, por que o Não exige causa, a justificativa, a gravação por trás e as correções.',
    keywords: [
      'apontar',
      'apontamento',
      'status sim',
      'status não',
      'causa obrigatória',
      'escolha a causa',
      'justificativa',
      'realizado',
      'gravando',
      'enter desce',
      'limpar apontamento',
      'status em branco',
      'voltar status para vazio',
      'levar para a próxima semana',
      'linha rosa',
      'não gravou',
      'corrigir apontamento',
    ],
    screen: 'curto-prazo',
    body: `## Status: Sim ou Não

Ao encerrar a semana, registre em cada linha se o compromisso foi cumprido. "Status" é uma lista com "Sim" (verde) e "Não" (vermelho), e uma opção em branco no topo.

- **"Sim"** grava na hora; uma justificativa já escrita sobe junto.
- **"Não"** só é gravado depois que a causa é escolhida. Até lá a linha fica em rosa, a célula "Causas" mostra "Escolha a causa" com contorno vermelho e, acima da planilha, aparece "N linhas marcadas como Não aguardam a causa". Recarregar a página antes de escolher a causa perde a marca.
- Para trocar um "Sim" gravado por "Não", escolha "Não" e a causa; a linha fica marcada do mesmo jeito até a causa entrar.
- **Em branco** (desde 16/11/2026): a opção vazia do topo da lista, ou a tecla Delete (ou Backspace) com a célula em foco, faz o mesmo que o botão "Limpar": a linha volta a ficar sem Status, na hora, e o aviso traz o "Desfazer".

## Causa do não cumprimento

A célula "Causas" só abre quando o Status é "Não" (nas outras: "A causa só é pedida quando o Status é Não."). A causa vem de uma lista fechada, para as falhas poderem ser somadas: é dela que sai o Pareto do Fechamento. A lista completa está na seção de causas e perguntas frequentes.

## Justificativa

Texto livre ao lado da causa, em qualquer ordem. Pode ser escrita **antes** do Status: fica guardada na linha ("Será gravada junto com o Status.") e sobe com o "Sim" ou com a causa. Com a linha já apontada, grava ao sair do campo. Aparece em "Justificativas por causa", no Fechamento.

## A planilha não espera o servidor

O que você escolhe aparece na hora e a gravação segue por trás: um filete âmbar na linha e o "Gravando…" no topo dizem que ainda há algo subindo; nada trava, e as gravações entram numa fila, na ordem. Se o servidor recusar, aparece "Não foi possível salvar." com o motivo, no canto da tela e acima da planilha, até a próxima ação; a linha marcada como "Não" continua marcada em vez de voltar calada.

## Teclado

Enter desce para a mesma coluna da linha de baixo e Shift+Enter sobe (em Status, Causas, Justificativas, Atividade, Semana, Início e Término). Nos campos de texto, as setas para cima e para baixo também mudam de linha. Sair da célula é o que grava; na última linha, Enter só confirma.

## Os botões da coluna "Apontamento"

- **"Levar ›"**: cria a mesma linha (empresa, equipe, atividade e período) na semana seguinte, sem apontamento. A origem não muda e, se tinha "Não", ele continua no PPC dela. Aparece na linha com "Não" ou, com "Semanas vizinhas" ligado, em qualquer linha, e só quando a semana seguinte está aberta para você. Se já existe linha igual na semana seguinte, vira "Levar de novo" e avisa que criará outra. Para levar várias de uma vez, marque as caixas e use "Levar N" na barra de linhas marcadas (seção do lote).
- **"Restrição"**: transforma o não cumprido numa restrição de um vagão, que aparece no detalhe do vagão (no "Planejamento de vagão", que desde 12/11/2026 não tem número no menu e abre pelo botão "Planejamento de vagão" dentro da aba 1.1). Em desenvolvimento: só aparece para desenvolvedores.
- **"Limpar"**: desfaz um "Sim" ou "Não" marcado por engano. Tira Status, causa e justificativa; a linha continua, sem Status. Limpa na hora, sem janela de confirmação: o aviso "Apontamento limpo." traz o "Desfazer", que devolve os três como estavam. Só pergunta antes ("Limpar o apontamento de “…”?") na linha com "Não" sem causa da lista (dado antigo), porque esse o "Desfazer" não consegue devolver.

## Apontamento em qualquer semana

Status, causa, justificativa e "Limpar" ficam abertos em qualquer semana, inclusive nas encerradas, para planejador, gestor e admin. Só o perfil de consulta não aponta.

## Como corrigir um apontamento errado

Troque a célula: escolha o outro Status (e a causa, se for "Não"); para deixar sem Status, escolha a opção em branco da lista, tecle Delete na célula ou use "Limpar". Não exclua a linha: excluir apaga o compromisso e o tira da série do PPC e do Pareto. Se acabou de gravar, "Desfazer" (ou Ctrl+Z) volta a última gravação; vale também para o "Limpar".`,
  },
  {
    id: 'curto-prazo-lote-alca-desfazer',
    title: 'Apontar várias linhas de uma vez e Desfazer',
    summary: 'A barra de linhas marcadas, a alça de arrastar como no Sheets e o Desfazer (botão, Ctrl+Z e o aviso).',
    keywords: [
      'lote',
      'várias linhas',
      'marcar linhas',
      'linhas marcadas',
      'aplicar a',
      'alça',
      'arrastar',
      'copiar para baixo',
      'quadradinho',
      'desfazer',
      'ctrl+z',
      'voltar atrás',
      'marcar todas',
      'ficam de fora',
    ],
    screen: 'curto-prazo',
    body: `## Marcar linhas e aplicar de uma vez

Cada linha tem uma caixa de marcar na primeira coluna; a do cabeçalho marca todas as linhas visíveis. Com linhas marcadas aparece a barra **"N linhas marcadas"** (acima da planilha no computador, fixa no rodapé no celular):

- **"Marcar todas (N)"**: marca todas as que passam nos filtros.
- **"Status"**: "Manter como está", "Sim" ou "Não".
- **"Causa"**: "Manter" ou uma causa da lista; desabilitada quando o Status escolhido é "Sim".
- **"Justificativa"**: "Manter" ou "Trocar por…", que abre o campo do texto novo ("Em branco apaga a justificativa das marcadas").
- Embaixo de cada campo, **"Hoje: …"** mostra o valor atual nas marcadas ("vários" quando diferem, "vazio" quando não há).
- **"Aplicar a N"** grava tudo numa ida só ao servidor; **"Desmarcar"** limpa a seleção.
- **"Excluir N"** (em vermelho) apaga as linhas marcadas: pergunta uma vez ("Excluir N linhas?"), e o "Desfazer" devolve todas ao lugar. Só aparece para quem pode excluir; marcadas de semana que só aceita apontamento (a anterior das "Semanas vizinhas" ou uma encerrada) ficam de fora, e a pergunta diz quantas.
- **"Levar N"**: leva as marcadas para a semana seguinte de uma vez, sem janela de confirmação. Cada linha é copiada sem apontamento e a original fica como registro. Vão as mesmas que o "Levar ›" da linha levaria: a que tem o "Não" gravado (com "Semanas vizinhas", qualquer uma), desde que a semana seguinte esteja aberta para você. As que já foram levadas ficam de fora (para repetir, use o "Levar de novo" da linha). Quando alguma fica, o botão diz **"Levar 3 de 5"** e, ao passar o mouse, conta o motivo: "já levada", "sem Não gravado" ou "com a semana seguinte encerrada". Sem nada a levar entre as marcadas, o botão não aparece. O aviso diz quantas foram e para qual semana e traz **um "Desfazer" só**, que apaga todas as linhas criadas. As levadas saem da seleção; as que ficaram continuam marcadas. O mesmo comando está no botão direito sobre as linhas marcadas ("Levar 3 para a semana 52").

Regras, linha a linha: "Não" exige causa (a da barra ou a que a linha já tinha); "Sim" não tem causa; "Manter como está" numa linha sem Status não grava nada. As linhas que não dão para gravar ficam de fora, e a barra avisa antes: "N linhas ficam de fora: sem Status" ou "Não sem causa". Se nada muda: "Nada a gravar: as marcadas já estão assim." Depois de aplicar, a barra volta a "Manter como está".

Limites: até 500 linhas por aplicação, tudo ou nada (uma linha recusada derruba o lote, com um erro só). Com a planilha filtrada, só as linhas à vista contam. Com "Semanas vizinhas", a seleção atravessa as três semanas.

## A alça de arrastar (como no Sheets)

Ao passar o mouse numa célula de "Status", "Causas" ou "Justificativas", aparece um quadradinho no canto inferior direito. Arraste para baixo ou para cima e solte: o valor da célula de origem é copiado nas linhas por onde o ponteiro passou, numa gravação só; as linhas alvo ficam realçadas durante o arrasto.

- **Status "Sim"** copia o Sim. **Status "Não"** copia o Não com a causa da origem nas linhas sem causa; sem causa em nenhuma das duas, a linha fica "aguardando a causa", como no clique.
- **Causa** só entra em linha com "Não"; as outras ficam de fora ("Nenhuma linha recebeu o valor: sem Não.").
- **Justificativa** em linha sem Status fica como rascunho, para subir com o Status.
- Origem vazia: "A linha de origem está sem Status." ou "A linha de origem está sem causa.".

A alça só existe na tabela de telas largas; no celular, use as caixas de marcar. Se o navegador tomar o gesto (rolagem por toque), nada é gravado.

## Desfazer

O botão **"Desfazer"**, ao lado do PPC, volta a última gravação desta sessão; ganha "(N)" quando há mais de uma na pilha e, ao passar o mouse, diz o que vai desfazer. **Ctrl+Z** (Cmd+Z no Mac) fora de um campo de texto faz o mesmo; dentro de um campo, Ctrl+Z desfaz a digitação do próprio campo. Os avisos de lote, alça, "Levar" (de uma linha ou "Levar N"), exclusão e "Limpar" trazem o próprio "Desfazer", que desfaz aquela ação em particular (o aviso fica 8 segundos).

Desfaz: apontamento (de uma linha, do lote ou da alça), justificativa, "Limpar", edição de célula, "Levar" (apaga a linha criada; no "Levar N", todas as do lote), exclusão (recria a linha no mesmo lugar e regrava o Sim/Não), linha nova ou inserida (apaga) e arrasto de linha (volta a ordem anterior). Uma equipe criada pela linha fica no cadastro.

Limites: guarda as últimas 20 ações; recarregar a página zera a lista, como no Sheets; não há "Refazer"; desfazer é uma gravação comum e passa pelas mesmas regras de semana encerrada e papel. Desfazer uma ação antiga pelo aviso não desfaz as que vieram depois nas mesmas linhas.`,
  },
  {
    id: 'curto-prazo-semanas',
    title: 'Semanas: navegação, numeração, Semanas vizinhas e semana encerrada',
    summary: 'Como trocar de semana, de onde vem o número da semana (semana 1), a visão das vizinhas e quando a semana trava.',
    keywords: [
      'semana analisada',
      'semana atual',
      'semana 1',
      'numeração',
      'número da semana',
      'semanas vizinhas',
      'semana anterior',
      'próxima semana',
      'semana encerrada',
      'travou',
      'não consigo editar',
      'terça-feira',
      'só administradores',
      'levar para a semana seguinte',
    ],
    screen: 'curto-prazo',
    body: `## Trocar de semana

O seletor **"Semana analisada"** lista as semanas da obra, da mais recente para a mais antiga, como "N · dd/mm a dd/mm", com "(atual)" na semana de hoje. Entram a semana 1 da obra até quatro semanas à frente da atual, mais qualquer semana que já tenha linha. A tela abre na semana atual.

A semana escolhida fica no **endereço da página**: recarregar mantém a semana, e o link copiado (do navegador ou por "Copiar o link desta tela", no menu do botão direito) abre na mesma semana para outra pessoa. A semana atual não aparece no endereço: o endereço sem semana abre sempre a semana de agora, e voltar à atual pelo seletor limpa o endereço. Trocar de semana não enche o "Voltar" do navegador, que sai da tela de uma vez. "Curto prazo" no menu lateral abre a semana atual. As abas "Planilha da semana" e "Fechamento" mantêm a semana: ir ao Fechamento e voltar pela aba reabre a planilha na semana em que você estava (o seletor de semana do Fechamento continua próprio). Link de uma semana que a obra não tem abre a atual.

## De onde vem o número da semana

O número é cumulativo, contado a partir da **semana 1 da obra**, definida em Configurações da obra, bloco "Numeração das semanas" (o link "definir semana 1" / "alterar semana 1", ao lado de "Semana atual", leva até lá). Informe "Pelo número da semana atual" (a planilha diz 113, e o sistema conta para trás) ou "Pela data da semana 1" (qualquer dia vale pela segunda-feira); há também "Voltar à numeração automática".

Sem semana 1 definida, a contagem começa na primeira semana com linha na planilha, e a planilha de origem pode ter outra contagem até a semana 1 ser ajustada. Semanas anteriores à semana 1 aparecem com número zero ou negativo, de propósito (acontece em histórico importado).

## Semanas vizinhas

A caixa **"Semanas vizinhas"** mostra, na mesma planilha e com os mesmos filtros de coluna, a semana anterior acima e a próxima abaixo da analisada. Cada semana ganha uma faixa com "Semana anterior", "Semana analisada" ou "Próxima semana", o período, as linhas (ou "N de M linhas com esses filtros") e o PPC. Serve para planejar um empreiteiro de cada vez: filtre a "Empresa" e veja o que faltou, o que continua e o que vem.

- **Semana anterior**: linhas esmaecidas; só aceita apontamento e "Levar ›", mesmo aberta. A faixa avisa: "Só apontamento e "Levar p/ próxima". Para editar as linhas, escolha esta semana no seletor."
- **Próxima semana**: editável como a analisada, se não estiver encerrada; sem linha em branco, alça de arrastar nem "Inserir linha acima" (para isso, escolha-a no seletor).
- Nessa visão, "Levar ›" aparece em **qualquer** linha: a cópia entra na semana seguinte sem apontamento e sem marca de continuação.
- A classificação pelo funil vale só para a analisada; as vizinhas ficam na ordem de inclusão. Antes da semana 1 não há semana anterior. A escolha fica lembrada no navegador.

## Semana encerrada

A semana fica aberta até a **terça-feira seguinte, inclusive**. A partir da quarta-feira:

- **Incluir, editar ou excluir linhas** (inclusive mover uma linha para dentro ou para fora dela): só administradores. Para os demais, as células da linha ficam desabilitadas, a linha em branco some e o ✕ não aparece, com o aviso "Semana encerrada em dd/mm/aaaa: Realizado, causa e justificativa continuam abertos; incluir, editar ou excluir linhas, só administradores." O admin vê "…: você está alterando como administrador."
- **Apontar é livre**: Status, causa, justificativa e "Limpar" continuam abertos para planejador, gestor e admin.
- **"Levar ›"** confere a semana de destino, não a de origem: dá para levar uma linha de semana encerrada para a seguinte, desde que a seguinte esteja aberta.
- O servidor confere o mesmo; a recusa diz "A semana de dd/mm a dd/mm foi encerrada em dd/mm: só administradores podem alterá-la."

"Hoje", para essa regra, é a data de São Paulo.

## Levar uma tarefa não feita para a semana seguinte

Na linha com "Não", clique em "Levar ›". A cópia entra na semana seguinte sem apontamento, e o aviso traz "Desfazer". Para várias de uma vez, marque as caixas das linhas e clique em "Levar N" na barra de linhas marcadas: um "Desfazer" só devolve o lote inteiro. A original fica como registro: o "Não" continua no PPC e a causa no Pareto. Com "Semanas vizinhas", dá para levar também a linha que continua ("Sim") ou a sem Status, e da anterior para a analisada.`,
  },
  {
    id: 'curto-prazo-fechamento',
    title: 'Fechamento: PPC, série, Pareto das causas, justificativas e Analisar com IA',
    summary: 'Como o PPC é calculado, como ler a série e o Pareto, o recorte por empreiteiro e equipe e o que faz o botão de IA.',
    keywords: [
      'ppc',
      'como calcula o ppc',
      'série do ppc',
      'fechamento',
      'pareto',
      'causas mais frequentes',
      'justificativas por causa',
      'temas',
      'analisar com ia',
      'não configurado',
      'recorte',
      'empreiteiro',
      'período',
      'esta semana',
      'obra inteira',
    ],
    screen: 'curto-prazo',
    body: `## Como o PPC é calculado

PPC é o número de linhas cumpridas ("Sim") dividido pelo total de linhas assumidas na semana. Nunca é a média dos percentuais executados. Linha sem Status conta como não cumprida até ser apontada; por isso o PPC do topo mostra "(N sem status)". Semana sem linha mostra "—". Filtros de coluna não mudam o PPC, que é sempre da semana inteira.

## A seção "Fechamento"

Escolha "Fechamento" no seletor de seções. Ela lê as linhas da planilha e mais nada. No topo:

- **"Semana analisada"**: a semana destacada na série e usada pelo Pareto, pelas justificativas e pela IA quando o período é "Esta semana". Abre na semana atual.
- **"Empreiteiro"** e **"Equipe"**: recortam a série, o Pareto, as justificativas e a análise com IA. Marque ou desmarque na lista e confirme; marcar tudo é não filtrar. "Limpar" tira o recorte, e "Recorte ativo: …" lembra que ele está ligado.
- O "?" ao lado de cada título explica a leitura.

## Série do PPC

Barras das últimas 12 semanas, da mais antiga para a mais recente, com o percentual e o rótulo "S<número>". Barra cheia é semana apurada; barra hachurada é semana em aberto (tem linha sem Status) e fica fora da média; a faixa âmbar é a semana analisada; o tracejado é a média das apuradas. Acima, os cartões "PPC médio das semanas apuradas" (em alerta abaixo de 70%), "Semanas apuradas · em aberto" e, desde 10/12/2026, "PPC das NCs da FVS · semana N" (Sim ÷ linhas da semana analisada que vieram do painel "NCs da FVS", com quantas tiveram Não; essas linhas continuam no PPC da semana e na média). Sem linhas na obra: "Nenhum compromisso registrado ainda: a série começa na primeira linha da planilha."

## Pareto das causas

Conta as linhas com Status "Não" e causa apontada, da mais frequente para a menos, na tabela "Causa", "Ocorrências", "Participação" e "Acumulado". As barras em vermelho são as poucas causas que somam os primeiros 80% das falhas, e o aviso resume: "N causas respondem por X% das falhas…". O seletor **"Período"** escolhe "A obra inteira" (padrão) ou "Esta semana"; numa semana só, cada causa aparece uma ou duas vezes e a ordem diz pouco. Sem falhas: "Nenhuma falha apurada ainda. O Pareto se forma quando as linhas não cumpridas recebem a causa."

## Justificativas por causa

As falhas agrupadas por causa, na ordem do Pareto, com "N falhas · N justificadas" e o texto de cada linha (ou "Sem justificativa"). Os temas são termos que se repetem em duas ou mais justificativas da mesma causa. Clique na causa para abrir ou fechar. "Pesquisar justificativas" filtra pelo texto da justificativa, da atividade, do empreiteiro ou da equipe, sem diferenciar acentos. Valem o mesmo período e recorte do Pareto.

## Analisar com IA

No fim das justificativas, **"Analisar com IA"** envia as linhas não cumpridas do recorte atual (período, empreiteiro e equipe) a um modelo de IA, que devolve temas por causa, padrões por empreiteiro e cinco ações recomendadas, em "Leitura da IA · N linhas". Só lê: nada é gravado. O botão fica desabilitado sem falha no recorte; enquanto roda, mostra "Analisando…" e "Lendo as justificativas…".

- **"Análise com IA não configurada: defina ANTHROPIC_API_KEY."**: o servidor está sem a chave do serviço de IA. Não se resolve na tela: peça ao administrador do sistema para configurar a chave no servidor (a mesma que liga a assistente de IA).
- "Não foi possível analisar agora. Tente de novo em instantes.": falha momentânea; repita depois.
- "Você não tem acesso a esta obra.": seu usuário não tem a obra liberada.`,
  },
  {
    id: 'curto-prazo-pdf-impressao',
    title: 'Imprimir: PDF do planejamento e PDF do fechamento',
    summary:
      'Os dois PDFs da semana, a janela de empreiteiros, locais e ordem, o painel do fechamento com o ranking das obras e a faixa do tempo.',
    keywords: [
      'pdf',
      'imprimir',
      'salvar como pdf',
      'pdf do planejamento',
      'pdf do fechamento',
      'resultados semana',
      'painel do fechamento',
      'ranking das obras',
      'ppc geral',
      'empreiteiros no pdf',
      'pdf por local',
      'filtrar por local',
      'ordem das linhas',
      'tempo',
      'clima',
      'previsão do tempo',
      'chuva',
      'paisagem',
      'logo',
    ],
    screen: 'curto-prazo',
    body: `## Os dois PDFs

Acima da planilha há dois botões, visíveis para todos os papéis:

- **"PDF do planejamento"**: a semana analisada no formato da planilha da obra, para distribuir antes da semana. O arquivo recebe o nome "PCP-<código da obra> - Semana N".
- **"PDF do fechamento"**: a mesma planilha com as colunas "Realizado" (Sim em verde, Não em vermelho), "Causas" e "Justificativa". O nome é "PCP-<código da obra> - Resultados Semana N". Gere depois de apontar o Sim e o Não da semana. Por padrão, a primeira página é o painel do fechamento (abaixo) e a planilha vem depois.

## A janela antes do PDF

Os dois botões abrem a mesma janela ("Escolha os empreiteiros e a ordem das linhas.", ou "Escolha os empreiteiros, os locais e a ordem das linhas." quando há local na semana):

- **"Ordem das linhas"**: "Por empreiteiro" (as linhas de cada empresa juntas, pela data de início, como na planilha da obra) ou "Por data de início" (data primeiro, depois empresa).
- **"Empreiteiros"**: a lista dos empreiteiros da semana com o número de linhas de cada um, "Selecionar tudo", "Limpar", pesquisa e "(sem empreiteiro)" para linhas sem empresa. Se a coluna "Empresa" da planilha estiver filtrada, a janela já começa com essa seleção.
- **"Local"**: aparece quando alguma linha da semana tem local. Mesmo estilo da lista de empreiteiros: os locais da semana de cima para baixo, com o número de linhas de cada um, "(sem local)" para as linhas sem local, "Selecionar tudo", "Limpar" e pesquisa. Começa com todos marcados; se a coluna "Local" da planilha estiver filtrada, começa com essa seleção.
- **"Painel na primeira página"** (só no PDF do fechamento, já marcado): desmarcado, o PDF sai só com a planilha.
- O rodapé diz "N linhas no PDF" (já contando empreiteiros e locais juntos), "Marque ao menos um empreiteiro." ou "Marque ao menos um local."; "Gerar PDF" abre o documento numa aba nova.

Os outros filtros e a classificação da planilha não vão para o PDF: só a escolha de empreiteiros e locais e a ordem. Para um PDF de cada local, gere uma vez para cada local.

## A aba do PDF

A página abre fora do layout do sistema, em A4 paisagem, e chama sozinha o diálogo de impressão do navegador. Nele, escolha "Salvar como PDF" e o modo paisagem; o título da página vira o nome do arquivo. Se o diálogo não abrir, use o botão "Imprimir / Salvar PDF" no topo da aba. Uma linha ao lado diz quantas linhas saíram, a ordem, quem ficou "fora do PDF" e o recorte de local. É preciso estar logado; a página respeita o acesso às obras do usuário e exige o módulo "Curto prazo" liberado para ele. Se a janela recortou por local e a lista de locais não carregar, a aba mostra "Não foi possível carregar os locais da obra…" em vez de imprimir: feche e gere de novo.

O cabeçalho repete em cada folha: os logos da ATR e da Takt, "PLANEJAMENTO DE CURTO PRAZO <NOME DA OBRA>", "Semana analisada: N" e "Semana atual: N"; depois as datas de cada dia e as colunas "Empreiteiro", "Semana", "Início", "Término", "Atividade", "Local" (só quando alguma linha impressa tem local), "Equipe" e "Seg." a "Sáb" com os "x" do calendário. Com locais desmarcados, o título traz embaixo o recorte, por exemplo "Local: Torre A, Torre B" (e "sem local" quando também saem linhas sem local). A linha que veio do painel "NCs da FVS" sai com o selo **"NC FVS"** (contornado, em negrito) antes da atividade, nos dois PDFs. Semana sem linha imprime "Semana sem linhas no planejamento."

## O painel na primeira página do fechamento

Uma folha com o mesmo cabeçalho e "RESULTADOS DA SEMANA N". Tudo conta só até a semana analisada (o PDF de uma semana antiga sai igual depois) e sempre a obra inteira: os empreiteiros e os locais desmarcados na janela saem só da planilha, e o rodapé avisa.

- **Frase de resumo**: o PPC da semana, a diferença para a semana anterior e para a média, a posição no ranking e a principal causa.
- **Quatro números**: "PPC da semana N" (com "em aberto" se houver linha sem Status e, quando a semana tem NC da FVS programada, "PPC das NCs da FVS: 67% (2 de 3)" embaixo), "Em relação à semana N" (em pontos percentuais), "Média das últimas 12 semanas" e "PPC geral da obra", com a posição ("2º de 6") e a média das obras.
- **"PPC da semana e das anteriores"**: as 12 semanas até a analisada, como a série do Fechamento.
- **"Ranking das obras · PPC geral"**: todas as obras ativas pelo nome, ordenadas pelo PPC geral, com a obra do PDF destacada e o PPC de cada uma na mesma semana do calendário. De outra obra só aparecem esses números. Obra com menos de 4 semanas apuradas fica no fim, "em início", sem posição.
- **"Causas na semana N"**, com a posição de cada causa no Pareto da obra, e **"Principais causas na obra · Pareto"**, com as causas que somam 80% em vermelho.

PPC geral é cumpridos ÷ assumidos de todas as semanas apuradas, somando as linhas; semana com linha sem Status fica fora das médias e do ranking. Desde 12/12/2026 o painel e o ranking deixam de fora as linhas da ATR ENG (equipes de escritório), com uma nota no rodapé quando a obra tem alguma; a planilha de resultados das páginas seguintes continua listando essas linhas.

- **"Ranking das obras indisponível no momento."**: o servidor não respondeu a tempo. O painel sai sem a comparação; gere de novo em instantes.

## O tempo no fim do PDF

Nos dois PDFs, o fim do documento traz a faixa do tempo da semana: seis quadros de segunda a sábado com ícone, descrição ("Céu limpo", "Chuva", "Nublado"…), temperaturas ("máx 28° · mín 19°"), chuva em milímetros (e a probabilidade, só na previsão) e a marca "obs." (dia já observado) ou "prev." (previsão). Dias com chuva relevante ficam destacados. O título é "Previsão do tempo para a semana" quando tudo é previsão, "Tempo na semana" quando tudo já passou, ou um misto na semana corrente. Abaixo, uma frase-resumo e "Fonte: Open-Meteo · lugar · consultado em …".

- **"Tempo não incluído: informe o local da obra em Configurações da obra."**: a obra não tem local cadastrado. Informe o endereço em Configurações da obra para o tempo entrar.
- **"Tempo indisponível no momento."**: o serviço de previsão não respondeu. O PDF espera no máximo 4 segundos e sai assim mesmo; gere de novo mais tarde se o tempo for importante.`,
  },
  {
    id: 'curto-prazo-ncs-fvs',
    title: 'NCs da FVS: levar não conformidades abertas para a semana',
    summary:
      'O painel "NCs da FVS" da planilha: NCs abertas por empreiteiro, filtros, "Levar para a semana" e a situação lida da FVS na linha.',
    keywords: [
      'ncs da fvs',
      'nc da fvs',
      'nc na semana',
      'não conformidade na semana',
      'não conformidades abertas',
      'levar para a semana',
      'levar nc',
      'painel ncs',
      'nc resolvida',
      'nc aberta na fvs',
      'nc em correção',
      'empreiteiro da nc',
      'sem empreiteiro',
      'fvs no curto prazo',
      'botão ncs da fvs',
      'ncs programadas',
      'ppc das ncs da fvs',
      'selo nc fvs',
      'pelo portal',
    ],
    screen: 'curto-prazo',
    body: `## NCs da FVS na semana (09/12/2026)

Na barra da planilha, ao lado de "Semanas vizinhas", o botão **"NCs da FVS"** (com a quantidade de NCs abertas, quando já lidas) abre um painel encostado à direita da tela, sem esconder a planilha. Ele lista as **não conformidades abertas da obra na FVS** (o sistema de qualidade, à parte do Obra 360), agrupadas por **empreiteiro**, do que tem mais NC aberta para o que tem menos. Desde 11/12/2026 a NC **em correção** (o empreiteiro já começou a corrigir) também entra e conta como aberta, com o selo "em correção"; as NCs que a própria FVS não mostra nas telas dela ficam de fora. Cada grupo mostra quantas estão abertas (e quantas delas em correção), graves, vencidas e quantas já estão na semana analisada; cada NC traz número, severidade, local (como "PAV 05 › AP 503"), serviço, descrição, prazo (vencida em vermelho) e data de abertura. Aberto ou fechado, o painel fica lembrado no navegador; Esc fecha.

O painel agrupa as NCs pelo **empreiteiro que corrige**, no cadastro único do Hub (o mesmo id da FVS e do portal do SST): o responsável terceiro da NC ou, sem responsável, o empreiteiro da ficha. A empresa da linha é a ligada a esse empreiteiro em **Configurações da obra › Empreiteiros e equipes** (selo "pelo portal"); sem ligação, a que casa pelo nome (selo "pelo nome", com o atalho "Ligar ao portal"); senão, o nome do portal (selo "fora do cadastro").

### Filtrar

Situação (abertas, vencidas, graves, sem empreiteiro), **Ficha / Apontamento** (NC de ficha ou de apontamento), Pavimento (o primeiro nível do local da FVS) e Buscar (número, descrição, serviço, local ou empreiteiro). "Reler" lê de novo na FVS (a leitura normal fica guardada por 2 minutos no servidor).

### Levar para a semana

Marque as NCs (ou a caixa do grupo, que marca todas as visíveis), escolha o Início se não for a segunda-feira e clique em **"Levar N para a semana W"** (W é a semana analisada). Cada NC vira uma linha da semana: Atividade "NC 12 · descrição (local)", Empresa na grafia do cadastro da obra, Equipe quando o empreiteiro tem uma só ou a escolhida no grupo, Início o escolhido e Término o prazo da NC quando cai na semana (senão o início); o responsável é quem levou. Um "Desfazer" devolve o lote inteiro. A mesma NC não entra duas vezes na mesma semana (a NC já levada mostra "na semana W" e fica travada); em outra semana pode, e "Levar ›" leva a ligação junto para a semana seguinte.

NC **sem empreiteiro** na FVS fica num grupo à parte e não pode ser levada: é a NC cujo responsável é da ATR ("responsável: ATR"), foi digitado sem cadastro ("responsável: nome") ou não foi definido. Para levá-la, escolha o empreiteiro responsável na FVS. Empreiteiro "fora do cadastro" é avisado, e a linha sai com o nome do portal.

### A linha ligada

Ao lado do nome, a linha que veio de uma NC mostra a situação lida da FVS: "NC aberta na FVS", "NC em correção na FVS", "NC resolvida na FVS em dd/mm" (com o empreiteiro que resolveu, quando a FVS informa) ou "NC encerrada por concessão na FVS" (em verde: confira na obra e marque Sim), "NC cancelada na FVS", ou só "NC da FVS" quando a leitura não está disponível. **Quem encerra a NC é a FVS**, com a foto do depois e a assinatura; o Obra 360 não grava nada nela. O Sim e o Não continuam sendo da obra, e o Não com causa entra no PPC como qualquer linha.

### Onde as NCs programadas aparecem (10/12/2026)

A linha que veio de uma NC conta como qualquer linha no PPC e, além disso, aparece separada:

- **PDF da semana** (planejamento e resultados): selo **"NC FVS"** antes da atividade, legível em preto e branco.
- **Fechamento da semana**: o cartão **"PPC das NCs da FVS"** ao lado do PPC médio (Sim ÷ NCs programadas na semana, no recorte escolhido); no PDF do fechamento, a mesma conta embaixo do PPC da semana. O PPC geral não muda.
- **Aba 0** (quadro do curto prazo, tela e PDF): "NCs da FVS na semana N: N programadas · N Sim · N Não" (fora da escala semanal, do mês ou do período). Linha sem Status conta só em programadas.
- **Dashboard geral**: no quadro do curto prazo, a tabela "NCs da FVS e empreiteiros ligados ao Hub", por obra e somando as obras, também no PDF; e no relatório semanal por e-mail, no detalhe do curto prazo.
- **Claudia**: ao listar as NCs de uma obra, diz "programada na semana N (Sim, Não ou sem apontamento)".

### Se o painel não lista nada

"A leitura da FVS não está configurada neste servidor": falta a chave da consulta, é com o administrador do servidor. "Esta obra não foi encontrada na FVS": a obra da FVS é achada pelo empreendimento do Sienge, pela sigla ou pelo nome; confira os dois cadastros. Semana encerrada ou perfil de consulta: a lista aparece, mas o botão explica por que não dá para levar. O painel só lê a FVS quando está aberto ou quando a obra tem alguma linha ligada a uma NC.`,
  },
  {
    id: 'curto-prazo-causas-e-duvidas',
    title: 'Lista de causas de não cumprimento e perguntas frequentes',
    summary: 'As causas disponíveis na lista Causas, o que cada escolha significa na prática e respostas para as dúvidas mais comuns.',
    keywords: [
      'causas',
      'lista de causas',
      'causa não informada',
      'falha de equipamento',
      'falta de equipamento',
      'intempéries',
      'retrabalho',
      'perguntas frequentes',
      'a linha sumiu',
      'não consigo editar',
      'causa não gravou',
      'apontamento errado',
      'semana passada',
      'histórico importado',
    ],
    screen: 'curto-prazo',
    body:
      `## As causas de não cumprimento

A célula "Causas" (e o campo "Causa" da barra de linhas marcadas) oferece sempre a mesma lista fechada, para as falhas poderem ser somadas no Pareto. As opções, na ordem da tela:

` +
      causesList +
      `

Observações:

- **"Falha de Equipamento"** e **"Falta de equipamento"** são diferentes de propósito: a primeira é equipamento que existia e quebrou ou não funcionou; a segunda é equipamento que não estava disponível.
- **"Falha de Gestão do Empreiteiro"** e **"Falha de Gestão da Construtora"** separam de quem foi a falha.
- **"Causa não informada"** existe para o histórico importado da planilha antiga, onde havia "Não" sem causa. Não a escolha ao preencher a semana agora.

## Perguntas frequentes

**Por que não consigo editar a semana passada?** A semana fica aberta até a terça-feira seguinte; a partir da quarta, incluir, editar ou excluir linhas é só para administradores, e as células ficam desabilitadas com o aviso "Semana encerrada em…". O apontamento (Status, causa, justificativa, "Limpar") continua livre para planejador, gestor e admin. Precisa mudar uma linha de semana encerrada? Peça a um administrador.

**Marquei "Não" e a causa não gravou.** O "Não" só é gravado depois da causa; até lá a linha fica rosa e aparece "N linhas marcadas como Não aguardam a causa". Escolha a causa em "Causas". Se recarregou a página antes, a marca se perdeu: marque de novo. Se apareceu "Não foi possível salvar.", leia o motivo no aviso e corrija.

**A linha sumiu depois do filtro.** Um filtro de coluna está escondendo a linha: veja "Mostrando X de Y linhas" e clique em "Limpar filtros e classificação". Confira também "Semana analisada": uma linha movida de semana aparece na semana escolhida.

**Como corrijo um apontamento errado?** Troque a célula "Status" (e a causa, se for "Não") ou use "Limpar" para voltar a linha ao estado sem Status (limpa na hora, e o aviso traz "Desfazer"). Não exclua a linha: isso apaga o compromisso e o tira da série do PPC e do Pareto. Se foi agora, "Desfazer" ou Ctrl+Z volta a última gravação.

**Como levo uma tarefa não feita para a semana seguinte?** Na linha com "Não", "Levar ›": a cópia entra na próxima semana sem apontamento e a original fica como registro. Várias de uma vez: marque as caixas e use "Levar N" na barra de linhas marcadas. Com "Semanas vizinhas", qualquer linha pode ser levada, inclusive da semana anterior para a analisada.

**O número da semana não bate com a planilha antiga.** Defina a semana 1 em Configurações da obra, "Numeração das semanas", informando o número da semana atual na planilha. Histórico importado pode mostrar semanas com número zero ou negativo quando a planilha de origem contava de outro jeito.

**Digitei uma equipe e ela não entrou.** Equipe só é criada com a empresa preenchida na linha ("Escolha a empresa da linha antes de criar uma equipe."). Preencha "Empresa" e digite a equipe de novo.

**Sou do perfil consulta e não consigo apontar.** O perfil de consulta só lê; peça a um administrador para alterar seu papel em Configurações.

**A aba 1.3 (antiga aba 4) sumiu (ou o endereço abre o Dashboard da obra).** Desde 08/11/2026 o curto prazo é liberado por pessoa. Sem o módulo "Curto prazo" em nenhuma das suas classes de usuário, a aba não aparece e o endereço leva à aba 0. Peça a um administrador uma classe que o inclua.`,
  },
];
