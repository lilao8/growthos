'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_SCOPE, type ConversationScope } from '@/domain/agent/scope';
import { askAgent, readAgentSnapshot } from '@/services/agent/client';
import type { AgentEvent } from '@/services/agent/orchestrator';
import { resolveStateRepository, type DemoDataMode } from '@/services/demo-data-source';
import { plainText } from './answer-text';
import type { Turn } from './turn-view';

type Status =
  | { kind: 'idle' }
  | { kind: 'running'; question: string; events: AgentEvent[] }
  | { kind: 'error'; question: string; message: string }
  | { kind: 'disabled'; message: string };

export function useAgentConversation(mode: DemoDataMode | null) {
  const repository = useMemo(() => resolveStateRepository(mode), [mode]);
  const [localState, setLocalState] = useState<
    { kind: 'loading' } | { kind: 'ready' } | { kind: 'error'; message: string }
  >({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [scope, setScope] = useState<ConversationScope>(DEFAULT_SCOPE);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const [draft, setDraft] = useState('');
  // The request in flight, so leaving the page cancels it on the server too.
  const inFlight = useRef<AbortController | null>(null);
  useEffect(() => () => inFlight.current?.abort(), []);

  useEffect(() => {
    let cancelled = false;
    void readAgentSnapshot(repository).then((result) => {
      if (!cancelled) setLocalState(result.kind === 'error' ? result : { kind: 'ready' });
    });
    return () => {
      cancelled = true;
    };
  }, [repository, attempt]);

  const ask = useCallback(
    async (question: string) => {
      if (localState.kind !== 'ready' || question.trim() === '') return;
      setStatus({ kind: 'running', question, events: [] });
      inFlight.current?.abort();
      const controller = new AbortController();
      inFlight.current = controller;
      // Another tab can edit or reset the catalogue between turns.
      const latest = await readAgentSnapshot(repository);
      if (controller.signal.aborted) return;
      if (latest.kind === 'error') {
        inFlight.current = null;
        setStatus({ kind: 'error', question, message: latest.message });
        return;
      }
      const outcome = await askAgent(
        {
          question,
          history: turns.map((turn) => ({
            question: turn.question,
            answerSummary: turn.result.answer === null ? (turn.result.message ?? '') : plainText(turn.result.answer.summary),
          })),
          scope,
          state: latest.state,
        },
        (event) => {
          if (controller.signal.aborted) return;
          setStatus((current) =>
            current.kind === 'running' ? { ...current, events: [...current.events, event] } : current,
          );
          if (event.type === 'scope') setScope(event.scope);
        },
        { signal: controller.signal },
      );
      if (controller.signal.aborted) return;
      inFlight.current = null;
      if (outcome.kind === 'done' && outcome.result.status === 'failed') {
        // Nothing usable came back: keep the question and offer a retry.
        setStatus({ kind: 'error', question, message: outcome.result.message ?? 'The analysis could not produce an answer.' });
      } else if (outcome.kind === 'done') {
        setScope(outcome.result.scope);
        setTurns((current) => [...current, { question, result: outcome.result }]);
        setStatus({ kind: 'idle' });
        setDraft('');
      } else if (outcome.kind === 'disabled') {
        setStatus({ kind: 'disabled', message: outcome.message });
      } else {
        // The question stays in the box so a retry needs no retyping.
        setStatus({ kind: 'error', question, message: outcome.message });
      }
    },
    [localState, repository, scope, turns],
  );

  const newConversation = (): void => {
    inFlight.current?.abort();
    setTurns([]);
    setScope(DEFAULT_SCOPE);
    setStatus({ kind: 'idle' });
    setDraft('');
  };

  const retryRead = () => setAttempt((value) => value + 1);
  return { localState, retryRead, scope, turns, status, draft, setDraft, ask, newConversation };
}
