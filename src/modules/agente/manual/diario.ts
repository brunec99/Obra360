import type { ManualSection } from './types';

/** Manual da aba 3.4, Diário de Obra (24/11/2026): o diário do dia, preenchido no Obra 360 e enviado ao
 * Sienge por botão. Escrito a partir do contrato do módulo (`domain/daily-report.ts`) e do modelo aprovado
 * pelo usuário, no mesmo dia em que a tela foi escrita: os nomes dos botões precisam ser conferidos com a
 * tela publicada. A última seção diz o que ainda não está liberado; atualize-a quando a situação mudar.
 * 20/12/2026: a seção dos responsáveis pelo diário e do lembrete por e-mail das 10h e das 15h
 * (`diario-responsaveis-lembrete`), escrita a partir das 11 regras do modelo aprovado ("Aprovado"), de
 * `domain/daily-reminder.ts` e dos textos da seção das Configurações e do alto do diário. */
export const sections: ManualSection[] = [
  {
    id: 'diario-visao-geral',
    title: 'Diário de Obra: para que serve, onde fica e quem pode o quê',
    summary: 'Aba 3.4: o diário do dia, enviado ao Sienge por botão; quem preenche, lê e reabre.',
    keywords: [
      'diário de obra',
      'diario de obra',
      'aba 3.4',
      '3.4',
      'módulo diário',
      'relatório diário de obra',
      'diário do sienge',
      'onde fica o diário',
      'quem preenche o diário',
      'quem pode enviar o diário',
      'não vejo o diário',
      'um diário por dia',
      'diário indisponível',
    ],
    screen: 'diario',
    body: `## O que é a aba 3.4, Diário de Obra

É o diário de obra do dia, preenchido no Obra 360 e **enviado ao Sienge por um botão**. Fica no grupo **3 · Controles de obra** do menu, como aba 3.4, no endereço /obras/{obraId}/diario. Tem também um **modo de campo** para o celular, em /campo/diario, que funciona sem sinal.

Existe **um diário por obra e por dia**. Ele nasce como **rascunho** e, depois do envio, fica **enviado** e travado, com o número que recebeu no Sienge.

### O que se preenche

- **Clima e jornada** por turno (manhã, tarde, noite) e o **índice pluviométrico**.
- **Atividades** do dia, trazidas do curto prazo da semana ou digitadas.
- **Mão de obra**, que vem pronta da lista de presença do Histograma (aba 3.2) e não se edita no diário.
- **Equipamentos**, **ocorrências**, **observações** e **fotos** com local.

### Quem pode o quê

- O módulo é **liberado pela classe de usuário**: um administrador marca "Diário de Obra" na classe (Configurações → Classes de usuário) ou dá à pessoa uma classe que o inclua. Sem o módulo, a aba não aparece no menu e o endereço leva ao Dashboard da obra.
- Quem tem o módulo e a obra **preenche e envia** ao Sienge.
- O papel **consulta** só lê: vê o diário, mas não preenche nem envia.
- Só o **administrador** exclui o diário do Sienge e o **reabre** para correção.
- A ligação entre a empresa do histograma e o tipo de equipe do Sienge (ou, nas obras que mandam a mão de obra por função, entre a função e o insumo de mão de obra) também é só do administrador, assim como a escolha do modo da mão de obra, em Configurações da obra.

### Nada sai sozinho

O sistema nunca manda o diário ao Sienge por conta própria. O que se preenche fica gravado no Obra 360 como rascunho; ao Sienge ele só vai quando alguém clica em **"Enviar ao Sienge"**.

### Se a tela disser que está indisponível

O módulo foi criado em 24/11/2026. Enquanto o banco de dados não estiver preparado para ele, a tela avisa que o diário está indisponível e as outras abas seguem normais. Quem resolve é o administrador do sistema.

A assistente não preenche nem envia o diário. Desde 20/12/2026 ela diz quem é responsável pelo diário de cada obra e se o diário de hoje saiu (seção "Diário de Obra: responsáveis e lembrete por e-mail das 10h e das 15h"); os números do diário num período ela lê nos dashboards.`,
  },
  {
    id: 'diario-preencher',
    title: 'Diário de Obra: preencher clima, jornada, atividades, mão de obra, equipamentos e ocorrências',
    summary: 'Turnos e clima, pluviométrico, atividades, mão de obra (só leitura, da lista de presença), equipamentos, ocorrências.',
    keywords: [
      'preencher o diário',
      'clima do dia',
      'jornada',
      'turno',
      'manhã tarde noite',
      'índice pluviométrico',
      'pluviométrico',
      'chuva',
      'atividade avulsa',
      'atividades do diário',
      'mão de obra do diário',
      'editar mão de obra do diário',
      'copiar anterior',
      'copiar equipamentos',
      'horário da jornada',
      'lista de presença no diário',
      'diário sem mão de obra',
      'equipamentos do diário',
      'ocorrência',
      'ocorrências',
      'observações do diário',
      'impraticável',
    ],
    screen: 'diario',
    body: `## Preencher o diário do dia

Escolha a **data** no topo da tela (abre em hoje). A tela mostra também os diários dos últimos 60 dias, com a situação de cada um, para voltar a um dia anterior.

### Clima e jornada

- Ligue os **turnos** trabalhados: **Manhã**, **Tarde** e **Noite**. Um diário novo já vem com manhã e tarde, no **horário do último diário da obra** em cada turno: se a obra entra às 7h, basta lançar 07:00 uma vez e os próximos dias já vêm assim. Ligar a noite também sugere o último horário dela.
- Esse horário sugerido **não vem do Sienge** e não tem cadastro: é o Obra 360 que repete o último diário. Quando a obra ainda não tem diário com o turno, vale o horário fixo: manhã 08:00 às 12:00, tarde 13:00 às 17:00 e noite 18:00 às 22:00.
- Em cada turno, informe **início**, **fim** e o **clima**: Aberto, Chuva leve, Chuva forte ou Impraticável.
- **Pelo menos um turno** é obrigatório: é o que o Sienge exige, junto com a obra e a data.
- O **índice pluviométrico** é em milímetros e é opcional.

### Atividades

- As tarefas do **curto prazo da semana** (aba 1.3) aparecem para serem trazidas com um toque; a atividade também pode ser **avulsa**, digitada.
- Cada atividade tem **descrição** (até 200 letras), **local** (da lista de Locais da obra), **quantidade** (até 4 casas decimais), **unidade** (m2, m3, m, un, kg, t ou vb) e uma observação.
- No Sienge todas entram como tarefa avulsa, com descrição, quantidade e local. Ligar a atividade à tarefa do planejamento do Sienge não faz parte desta etapa.

### Mão de obra vem da lista de presença (só leitura)

Desde 04/12/2026 a mão de obra do diário **vem pronta da lista de presença do Histograma** (aba 3.2) e **não se edita no diário**: o almoxarife marca quem está na obra no turno e copia a lista, e o efetivo do dia (por **empresa** e **função**) aparece no diário.

- Para mudar a mão de obra, abra a lista de presença do dia (o link **"Abrir a lista de presença"** fica na seção Mão de obra), corrija e **copie de novo**: o efetivo do dia é reescrito e o diário mostra o novo.
- Não existe mais "Repetir o último dia" nem campo de empresa, função e quantidade no diário.
- **Sem mão de obra no dia** (a lista do dia não foi copiada), o diário avisa na seção e o **envio ao Sienge fica bloqueado**.
- Ao Sienge a mão de obra vai de um de dois jeitos, escolhido **por obra** pelo administrador em **Configurações da obra → Orçamento do Sienge → "Mão de obra no Diário de Obra"** (desde 08/12/2026; antes o jeito era fixo por conta do Sienge):
  - **Por empresa** (padrão das obras da ATR: Atmos, Blentt, Essenza, Mozine): uma linha por empresa, somando as funções. O Sienge recebe o **tipo de equipe** ligado à empresa e a quantidade total; a função fica só no Obra 360. ATR e Takt vão como mão de obra direta; as demais empresas, como terceiros.
  - **Por função** (padrão do **Tauá**, no Sienge da Dreamis, que não tem tipos de equipe; escolhido também para o **Brizz**, que já lançava os diários à mão no Sienge desse jeito): uma linha por função, somando as empresas. Cada função vai como o **insumo de mão de obra do orçamento da obra** com o mesmo nome (Pedreiro, Carpinteiro, Armador, Engenheiro), também quando o nome vem com o grupo "Pessoal /" (Pessoal / Pedreiro). ATR, Takt e Dreamis vão como mão de obra direta; quando a mesma função junta própria e terceira, vai como terceira.
- A tela de Configurações mostra o modo em vigor ("Diário de Obra: a mão de obra vai ao Sienge por função…"). O equipamento não muda com a escolha: tipo de equipamento nas obras da ATR, insumo de equipamento no Tauá.

### Equipamentos

Tipo de equipamento (lista do Sienge), **quantidade** inteira maior que zero e a situação: Em uso, Parado ou Quebrado.

- **"Copiar anterior"**, ao lado de "+ Equipamento", repete os equipamentos do **último diário da obra que teve equipamento** (a data aparece no botão, por exemplo "Copiar anterior (12/12)"), com a quantidade e a situação de cada um. Depois é só ajustar o que mudou no dia.
- O que o dia já tem, com o mesmo tipo e a mesma situação, não se repete. Quando não há mais nada a copiar, o botão fica desabilitado.
- O botão não aparece quando a obra ainda não tem diário anterior com equipamento, nem no dia aberto sem sinal que o aparelho nunca leu.

No **Tauá** (Sienge da Dreamis) a lista são os **insumos de equipamento do orçamento** da obra: primeiro os já usados nos diários recentes (como Escavadeira PC 200 e Mini escavadeira), depois os demais.

### Ocorrências

Cada ocorrência tem um **tipo** (lista do Sienge, com 11 tipos) e uma **descrição**; os dois são obrigatórios.

### Observações

Texto livre do dia, com até 4.000 letras.

### Gravação

O que se preenche fica gravado como rascunho no Obra 360. Se outra pessoa gravou o mesmo diário antes de você, o sistema recusa a gravação feita em cima da versão antiga, para ninguém apagar o trabalho do outro: a tela trava com o aviso **"Outra pessoa gravou este diário antes de você."** e dois botões.

- **"Trazer de volta o que escrevi"** (o principal): recarrega o diário gravado e recoloca nele o que **só você** tinha mudado, salvando em seguida. Onde as duas pessoas mexeram no mesmo ponto (um turno, o pluviométrico, as observações, uma atividade, equipamento ou ocorrência), fica o que a outra gravou e o seu aparece no quadro **"O que você tinha escrito"**, para decidir ponto a ponto: **"Usar o meu"**, **"Juntar os dois"** (só nas observações) ou **"Deixar como está"**. O que você tinha excluído não é excluído de novo sozinho: aparece no quadro com **"Tirar de novo"**. **"Dispensar tudo"** fecha o quadro (pede confirmação). O quadro fica guardado no aparelho e volta se a tela for fechada e reaberta.
- **"Recarregar e descartar as minhas alterações"**: fica só o que a outra pessoa gravou; agora pede confirmação.
- Diário que já foi enviado ao Sienge não recebe nada de volta: o quadro fica só para consulta.

Se o sinal cai bem na hora em que o diário está salvando e você continua escrevendo, o sistema reconhece que a gravação anterior era sua e segue salvando, sem acusar que outra pessoa gravou. O aviso de conflito fica para quando outra pessoa de fato mudou o diário.`,
  },
  {
    id: 'diario-fotos-e-campo',
    title: 'Diário de Obra: fotos com local e uso no celular sem sinal',
    summary: 'Fotos com local (Relatório Fotográfico do Sienge) e o modo de campo sem sinal.',
    keywords: [
      'fotos do diário',
      'foto do diário',
      'foto sem local',
      'relatório fotográfico',
      'local da foto',
      'diário no celular',
      'diário sem sinal',
      'sem internet no diário',
      'modo de campo do diário',
      'rascunho no aparelho',
      'foto depois do envio',
      'mostrar no relatório fotográfico',
      'campo diario',
    ],
    screen: 'diario',
    body: `## Fotos do diário

- Cada foto leva uma **descrição** (até 500 letras; sem ela o diário não é enviado) e um **local**, escolhido na lista de Locais da obra. O diário aceita até 30 fotos.
- A foto é reduzida no próprio aparelho antes de subir.
- **A foto não espera a descrição para subir**: assim que é tirada e há sinal, o arquivo vai para o servidor, e a etiqueta da foto passa de "No aparelho · falta a descrição" para "Arquivo no servidor · falta a descrição". Descrever depois grava em um instante. Enquanto não tem descrição, a foto **não entra no diário** nem pode ir ao Sienge, e continua contando como pendência do dia. Num dia que ainda não tem diário salvo, o arquivo sobe logo depois do rascunho.
- **A foto nova já vem com o local da foto anterior** (e marcada para o Relatório Fotográfico); troque se for outro lugar. Várias fotos escolhidas de uma vez recebem o mesmo local.
- Enquanto houver foto sem local, cada foto com local mostra o botão **"Aplicar este local às N fotos sem local"** ("Aplicar este local à foto sem local", quando é uma só): preenche de uma vez as que estão sem. As que já têm local e as que já foram ao Sienge não mudam.
- A caixa **"Mostrar no Relatório Fotográfico"** aparece quando a foto tem local e já vem **marcada** quando o local é escolhido: desmarque só a foto que não deve ir ao relatório.

### Por que o local importa

O Relatório Fotográfico do Sienge organiza as fotos por local. Por isso a foto **sem local**, ou com um local da obra que **ainda não foi ligado ao local do Sienge**, sobe para o diário, mas **não entra no Relatório Fotográfico**. Para ela entrar, escolha o local na foto e ligue esse local ao do Sienge (veja a seção das ligações com o Sienge).

### Foto depois do envio

O diário enviado fica travado, mas **foto nova pode entrar depois**: o Sienge aceita anexo a qualquer momento. Já a foto que foi ao Sienge não se edita mais; descrição e local só mudam enquanto ela ainda não foi enviada.

## No celular, sem sinal

O modo de campo fica em /campo/diario e é para preencher andando pela obra.

- **Sem sinal**, o rascunho e as fotos ficam **guardados no aparelho**. Quando o sinal volta, eles sobem para o Obra 360.
- Subir para o Obra 360 não é enviar ao Sienge: o envio continua sendo pelo botão **"Enviar ao Sienge"**, com sinal, no fim do dia.
- Abra a tela uma vez com sinal antes de ir ao canteiro, para o aparelho guardá-la.
- Enquanto houver algo só no aparelho, não limpe os dados do navegador nem troque de celular: o que ainda não subiu está só ali.

O modo de campo segue a mesma liberação: precisa do módulo "Diário de Obra" e da obra.`,
  },
  {
    id: 'diario-enviar-ao-sienge',
    title: 'Diário de Obra: enviar ao Sienge, diário travado, excluir e reabrir',
    summary: '"Enviar ao Sienge", diário travado depois do envio, admin exclui e reabre.',
    keywords: [
      'enviar ao sienge',
      'enviar o diário',
      'envio do diário',
      'diário travado',
      'diário enviado',
      'corrigir diário enviado',
      'reabrir o diário',
      'reabrir diário',
      'excluir do sienge',
      'excluir o diário',
      'sienge recusou',
      'erro no envio',
      'foto na fila',
    ],
    screen: 'diario',
    body: `## Enviar ao Sienge

No fim do dia, com o diário conferido, clique em **"Enviar ao Sienge"**. Nada é enviado antes desse clique.

### O que acontece no envio

1. O sistema cria o diário no Sienge, numa chamada só, com a data, o responsável, os turnos com clima e jornada, o índice pluviométrico, as observações, as atividades, a mão de obra por empresa, os equipamentos e as ocorrências.
2. Depois manda as **fotos, uma de cada vez**. A foto que falhar fica marcada com o erro e pode ser reenviada sozinha, sem repetir o diário.
3. O diário passa para **enviado**, com o número que recebeu no Sienge.

### O que impede o envio

Antes de enviar, a tela confere o diário e mostra o que impede e o que vai ficar de fora. Impedem o envio:

- A obra **não estar ligada ao empreendimento do Sienge** (Configurações da obra, seção "Orçamento do Sienge").
- **Nenhum turno** informado, ou turno com horário inválido (o fim precisa ser depois do início).
- **Foto sem descrição**: o Sienge exige a descrição.
- **Sem mão de obra no dia** (desde 04/12/2026): a lista de presença do dia precisa ter sido copiada no Histograma (3.2). A conferência mostra o motivo com o link para a lista, e o botão "Enviar ao Sienge" fica desabilitado.

### O que não impede, mas fica de fora

- Sem o seu **usuário do Sienge** ligado, o envio fica bloqueado (veja "Seu usuário do Sienge").
- Empresa **sem tipo de equipe do Sienge** (ou, por função, função **sem insumo de mão de obra**), desde 14/12/2026: vai no **coringa** da conta, quando o administrador escolheu um; a conferência mostra "(vai no coringa)" e o envio acrescenta às observações do diário quem foi ("Mão de obra no coringa OUTRAS EMPRESAS: IMPERMAD 2, LIMA 3."), porque a linha de mão de obra do Sienge não tem campo de nome. **Sem coringa**, a mão de obra dela não segue (continua no histograma) e o botão "Enviar ao Sienge" só libera depois de marcar **"Enviar mesmo assim, sem estas N pessoas"**; o diário não fica bloqueado.
- **Bloqueia** (desde 08/12/2026): função ligada a um insumo que **não é de mão de obra** no orçamento (ou que saiu dele). O Sienge recusaria o diário inteiro ("O insumo Operador de maquinário não é do tipo esperado", caso do Tauá em 08/12); a conferência diz a função e o código, e o administrador troca a ligação em "Ligações com o Sienge", seção Funções, onde a ligação aparece marcada. A lista de insumos só oferece insumos de mão de obra.
- Atividade com local **sem código do Sienge**: vai sem local.
- Foto sem local ligado ao Sienge: fica fora do Relatório Fotográfico.

### Se o Sienge recusar

A tela mostra a mensagem da recusa e o diário continua em rascunho, para corrigir e enviar de novo. Um motivo já visto: o Sienge só aceita diário em obra que está "em andamento" no cadastro dele.

### Depois de enviado, o diário fica travado

O diário enviado não se edita. O Sienge não tem como corrigir clima, jornada, índice pluviométrico e observações de um diário já lançado, então o sistema não deixa o Obra 360 ficar diferente do que está lá.

Para corrigir um diário enviado:

1. Peça a um **administrador**.
2. Ele **exclui o diário do Sienge** e o **reabre** no Obra 360: o diário volta a rascunho, com tudo o que tinha.
3. Corrija e clique em "Enviar ao Sienge" de novo. O diário entra no Sienge com um número novo.

Só o administrador exclui e reabre. A única coisa que entra num diário enviado sem reabrir é **foto nova**.

### Excluir um rascunho

Um diário que ainda é rascunho pode ser excluído por quem preenche; as fotos dele vão junto. A mão de obra do dia pertence ao histograma (aba 3.2): corrige-se na lista de presença do dia, copiando de novo.`,
  },
  {
    id: 'diario-responsaveis-lembrete',
    title: 'Diário de Obra: responsáveis e lembrete por e-mail das 10h e das 15h',
    summary:
      'Quem pode ser responsável, onde marcar (Configurações da obra), lembrete das 10h e 15h: dias, quatro situações e onde aparece.',
    keywords: [
      'responsável pelo diário',
      'responsáveis pelo diário de obra',
      'lembrete do diário',
      'e-mail do diário',
      'lembrete das 10h',
      'lembrete das 15h',
      'quem recebe o lembrete',
      'marcar responsável pelo diário',
      'desmarcar responsável',
      'ninguém recebe o lembrete',
      'não recebi o lembrete',
      'o diário de hoje saiu',
      'lembrete por e-mail',
    ],
    screen: 'diario',
    body: `## Para que serve

Desde 20/12/2026, cada obra pode ter **responsáveis pelo Diário de Obra**: as pessoas que recebem por e-mail um **lembrete às 10h e às 15h** (horário de Brasília) dizendo se o diário do dia já foi enviado ao Sienge. Pode haver mais de um responsável por obra, e a mesma pessoa pode ser responsável em várias obras.

## Onde se marca e quem marca

- Em **Configurações da obra**, seção **"Responsáveis pelo Diário de Obra"**, logo depois do empreendimento do Sienge.
- A lista traz todas as pessoas com acesso à obra. O botão de cada uma (**"Responsável"** / **"Não é responsável"**) grava na hora; a coluna **"Marcado por"** diz quem marcou e quando.
- Marca e desmarca quem tem a obra e não é **Consulta** (a mesma regra dos Locais da obra). O Consulta só vê a lista.
- Só pode ser responsável quem pode enviar o diário: tem o **Diário de Obra (3.4)** liberado e não é Consulta. As outras pessoas aparecem apagadas, com o motivo ("Não pode enviar o diário: perfil de consulta", "Sem o Diário de Obra (3.4) liberado"). Quem já estava marcado e perdeu a obra ou o módulo deixa de receber e aparece com o motivo, para alguém desmarcar.
- No rodapé: quantos responsáveis a obra tem, os dias do lembrete e a linha "Hoje" (por exemplo "Hoje: 10h entregue a 2 pessoas · 15h ainda não saiu").

## Quando o lembrete sai

- Às **10h** e às **15h** de Brasília, só nos **dias de trabalho da obra**: os dias da semana do calendário da obra (aba 1.1; padrão segunda a sexta; se a obra trabalha sábado, sábado entra), menos os dias sem trabalho cadastrados nele e os **feriados nacionais**.
- O e-mail sai **sempre**, enviado o diário ou não, e o **assunto já diz o resultado**: "Diário de Obra de hoje (21/12): Blentt enviado", "… tudo enviado" ou "… 2 obras sem envio".
- **Um e-mail por pessoa e por horário**: quem é responsável em mais de uma obra recebe um e-mail só, com todas elas. Obra **inativa** fica de fora.
- **Obra sem ligação com o Sienge não tem lembrete**, porque o envio do diário está bloqueado nela; a seção mostra o aviso e o botão desligado.
- Se o servidor estiver fora do ar na hora, ele tenta até 10h59 (e até 15h59). Passou disso, aquele lembrete não sai, para não chegar atrasado. Nunca saem dois iguais no mesmo dia.
- Remetente: **"ATR · Obra 360 (não responda)"**, a mesma caixa dos outros avisos do sistema.

## O que o e-mail diz

Os dois e-mails falam do **diário de hoje**, numa das quatro situações:

- **enviado** ao Sienge, com a hora, quem enviou e o número no Sienge;
- **rascunho** salvo e não enviado;
- **não começado**;
- **envio recusado pelo Sienge**, com a mensagem do Sienge.

Embaixo, os dois listam os **dias de trabalho dos últimos 7 dias** que ficaram sem diário enviado, com o link de cada um: assim um diário de ontem esquecido aparece às 10h.

## Onde mais aparece

- No alto do **Diário de Obra (3.4)**, para todos da obra: "Responsáveis: … · lembrete às 10h e às 15h · mudar em Configurações". Na obra ligada ao Sienge sem ninguém marcado: "Ninguém recebe o lembrete do diário. Marque um responsável em Configurações da obra."
- No **Dashboard da obra (aba 0)** e no PDF dele, o quadro 3.4 traz "Responsáveis: …" ou o aviso "Sem responsável".
- No **Dashboard geral** e no PDF dele, a coluna **"Responsáveis"** na tabela do Diário de Obra por obra e o aviso **"sem responsável"** na obra ligada ao Sienge em que ninguém recebe o lembrete. Nos dashboards os responsáveis são os de hoje, não os do período escolhido.
- A assistente responde quem é responsável e se o diário de hoje saiu, numa obra ou em todas. Ela só lê: marcar e desmarcar é na seção das Configurações.

## Dúvidas comuns

- **"Não recebi o lembrete."** Confira se você está marcado na obra, se tem o Diário de Obra liberado e não é Consulta, se a obra está ativa e ligada ao Sienge e se hoje é dia de trabalho no calendário dela. Olhe também a caixa de spam.
- **"A seção diz que está indisponível."** O banco ainda não recebeu a atualização dos responsáveis: nenhum lembrete sai e o Diário de Obra segue normal. Quem resolve é o administrador do sistema. Enquanto isso, os dashboards não falam de responsável.`,
  },
  {
    id: 'diario-ligacoes-sienge',
    title: 'Diário de Obra: ligações com o Sienge e o que ainda falta',
    summary: 'Usuário, local, tipo de equipe e coringa do Sienge; empresa sem ligação; o que ainda falta.',
    keywords: [
      'ligações com o sienge',
      'usuário do sienge',
      'código de usuário do sienge',
      'responsável no sienge',
      'local do sienge',
      'ligar local ao sienge',
      'tipo de equipe',
      'tipo de equipe do sienge',
      'ligar empresa ao sienge',
      'empreendimento do sienge no diário',
      'o que falta no diário',
      'diário piloto',
      'sienge da dreamis',
      'diário do tauá',
      'insumo de mão de obra',
      'ligar função ao sienge',
      'por função',
      'por empresa',
      'modo da mão de obra',
      'mão de obra no diário de obra',
      'não é do tipo esperado',
      'diário do brizz',
      'coringa',
      'empresa coringa',
      'tipo de equipe coringa',
      'empresa sem ligação',
      'empresa sem tipo de equipe',
      'enviar mesmo assim',
      'sugestão de ligação',
      'efetivo a menos no sienge',
      'lista mudou depois do envio',
      'aviso de empresa sem ligação',
    ],
    screen: 'diario',
    body: `## Ligações com o Sienge

O diário usa quatro ligações. Três são feitas na própria tela do diário; a da obra fica em Configurações da obra.

### 1. Obra × empreendimento do Sienge

Em **Configurações da obra**, seção **"Orçamento do Sienge"**, o administrador liga a obra ao empreendimento. É a mesma ligação usada pelo "Buscar do Sienge" da visão Custos (aba 1.1). Sem ela não há envio.

Desde 05/12/2026 a ligação também diz **de qual Sienge** é a obra: o da **ATR** (todas as obras até então) ou o da **Dreamis**, onde fica o **Tauá** (empreendimento 1). O diário da obra vai sempre ao Sienge dela, com as listas, os locais e os usuários desse Sienge.

### 2. Seu usuário do Sienge

Cada pessoa liga, uma vez, o próprio **usuário do Sienge** (o login com que entra no Sienge, como JOAO.SILVA). Ele fica guardado no cadastro dela e vai como **responsável** de todo diário que ela enviar. **É obrigatório:** enquanto não estiver ligado, o diário mostra no alto o aviso "Ligue seu usuário do Sienge" e o envio fica bloqueado.

Para facilitar, o aviso oferece **"Sou eu: …"** com os códigos do Sienge que parecem ser da pessoa (pelo nome e pelo e-mail) e uma lista com os usuários que já assinam diários no Sienge. Dá para trocar depois em "Ligações com o Sienge".

O login vale **por Sienge**: quem preenche o diário do Tauá liga o login do **Sienge da Dreamis** (por exemplo ALICE.TAKT), guardado à parte do login da ATR. Quem trabalha nas duas pode ter os dois ligados.

Por que é obrigatório: o sistema fala com o Sienge por um usuário de integração. O Sienge registra esse usuário como quem cadastrou o diário ("SIENGEAPI"); o que mostra quem fez é o **responsável**. Sem o usuário de cada pessoa, todo diário sairia com o mesmo responsável.

### 3. Local da obra × local do Sienge

Cada local da obra (a lista de "Locais da obra", a mesma da Linha de Balanço e do curto prazo) é ligado ao **local do Sienge** correspondente. Vale para as atividades e, principalmente, para as fotos: foto de local não ligado não entra no Relatório Fotográfico do Sienge.

O local do Sienge é escolhido numa **lista com os locais cadastrados no Sienge** para o empreendimento (liberada em 24/11/2026). No **Atmos**, os 19 locais com correspondente claro já foram ligados (subsolo, térreo, mezanino, 2º ao 15º pavimento, caixa d'água e cobertura); halls, fachadas e equipamentos ficam para quem conhece a obra escolher, porque o Sienge não tem um local igual.

### 4. Empresa do histograma × tipo de equipe do Sienge

O Sienge recebe a mão de obra por **tipo de equipe** (são 57 tipos cadastrados lá). Cada empresa do histograma é ligada a um tipo. **Só o administrador** faz essa ligação, e ela vale para todas as obras. Quando o nome da empresa é igual ao de um tipo de equipe, a ligação é automática.

**Nas obras que mandam a mão de obra por função** (o Tauá, no Sienge da Dreamis, e o Brizz desde 08/12/2026) a ligação é **função × insumo de mão de obra**: a seção se chama **"Funções"** e lista as funções do dia sem insumo com o mesmo nome (por exemplo Mestre de obra → Mestre Geral, Almoxarife → Apontador / Almoxarife, TST → Técnico de Segurança; no Brizz, Carpinteiro → Pessoal / Carpinteiro, Servente → Pessoal / Servente I). O nome casa sozinho também quando o insumo vem com o grupo "Pessoal /". Quando o orçamento tem dois insumos com o mesmo nome (Ajudante por hora e por dia; os dois "Pessoal / Carpinteiro" do Brizz), a lista mostra o código e o administrador escolhe. A ligação vale para todas as obras do mesmo Sienge que vão por função. Função sem insumo não segue na mão de obra do Sienge; função ligada a um insumo que não é de mão de obra bloqueia o envio até a troca (a lista só oferece insumos de mão de obra).

### 5. Empresa sem ligação: sugerir, avisar e confirmar (14/12/2026)

Caso que motivou: no Blentt, de 02 a 14/12/2026, os diários saíram com 18 a 25 pessoas a menos no Sienge, porque a lista de presença passou a trazer os nomes do portal ("GMO", "ESS Pinturas LTDA", "L. L. S. CONSTRUCAO CIVIL LTDA (LLS)") e eles não batiam com os tipos de equipe. As 8 empresas foram ligadas à mão em 14/12. Desde então:

- **Sugestão:** em "Ligações com o Sienge", seção Empresas (ou Funções), cada empresa sem ligação mostra o tipo de equipe parecido, com o motivo (começo igual: GMO → GMO CONSTRUÇÃO, ROSA CONSTRUTORA → ROSA; nome igual sem LTDA: ESS Pinturas LTDA → ESS PINTURAS; sigla entre parênteses: … (LLS) → LLS; primeira palavra igual: LF Furação → LF FURAÇÕES) e um botão **"Confirmar"**. Nada é ligado sem o clique; com mais de um parecido, aparecem todos e nenhum vem marcado. A lista de sempre continua como "Outro…". Sem nenhum parecido (IMPERMAD, LIMA), a linha diz que falta cadastrar o tipo de equipe no Sienge.
- **Quem vale:** 1º a ligação feita à mão; 2º o nome igual no Sienge; 3º o **coringa**.
- **Coringa:** um tipo de equipe por conta do Sienge (na Dreamis, um insumo de mão de obra do orçamento), escolhido pelo administrador no fim da seção ("Tipo de equipe coringa (último caso)"). Recebe a empresa sem ligação e sem nome igual, e os nomes vão nas observações do diário. O Sienge da ATR não tinha tipo genérico ativo em 14/12/2026 (o 33 "EMPRESAS (MEI)" está inativo): a recomendação é criar lá um "OUTRAS EMPRESAS". Coringa desativado no Sienge (ou, na Dreamis, fora do orçamento da obra) não vale, e a conferência avisa.
- **Aviso ao administrador:** quando a lista de presença de uma obra que envia ao Sienge traz empresa sem ligação, o administrador vê um número no item **3.4** do menu e um aviso no topo do Diário, com a empresa, desde quando aparece e quantas pessoas·dia, e o botão **"Ligar agora"**. Quem envia, sem ser administrador, vê só que o administrador foi avisado. O coringa não apaga o aviso: ele é provisório. Quem tem a permissão **"Aviso de empresa sem ligação com o Sienge"** (marcada por pessoa na grade de usuários, visão "Classes") recebe também um e-mail, no máximo um por dia, com as empresas novas.
- **Hora das listas:** a conferência do envio mostra quantas pessoas tem a lista da manhã e a da tarde e a hora da última mudança de cada uma.
- **Lista mexida depois do envio:** em 07/12 a lista da manhã do Blentt foi alterada às 15h49, depois do envio das 14h42, e o Sienge ficou com 4 pessoas a menos. O diário enviado agora mostra que a lista mudou depois do envio (quando, e quantas pessoas a mais ou a menos); para corrigir, o administrador exclui no Sienge e o diário volta a rascunho para reenviar. Nada é reenviado sozinho, e os diários já enviados antes continuam como foram.

## O que ainda falta (situação em 24/11/2026, revista em 04/12/2026)

- O envio ao Sienge foi testado com diários de teste no **Atmos** (obra piloto), excluídos em seguida. O primeiro diário de verdade pela tela ainda não foi feito.
- As atividades entram no Sienge como **avulsas**. A consulta às tarefas do planejamento do Sienge já está liberada, mas ligar a atividade a essas tarefas fica para uma próxima etapa.
- 04/12/2026: a mão de obra passou a vir só da lista de presença do Histograma e o envio exige mão de obra no dia (implementado; confira na tela se já está no ar).
- 05/12/2026: o **Tauá** passou a enviar ao **Sienge da Dreamis**, com mão de obra e equipamento por insumo. O formato foi testado com um diário de teste no Tauá, excluído em seguida; o primeiro diário de verdade pela tela ainda não foi feito.
- 08/12/2026: o modo da mão de obra (por empresa ou por função) passou a ser escolhido **por obra**, em Configurações da obra; o **Brizz** foi posto por função, com as funções ligadas aos insumos que a equipe já usava à mão. O diário nº 119 do Brizz, enviado antes só com "ATR", só se corrige excluindo do Sienge e reabrindo (administrador) e enviando de novo.
- 14/12/2026: sugestão de ligação, coringa, aviso ao administrador e "Enviar mesmo assim" (seção 5). O coringa da ATR depende de o tipo de equipe ser criado no Sienge e escolhido pelo administrador; IMPERMAD e LIMA (Blentt) ainda não têm tipo de equipe no Sienge.
- **Fora desta etapa:** corrigir só uma parte de um diário já enviado (hoje é excluir e reabrir), sugestão automática do clima e a assistente ler ou preencher o diário.

Se algo disso já estiver diferente na tela, vale a tela: esta lista é a situação do dia em que o módulo foi criado.`,
  },
];
