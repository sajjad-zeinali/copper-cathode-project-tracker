import { useCallback, useEffect, useState } from 'react';
import { getDecisionRepository, type DecisionRepository } from '../data/decisionRepository';
import type { ProjectDecision } from '../types/decision';

export type DecisionsLoadState =
  | { status: 'loading'; decisions: null; error: null }
  | { status: 'ready'; decisions: ProjectDecision[]; error: null }
  | { status: 'error'; decisions: null; error: string };

/**
 * Loads recorded decisions through the decision repository. `refresh`
 * preserves the current list so a successful save does not flash a full-page
 * loader or drop the success notice; initial loads and retries show loading.
 */
export function useDecisions(
  enabled = true,
  repository?: DecisionRepository,
): DecisionsLoadState & { retry: () => void; refresh: () => void } {
  const [request, setRequest] = useState({ attempt: 0, preserveData: false });
  const [state, setState] = useState<DecisionsLoadState>({
    status: 'loading',
    decisions: null,
    error: null,
  });

  useEffect(() => {
    if (!enabled) {
      setState({ status: 'loading', decisions: null, error: null });
      return;
    }
    let cancelled = false;
    setState((prev) =>
      request.preserveData && prev.status === 'ready'
        ? prev
        : { status: 'loading', decisions: null, error: null },
    );
    const repo = repository ?? getDecisionRepository();
    repo.listDecisions()
      .then((decisions) => {
        if (!cancelled) setState({ status: 'ready', decisions, error: null });
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setState({
            status: 'error',
            decisions: null,
            error: err instanceof Error ? err.message : 'Failed to load project decisions.',
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [request.attempt, request.preserveData, enabled, repository]);

  const retry = useCallback(() => setRequest((r) => ({ attempt: r.attempt + 1, preserveData: false })), []);
  const refresh = useCallback(() => setRequest((r) => ({ attempt: r.attempt + 1, preserveData: true })), []);
  return { ...state, retry, refresh };
}
