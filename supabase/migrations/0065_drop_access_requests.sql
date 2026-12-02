-- Entrada só pelo Portal Inteligência (01/12/2026, V1.6.1): o pedido de acesso próprio do Obra 360 saiu com
-- a tela de login. A tabela `access_requests` (0032, grant na 0033) ficou no banco sem uso, guardando nome,
-- e-mail e mensagem de quem pediu acesso. Na revisão do login único (01/12/2026), o Thiago (AIRON Labs)
-- sugeriu apagá-la: dado pessoal que ninguém vai usar não fica guardado.
--
-- Nenhum código lê nem grava a tabela desde a V1.6.1 (84092baa1615). A única referência era a conferência de
-- migrações (`migrations.ts`), que sai no mesmo commit desta migração. Por isso a ordem não importa: com o
-- código antigo no ar, a conferência mostraria "Pedidos de acesso" como pendente, sem efeito (não crítica).
-- Índice, RLS e grants saem junto com a tabela. Pode ser rodada de novo.
drop table if exists access_requests;
