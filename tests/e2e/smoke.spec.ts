import { expect, test } from '@playwright/test';

// 01/12/2026: sem tela de login própria; a entrada é só pelo Portal Inteligência.
const PORTAL = 'https://inteligencia.atrincorporadora.com.br/';

test('/login não é mais tela: leva ao Portal e guarda o caminho de volta', async ({ request }) => {
  const response = await request.get('/login?redirect=%2Fcampo%2Fdiario', { maxRedirects: 0 });
  expect(response.status()).toBe(303);
  expect(response.headers()['location']).toBe(PORTAL);
  expect(response.headers()['set-cookie']).toContain('obra360_destino=%2Fcampo%2Fdiario');
  expect(response.headers()['set-cookie']).toContain('Path=/portal-login');
});

test('uma rota protegida sem sessão vai para o Portal; a API responde 401', async ({ request }) => {
  const page = await request.get('/obras', { maxRedirects: 0 });
  expect(page.status()).toBe(303);
  expect(page.headers()['location']).toBe(PORTAL);
  const api = await request.get('/api/planning', { maxRedirects: 0 });
  expect(api.status()).toBe(401);
});

test('o login com Google e o retorno do OAuth saíram', async ({ request }) => {
  expect((await request.get('/login/google', { maxRedirects: 0 })).status()).toBe(404);
  const callback = await request.get('/auth/callback?code=x', { maxRedirects: 0 });
  expect(callback.status()).toBe(303);
  expect(callback.headers()['location']).toBe(PORTAL);
});

test('a entrada pelo Portal sem token mostra o erro com o caminho de volta ao Portal', async ({ page }) => {
  const response = await page.goto('/portal-login');
  expect(response?.status()).toBe(401);
  await expect(page.getByRole('heading', { name: 'Não foi possível entrar no Obra 360' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Voltar ao Portal Inteligência' })).toHaveAttribute('href', PORTAL.slice(0, -1));
});

test('o manifest e o ícone respondem', async ({ request }) => {
  const manifest = await request.get('/manifest.webmanifest');
  expect(manifest.ok()).toBeTruthy();
  const body = (await manifest.json()) as { short_name: string; icons: { src: string; type: string }[] };
  expect(body).toMatchObject({ short_name: 'Obra 360' });
  const icon = await request.get('/icon.svg');
  expect(icon.ok()).toBeTruthy();
  // Cada ícone do manifest (o símbolo da ATR) responde como imagem, e não como a página de login.
  expect(body.icons.length).toBeGreaterThan(0);
  for (const { src, type } of body.icons) {
    const file = await request.get(src);
    expect(file.ok(), src).toBeTruthy();
    expect(file.headers()['content-type'], src).toContain(type);
  }
});

test('endereço inexistente mostra a página de não encontrado', async ({ page }) => {
  const response = await page.goto('/login/nao-existe');
  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { name: /não existe no Obra 360/ })).toBeVisible();
});
