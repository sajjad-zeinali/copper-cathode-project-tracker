import { useCallback, useEffect, useState } from 'react';
import { getFixtureRepository, getTaskRepository, type TaskRepository } from '../data/repository';
import type { Member, Task, WbsNode } from '../types/task';

export type LoadState<T> =
  | { status: 'loading'; data: null; error: null }
  | { status: 'ready'; data: T; error: null }
  | { status: 'error'; data: null; error: string };

export interface ProjectData {
  tasks: Task[];
  nodes: WbsNode[];
  members: Member[];
}

/**
 * Loads project data through the repository boundary. When `enabled` is
 * false (backend configured but not yet authenticated) it stays in the
 * loading state without querying — RLS would deny anon reads anyway.
 */
export function useProjectData(
  enabled = true,
  repository?: TaskRepository,
): LoadState<ProjectData> & { retry: () => void; refresh: () => void } {
  const [request, setRequest] = useState<{ attempt: number; preserveData: boolean }>({
    attempt: 0,
    preserveData: false,
  });
  const [state, setState] = useState<LoadState<ProjectData>>({
    status: 'loading',
    data: null,
    error: null,
  });

  useEffect(() => {
    if (!enabled) {
      setState({ status: 'loading', data: null, error: null });
      return;
    }
    let cancelled = false;
    // A refresh after a lifecycle mutation keeps the current data on screen
    // so the page does not unmount, flash a full-page loader, or lose the
    // success notice. Initial loads and error retries still show the loader.
    setState((prev) =>
      request.preserveData && prev.status === 'ready'
        ? prev
        : { status: 'loading', data: null, error: null },
    );
    (async () => {
      const repo = repository ?? getTaskRepository() ?? (await getFixtureRepository());
      const [tasks, nodes, members] = await Promise.all([
        repo.listTasks(),
        repo.listNodes(),
        repo.listMembers(),
      ]);
      return { tasks, nodes, members };
    })()
      .then(({ tasks, nodes, members }) => {
        if (!cancelled) setState({ status: 'ready', data: { tasks, nodes, members }, error: null });
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setState({
            status: 'error',
            data: null,
            error: err instanceof Error ? err.message : 'Failed to load project data.',
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [request.attempt, request.preserveData, enabled, repository]);

  const retry = useCallback(
    () => setRequest((r) => ({ attempt: r.attempt + 1, preserveData: false })),
    [],
  );
  const refresh = useCallback(
    () => setRequest((r) => ({ attempt: r.attempt + 1, preserveData: true })),
    [],
  );
  return { ...state, retry, refresh };
}

export function memberById(members: Member[]): Map<string, Member> {
  return new Map(members.map((m) => [m.id, m]));
}
