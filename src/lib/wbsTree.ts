/** WBS hierarchy helpers (pure). The tree is the 410-node source spine. */
import type { Task, WbsNode } from '../types/task';

export interface WbsTreeNode {
  node: WbsNode;
  task: Task | null;
  children: WbsTreeNode[];
  /** Executable task count in this subtree (including self for L4). */
  taskCount: number;
  /** Sum of Expected effort in this subtree. */
  expectedHours: number;
}

export function buildWbsTree(nodes: WbsNode[], tasks: Task[]): WbsTreeNode[] {
  const taskById = new Map(tasks.map((t) => [t.id, t]));
  const byId = new Map<string, WbsTreeNode>();
  for (const node of nodes) {
    byId.set(node.id, {
      node,
      task: node.level === 'L4' ? (taskById.get(node.id) ?? null) : null,
      children: [],
      taskCount: 0,
      expectedHours: 0,
    });
  }
  const roots: WbsTreeNode[] = [];
  const sorted = [...nodes].sort((a, b) => a.sortOrder - b.sortOrder);
  for (const node of sorted) {
    const entry = byId.get(node.id);
    if (!entry) continue;
    const parent = node.parentId ? byId.get(node.parentId) : undefined;
    if (parent) parent.children.push(entry);
    else roots.push(entry);
  }
  const rollup = (entry: WbsTreeNode): void => {
    for (const child of entry.children) rollup(child);
    if (entry.task) {
      entry.taskCount = 1;
      entry.expectedHours = entry.task.effort.expected;
    } else {
      entry.taskCount = entry.children.reduce((s, c) => s + c.taskCount, 0);
      entry.expectedHours = entry.children.reduce((s, c) => s + c.expectedHours, 0);
    }
  };
  for (const root of roots) rollup(root);
  return roots;
}

/** Node IDs that must stay visible/expanded so every given task is reachable. */
export function ancestorIdsOf(taskIds: Iterable<string>, nodes: WbsNode[]): Set<string> {
  const parentById = new Map(nodes.map((n) => [n.id, n.parentId]));
  const result = new Set<string>();
  for (const taskId of taskIds) {
    let current = parentById.get(taskId) ?? null;
    while (current) {
      result.add(current);
      current = parentById.get(current) ?? null;
    }
  }
  return result;
}
