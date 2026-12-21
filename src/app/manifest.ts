import type { MetadataRoute } from 'next';

/** Deixa o sistema virar um atalho na tela inicial do celular, com nome e cor próprios. Não há
 * modo offline: as telas precisam do servidor. Os ícones são o símbolo da logo da ATR sobre fundo
 * branco (public/icon-*.png); o icon.svg, sem fundo, fica só para a aba do navegador. */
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
  };
}
