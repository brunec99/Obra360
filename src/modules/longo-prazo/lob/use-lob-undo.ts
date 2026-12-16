'use client';
import { useCallback, useMemo, useRef, useState } from 'react';
import { emptyUndoStacks, pushBounded, recordUndo, type LobUndoEntry, type LobUndoStacks } from '@/domain/lob-undo';

/** As pilhas de "Desfazer" e "Refazer" da Linha de Balanço (16/12/2026, pedido da Giovanna), uma por cenário: hoje só
 * existe o cronograma oficial (`'oficial'`); a etapa dos cenários passa o id do cenário aberto e cada um guarda a
 * própria pilha. Valem enquanto a tela estiver aberta (trocar de visão ou recarregar zera), até 50 passos cada.
 *
 * Os comandos leem uma referência, sempre em dia (o atalho de teclado não pode ler um estado velho); o desenho dos
 * botões lê o estado, que anda junto com ela. */
export function useLobUndo(scope = 'oficial') {
  const [all, setAll] = useState<Record<string, LobUndoStacks>>({});
  const stacksRef = useRef(all);
  const read = useCallback(() => stacksRef.current[scope] ?? emptyUndoStacks(), [scope]);
  const write = useCallback(
    (change: (stacks: LobUndoStacks) => LobUndoStacks) => {
      const next = { ...stacksRef.current, [scope]: change(stacksRef.current[scope] ?? emptyUndoStacks()) };
      stacksRef.current = next;
      setAll(next);
    },
    [scope],
  );
  const current = all[scope] ?? emptyUndoStacks();
  const api = useMemo(
    () => ({
      /** Um comando novo: entra no topo do desfazer e o refazer se esvazia. */
      record: (entry: LobUndoEntry) => write(stacks => recordUndo(stacks, entry)),
      /** Tira o passo do topo do desfazer (ou do refazer) para executar; `undefined` com a pilha vazia. */
      takeUndo: (): LobUndoEntry | undefined => {
        const entry = read().undo.at(-1);
        if (entry) write(stacks => ({ ...stacks, undo: stacks.undo.slice(0, -1) }));
        return entry;
      },
      takeRedo: (): LobUndoEntry | undefined => {
        const entry = read().redo.at(-1);
        if (entry) write(stacks => ({ ...stacks, redo: stacks.redo.slice(0, -1) }));
        return entry;
      },
      /** Depois de desfazer, o passo vai para o refazer; depois de refazer, volta ao desfazer (sem limpar o refazer). */
      pushUndo: (entry: LobUndoEntry) => write(stacks => ({ ...stacks, undo: pushBounded(stacks.undo, entry) })),
      pushRedo: (entry: LobUndoEntry) => write(stacks => ({ ...stacks, redo: pushBounded(stacks.redo, entry) })),
      /** Tira um passo das duas pilhas (a gravação dele falhou depois). */
      remove: (entry: LobUndoEntry) =>
        write(stacks => ({ undo: stacks.undo.filter(e => e !== entry), redo: stacks.redo.filter(e => e !== entry) })),
      /** Zera as duas (um comando que o desfazer não cobre mexeu no que os passos antigos supunham). */
      clear: () => write(() => emptyUndoStacks()),
    }),
    [read, write],
  );
  return {
    ...api,
    /** O próximo passo de cada lado, para o texto e o estado dos botões. */
    nextUndo: current.undo.at(-1),
    nextRedo: current.redo.at(-1),
  };
}
