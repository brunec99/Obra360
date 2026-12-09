import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { PurchasePackage } from '../src/domain/purchases';
import {
  EMPTY_PACKAGE_FORM,
  leadTimeText,
  packageFormOf,
  parsePackageForm,
  PurchasePackagesSection,
} from '../src/modules/configuracoes/purchase-packages';

// Configurações › Pacotes de compra (central de compras, fase 1, 09/12/2026, Tela 2 e regra 2 do modelo aprovado).

const pkg = (id: string, over: Partial<PurchasePackage> = {}): PurchasePackage => ({
  id,
  name: id,
  tag: 'mat',
  leadTimeDays: 10,
  keywords: '',
  active: true,
  orderIndex: 1,
  createdBy: 'u1',
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedBy: 'u1',
  updatedAt: '2026-12-01T10:00:00.000Z',
  ...over,
});
const PACKAGES = [
  pkg('grua', { name: 'Grua / cremalheira', tag: 'eqp', leadTimeDays: 60, keywords: 'grua, cremalheira', active: false }),
  pkg('concreto', { name: 'Concreto usinado', leadTimeDays: 1, keywords: 'concreto, usinado, bombeado' }),
  pkg('aco', { name: 'Aço CA-50', leadTimeDays: 15 }),
];
const render = (state: Parameters<typeof PurchasePackagesSection>[0]['state']) =>
  renderToStaticMarkup(createElement(PurchasePackagesSection, { state, onSave: async () => {}, onRetry: () => {} }));

test('formulário: a conferência local tem a mesma regra da rota, com a mensagem pronta', () => {
  assert.deepEqual(parsePackageForm({ ...EMPTY_PACKAGE_FORM, leadTimeDays: '5' }), { ok: false, message: 'Informe o nome do pacote.' });
  assert.deepEqual(parsePackageForm({ ...EMPTY_PACKAGE_FORM, name: 'Aço' }), {
    ok: false,
    message: 'O lead time vai de 0 a 999 dias úteis.',
  });
  assert.deepEqual(parsePackageForm({ ...EMPTY_PACKAGE_FORM, name: 'Aço', leadTimeDays: 'dez' }), {
    ok: false,
    message: 'O lead time vai de 0 a 999 dias úteis.',
  });
  assert.deepEqual(parsePackageForm({ ...EMPTY_PACKAGE_FORM, name: 'Aço', leadTimeDays: '1000' }), {
    ok: false,
    message: 'O lead time vai de 0 a 999 dias úteis.',
  });
  assert.deepEqual(parsePackageForm({ ...EMPTY_PACKAGE_FORM, name: 'Aço', leadTimeDays: '-1' }), {
    ok: false,
    message: 'O lead time vai de 0 a 999 dias úteis.',
  });
  assert.deepEqual(parsePackageForm({ ...EMPTY_PACKAGE_FORM, name: 'x'.repeat(121), leadTimeDays: '5' }), {
    ok: false,
    message: 'O nome do pacote passa de 120 caracteres.',
  });
  // Espaços sobrando saem; o lead time vira número; zero vale (compra no mesmo dia da entrega).
  assert.deepEqual(
    parsePackageForm({ name: '  Aço   CA-50 ', tag: 'eqp', leadTimeDays: ' 0 ', keywords: ' aço,  vergalhão ', active: false }),
    {
      ok: true,
      input: { name: 'Aço CA-50', tag: 'eqp', leadTimeDays: 0, keywords: 'aço, vergalhão', active: false },
    },
  );
  // Do pacote para o formulário e de volta.
  const form = packageFormOf(PACKAGES[0]);
  assert.deepEqual(form, { name: 'Grua / cremalheira', tag: 'eqp', leadTimeDays: '60', keywords: 'grua, cremalheira', active: false });
  const back = parsePackageForm(form);
  assert.ok(back.ok);
  assert.deepEqual(back.input, { name: 'Grua / cremalheira', tag: 'eqp', leadTimeDays: 60, keywords: 'grua, cremalheira', active: false });
  assert.equal(leadTimeText(1), '1 dia útil');
  assert.equal(leadTimeText(60), '60 dias úteis');
});

test('tabela (Tela 2): colunas do modelo, "dias úteis" escrito, chip da etiqueta, interruptor Ativo e ordem ativos → nome', () => {
  const html = render({ status: 'ready', packages: PACKAGES });
  for (const column of ['Pacote', 'Etiqueta', 'Lead time padrão (dias úteis)', 'Palavras para a sugestão', 'Ativo'])
    assert.ok(html.includes(`<th scope="col">${column}</th>`), column);
  // Ativos primeiro, depois pelo nome: Aço, Concreto, Grua (inativa, apagada).
  const order = ['Aço CA-50', 'Concreto usinado', 'Grua / cremalheira'].map(name => html.indexOf(name));
  assert.ok(order[0] < order[1] && order[1] < order[2], order.join(','));
  assert.match(html, /15 dias úteis/);
  assert.match(html, /1 dia útil</);
  assert.match(html, /60 dias úteis/);
  assert.match(html, /title="Material"[^>]*><span class="truncate">MAT<\/span>/);
  assert.match(html, /title="Equipamento \(compra ou locação\)"[^>]*><span class="truncate">EQP<\/span>/);
  assert.match(html, /role="switch" aria-checked="true" aria-label="Aço CA-50: ativo"/);
  assert.match(html, /role="switch" aria-checked="false" aria-label="Grua \/ cremalheira: inativo"/);
  assert.match(html, />Inativo</);
  assert.match(html, /title="concreto, usinado, bombeado"/);
  assert.match(html, /Novo pacote/);
  assert.match(html, /Editar/);
  // O texto de ajuda do cadastro único e da ligação na aba Compras / painel do bloco.
  assert.match(html, /A lista é uma só para todas as obras/);
  assert.match(html, /Pacote inativo continua nas ligações que já tem/);
});

test('estados: vazio, sem a migração 0071 (aviso curto) e erro com "Tentar de novo"', () => {
  const empty = render({ status: 'ready', packages: [] });
  assert.match(empty, /Nenhum pacote cadastrado\. Sem pacotes não existe compra prevista/);
  assert.ok(!empty.includes('<table'));
  const unavailable = render({
    status: 'unavailable',
    message: 'Aplique a migração 0071_purchase_packages.sql no Supabase para usar a central de compras.',
  });
  assert.match(unavailable, /aplique a migração <code>0071_purchase_packages\.sql<\/code>/);
  assert.ok(!unavailable.includes('Novo pacote'));
  const error = render({ status: 'error', message: 'Falha na comunicação com o servidor.' });
  assert.match(error, /Não foi possível carregar os pacotes de compra\. Falha na comunicação com o servidor\./);
  assert.match(error, /Tentar de novo/);
});
