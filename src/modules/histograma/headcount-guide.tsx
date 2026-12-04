'use client';
import { useState } from 'react';
import { BookOpen, ChevronDown } from 'lucide-react';

/** Guia do Histograma (04/12/2026), no alto da página: como a lista de presença vira o efetivo e de onde vem cada
 * dado. Aberto na primeira visita; quem fecha encontra fechado nas próximas (guardado no navegador). O texto é o
 * mesmo do manual da Claudia (`manual/histograma.ts`) e do `docs/histograma.md`: mudou um, mude os outros. */

const STORAGE_KEY = 'obra360.histograma.guia';
const readOpen = () => {
  try {
    return window.localStorage.getItem(STORAGE_KEY) !== 'fechado';
  } catch {
    // Navegador sem armazenamento: o guia fica aberto.
    return true;
  }
};

export const GUIDE_STEPS: { title: string; text: string }[] = [
  {
    title: 'O almoxarife monta a lista do turno',
    text: 'Todo dia, manhã e tarde, marca quem está na obra entre os funcionários da obra no portal de documentação. Quem não está no portal entra por “Avulso” (nome, empresa e função). “Repetir a lista” traz as mesmas pessoas da lista anterior: é só tirar quem faltou.',
  },
  {
    title: 'A documentação de cada pessoa vem do portal',
    text: '✅ liberado · ⭕ liberado com ressalva · ❌ bloqueado (documento vencido, ausente ou reprovado) · 🟡 falta a integração nesta obra · ❌ sem cadastro (avulso). Trocar uma marca à mão pede o motivo e fica com ✋.',
  },
  {
    title: 'Copiar a mensagem e colar no grupo da obra',
    text: '“Copiar a mensagem” grava a lista, lê o portal de novo e copia o texto pronto, com o código do turno no rodapé (por exemplo, MZN-0412-M). Cole no grupo da obra no WhatsApp.',
  },
  {
    title: 'A lista copiada vira o efetivo do dia',
    text: 'A lista da manhã define o efetivo do dia por empresa e função; a da tarde só conta quando o dia não tem lista da manhã. Bloqueados contam, porque estavam na obra. Errou? Corrija a lista e copie de novo. Não se lança mais efetivo à mão.',
  },
  {
    title: 'O efetivo alimenta o resto do sistema',
    text: 'Os gráficos e rankings desta página, a mão de obra do Diário de Obra (2.4), que não vai ao Sienge sem o efetivo do dia, os Dashboards e a Claudia.',
  },
  {
    title: 'O grupo é conferido e o aviso sai por e-mail',
    text: 'O Obra 360 lê a lista colada no grupo da obra e confere cada nome com o portal. Se alguém não liberado aparece como liberado, quem está marcado em “Aviso da lista de presença” recebe e-mail.',
  },
];

export const GUIDE_SOURCES: { data: string; source: string; when: string }[] = [
  {
    data: 'Funcionários da obra, empresa, função e documentação',
    source: 'Portal de documentação (app de SST do Hub de Engenharia)',
    when: 'Ao abrir a lista, em “atualizar” e na cópia',
  },
  {
    data: 'Empresa nos gráficos',
    source: 'Cadastro de empreiteiros da obra (Configurações → Empreiteiros e equipes); a empresa do portal é ligada a ele pelo nome',
    when: 'Na cópia',
  },
  {
    data: 'Função',
    source: 'A última usada pela pessoa nesta obra ou, na primeira vez, a do portal; dá para trocar na lista',
    when: 'Ao marcar a pessoa',
  },
  { data: 'Avulso', source: 'Digitado pelo almoxarife; entra como ❌ sem cadastro', when: 'Ao incluir' },
  {
    data: 'Lista colada no grupo',
    source: 'Grupo da obra no WhatsApp',
    when: 'A cada 2 minutos',
  },
  {
    data: 'Efetivo anterior à lista de presença',
    source: 'Planilha “ATR Histograma” e lançamentos feitos à mão na antiga Folha do dia',
    when: 'Continua nos gráficos',
  },
];

export function HeadcountGuide() {
  const [open, setOpen] = useState(readOpen);
  const toggle = () => {
    setOpen(current => {
      try {
        window.localStorage.setItem(STORAGE_KEY, current ? 'fechado' : 'aberto');
      } catch {
        // Sem armazenamento, vale só nesta visita.
      }
      return !current;
    });
  };

  return (
    <section data-tour="headcount-guide" className="panel mb-5" aria-labelledby="hc-guide-title">
      <h2 id="hc-guide-title" className="m-0">
        <button
          type="button"
          aria-expanded={open}
          aria-controls="hc-guide-body"
          onClick={toggle}
          className="flex w-full items-center gap-2 px-5 py-3 text-left text-sm font-bold text-slate-900"
        >
          <BookOpen size={16} aria-hidden className="text-primary-ink" />
          Guia: como funciona o Histograma e de onde vêm os dados
          <ChevronDown size={16} aria-hidden className={`ml-auto text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
      </h2>
      {open && (
        <div id="hc-guide-body" className="border-t border-slate-100 px-5 pb-5 pt-4">
          <ol className="grid gap-x-6 gap-y-3 md:grid-cols-2 xl:grid-cols-3">
            {GUIDE_STEPS.map((step, index) => (
              <li key={step.title} className="flex gap-3">
                <span
                  aria-hidden
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-white"
                >
                  {index + 1}
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-slate-900">{step.title}</span>
                  <span className="block text-sm text-slate-600">{step.text}</span>
                </span>
              </li>
            ))}
          </ol>
          <h3 className="mb-2 mt-5 text-xs font-bold uppercase tracking-wider text-slate-400">De onde vem cada dado</h3>
          {/* No celular cada dado vira um bloco (o dado, de onde vem e quando é lido, um embaixo do outro); da largura
              de tablet em diante, três colunas como uma tabela. */}
          <div role="table" aria-label="De onde vem cada dado" className="text-sm">
            <div
              role="row"
              className="hidden border-b border-slate-100 py-1.5 text-xs font-semibold text-slate-500 md:grid md:grid-cols-[1fr_2fr_1fr] md:gap-4"
            >
              <span role="columnheader">Dado</span>
              <span role="columnheader">De onde vem</span>
              <span role="columnheader">Quando é lido</span>
            </div>
            {GUIDE_SOURCES.map(row => (
              <div
                key={row.data}
                role="row"
                className="grid gap-0.5 border-b border-slate-50 py-2 md:grid-cols-[1fr_2fr_1fr] md:gap-4 md:py-1.5"
              >
                <span role="cell" className="font-semibold text-slate-800">
                  {row.data}
                </span>
                <span role="cell" className="text-slate-600">
                  {row.source}
                </span>
                <span role="cell" className="text-xs text-slate-500 md:text-sm">
                  <span className="md:hidden">Quando é lido: </span>
                  {row.when}
                </span>
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs text-slate-500">
            Quem monta a lista: quem tem o Histograma liberado e não é do papel consulta. O papel consulta só vê a lista e os gráficos.
          </p>
        </div>
      )}
    </section>
  );
}
