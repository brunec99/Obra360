import test from 'node:test';
import assert from 'node:assert/strict';
import { committedBalance } from '../src/domain/cost-budget-tree';
import { balanceMoneyShort, balanceThousands } from '../src/modules/custos/cost-format';

// Saldo do comprometido (20/12/2026, regra do usuário): comprometido − realizado quando passa de zero; zero ou menos, "—".

test('saldo do comprometido: a diferença só quando passa de zero', () => {
  assert.equal(committedBalance({ committed: 400_000, actual: 150_000 }), 250_000);
  assert.equal(committedBalance({ committed: 0.02, actual: 0.01 }), 0.01);
  assert.equal(committedBalance({ committed: 150_000, actual: 150_000 }), null, 'igual dá traço');
  assert.equal(committedBalance({ committed: 40_000, actual: 60_000 }), null, 'menor dá traço');
  assert.equal(committedBalance({ committed: 0, actual: 0 }), null, 'sem nada dá traço');
  assert.equal(committedBalance({ committed: 100.004, actual: 100 }), null, 'meio centavo não conta');
  assert.equal(committedBalance({ committed: 0.1 + 0.2, actual: 0.3 }), null, 'erro de ponto flutuante não vira saldo');
});

test('saldo do comprometido: R$ mil nas tabelas e R$ curto nos cartões, com traço', () => {
  assert.equal(balanceThousands({ committed: 2_500_000, actual: 1_266_000 }), '1.234');
  assert.equal(balanceThousands({ committed: 1_000, actual: 2_000 }), '—');
  assert.equal(balanceThousands({ committed: 2_000, actual: 2_000 }), '—');
  assert.equal(balanceThousands({ committed: 300, actual: 0 }), '0', 'positivo abaixo de R$ 500 arredonda, sem traço');
  assert.equal(balanceMoneyShort({ committed: 3_000_000, actual: 1_770_000 }), 'R$ 1,23 mi');
  assert.equal(balanceMoneyShort({ committed: 0, actual: 5_000 }), '—');
});
