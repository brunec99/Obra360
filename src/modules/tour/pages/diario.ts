import type { TourStep } from '../tours';

/** Tour da aba 3.4, Diário de Obra (24/11/2026). Os alvos ficam na tela do diário (`src/modules/diario/`),
 * que serve também ao modo de campo (`/campo/diario`). São cinco, de propósito: o cabeçalho com a obra, a
 * data e a situação; o clima e a jornada; a mão de obra; as fotos; e o botão de envio. Passo com alvo fora
 * da tela (papel consulta sem o botão de envio, por exemplo) é pulado sozinho. */
export const steps: TourStep[] = [
  {
    title: 'Aba 3.4 · Diário de Obra',
    body: 'O diário do dia, preenchido aqui e enviado ao Sienge por botão: clima e jornada por turno, índice pluviométrico, atividades, mão de obra, equipamentos, ocorrências, observações e fotos. Existe um diário por obra e dia, e nada sai para o Sienge sozinho. No alto da aba, "Responsáveis" mostra quem recebe o lembrete do diário por e-mail às 10h e às 15h; quem é responsável se marca em Configurações da obra.',
  },
  {
    target: 'diario-dia',
    title: 'Dia e situação',
    body: 'Escolha a data do diário. A etiqueta mostra se ele está em rascunho ou se já foi enviado ao Sienge, com o número que recebeu lá. O responsável é o seu código de usuário do Sienge, informado uma vez e guardado no seu cadastro.',
  },
  {
    target: 'diario-turnos',
    title: 'Clima e jornada',
    body: 'Ligue os turnos trabalhados (manhã, tarde, noite) e informe início, fim e clima de cada um. O diário novo já vem com o horário do último diário da obra em cada turno. O índice pluviométrico, em milímetros, fica ao lado. Pelo menos um turno é obrigatório para o Sienge aceitar o diário.',
  },
  {
    target: 'diario-mao-de-obra',
    title: 'Mão de obra',
    body: 'Vem pronta da lista de presença do Histograma (3.2): o almoxarife marca quem está na obra e copia a lista, e o efetivo do dia aparece aqui, por empresa e função. O diário não edita a mão de obra: para mudar, corrija a lista do dia e copie de novo. Sem mão de obra no dia, o envio ao Sienge fica bloqueado. Ao Sienge ela vai por empresa, somando as funções.',
  },
  {
    target: 'diario-fotos',
    title: 'Fotos',
    body: 'Cada foto leva descrição e local. O arquivo sobe assim que a foto é tirada, mas ela só entra no diário depois de descrita. A foto nova já vem com o local da anterior, e "Aplicar este local às fotos sem local" preenche de uma vez as que faltam. Com local, a foto já vem marcada para o Relatório Fotográfico; desmarque só a que não deve ir. Foto sem local, ou com local ainda não ligado ao local do Sienge, sobe para o diário mas não entra no Relatório Fotográfico do Sienge. Foto nova pode entrar mesmo depois do envio.',
  },
  {
    target: 'diario-enviar',
    title: 'Enviar ao Sienge',
    body: 'No fim do dia, este botão cria o diário no Sienge e manda as fotos, uma de cada vez. Ele só libera com a mão de obra do dia, que vem da lista de presença copiada. Depois de enviado, o diário fica travado: para corrigir, um administrador exclui do Sienge e reabre. Sem sinal o rascunho fica guardado no aparelho, e o envio espera a conexão e o seu clique.',
  },
];
