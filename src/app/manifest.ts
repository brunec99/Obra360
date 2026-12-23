import type { MetadataRoute } from 'next';

/** O mesmo símbolo do ícone do sistema: o Android pede ao menos 96 px para o ícone do atalho. */
const SHORTCUT_ICONS = [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }];

/** Deixa o sistema virar um atalho na tela inicial do celular, com nome e cor próprios. As telas do
 * sistema precisam do servidor; só as de campo (`/campo/`) abrem sem sinal, pelo service worker delas
 * (`public/campo-sw.js`). Os ícones são o símbolo da logo da ATR sobre fundo branco (public/icon-*.png);
 * o icon.svg, sem fundo, fica só para a aba do navegador.
 *
 * `shortcuts` (23/12/2026): segurar o dedo no ícone instalado (Android; o iPhone não mostra) abre direto uma
 * tela de campo, sem passar por /obras, que não abre sem sinal. São as três cascas de `src/app/campo/`: ficam
 * fora do proxy e pedem o login elas mesmas, então quem não tem acesso cai no aviso de sempre, sem dado
 * nenhum. Ao criar ou tirar uma tela de campo, ajuste a lista (`tests/manifest-shortcuts.test.ts` confere). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Obra 360 · ATR',
    short_name: 'Obra 360',
    description: 'Gestão de projetos e obras da ATR Incorporadora.',
    start_url: '/obras',
    display: 'standalone',
    background_color: '#f4f7f9',
    theme_color: '#0a364d',
    lang: 'pt-BR',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      { src: '/apple-icon', sizes: '180x180', type: 'image/png' },
    ],
    shortcuts: [
      { name: 'Segurança em campo', short_name: 'Segurança', url: '/campo/seguranca', icons: SHORTCUT_ICONS },
      { name: 'Terminalidade em campo', short_name: 'Terminalidade', url: '/campo/terminalidade', icons: SHORTCUT_ICONS },
      { name: 'Diário de Obra em campo', short_name: 'Diário', url: '/campo/diario', icons: SHORTCUT_ICONS },
    ],
  };
}
