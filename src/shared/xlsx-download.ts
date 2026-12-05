import { buildXlsx, type XlsxSheet } from '@/domain/xlsx-writer';

/** Gera e baixa o .xlsx no navegador. */
export function downloadXlsx(fileName: string, sheets: readonly XlsxSheet[]) {
  const bytes = buildXlsx(sheets);
  const url = URL.createObjectURL(
    new Blob([bytes as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Nome de arquivo sem acento nem espaço: "Tauá — seleção" → "taua-selecao". */
export const fileSlug = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase() || 'arquivo';
