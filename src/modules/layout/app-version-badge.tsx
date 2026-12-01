import Link from 'next/link';
import { Tag } from 'lucide-react';
import { CURRENT_VERSION, formatVersion, formatVersionDate } from '@/domain/app-version';

/** A versão que está rodando, na lateral, logo abaixo do menu (01/12/2026). É o jeito de saber se uma
 * publicação subiu: depois de publicar, a lateral tem de mostrar o número novo. Para o admin, leva ao
 * histórico em Configurações; para os demais, é só texto. */
export function AppVersionBadge({ admin }: { admin: boolean }) {
  const version = formatVersion(CURRENT_VERSION.version);
  const date = formatVersionDate(CURRENT_VERSION.date);
  const content = (
    <>
      <Tag size={13} className="shrink-0 text-brand-300/70" aria-hidden />
      <span>
        Versão <span className="font-semibold text-brand-100">{version}</span>
      </span>
      <span aria-hidden className="text-brand-300/50">
        ·
      </span>
      <span>{date}</span>
    </>
  );
  const base = 'mx-3 flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs text-brand-300/80';
  if (!admin)
    return (
      <p className={base} title={`Versão ${version}, publicada em ${date}`}>
        {content}
      </p>
    );
  return (
    <Link
      href="/configuracoes#versoes"
      title={`Versão ${version}, publicada em ${date}. Ver o histórico de versões`}
      className={`${base} transition-colors hover:bg-white/6 hover:text-white focus-visible:outline-brand-300`}
    >
      {content}
    </Link>
  );
}
