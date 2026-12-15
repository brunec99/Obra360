import { redirect } from 'next/navigation';

/** A aba Compras (central de compras de 09/12/2026) virou Suprimentos em 15/12/2026: o endereço antigo leva ao novo. */
export default function Page() {
  redirect('/dashboard/suprimentos');
}
