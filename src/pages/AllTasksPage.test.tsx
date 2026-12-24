import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import type { Member, Task, WbsNode } from '../types/task';
import { AllTasksPage } from './AllTasksPage';

const MEMBERS: Member[] = [{ id: 'ali', displayName: 'Ali', isOwner: false }];
const NODES: WbsNode[] = [
  { id: '1.0', title: 'Chapter One', level: 'L1', parentId: null, sortOrder: 0 },
  { id: '1.1', title: 'Section One', level: 'L2', parentId: '1.0', sortOrder: 1 },
  { id: '1.1.1', title: 'Group One', level: 'L3', parentId: '1.1', sortOrder: 2 },
  { id: '1.1.1.1', title: 'Leaf Task', level: 'L4', parentId: '1.1.1', sortOrder: 3 },
];
const TASKS: Task[] = [{
  id: '1.1.1.1', title: 'Leaf Task', description: '', expectedOutput: '',
  definitionOfDone: '', inputsText: '', hardDependencyIds: [], conditionalDependencyIds: [],
  conditionalInputsText: '', decRefs: [], gateText: '', collaborationText: '', skills: '',
  complexity: 'Low', mapRef: '', tags: [], parentId: '1.1.1', categoryL1: '1',
  categoryLabel: 'Chapter One', effort: { low: 2, mostLikely: 2, high: 2, expected: 2 },
  effortProvisional: false, sortOrder: 3, suggestedAssigneeId: 'ali',
  status: 'not_started', actualExecutorId: null, contributors: [], reviewerId: null,
  blockedReason: null, telegramRef: null,
}];

function renderAllTasks() {
  return render(
    <MemoryRouter>
      <AllTasksPage tasks={TASKS} nodes={NODES} members={MEMBERS} />
    </MemoryRouter>,
  );
}

afterEach(() => cleanup());

describe('AllTasksPage WBS tree', () => {
  it('expands and collapses nested branches after toggling', () => {
    renderAllTasks();
    expect(screen.getByText('Section One')).toBeTruthy();
    expect(screen.queryByText('Group One')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Expand 1\.1 Section One/ }));
    expect(screen.getByRole('button', { name: /Collapse 1\.1 Section One/ })).toBeTruthy();
    expect(screen.getByText('Group One')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Expand 1\.1\.1 Group One/ }));
    expect(screen.getByRole('link', { name: 'Leaf Task' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Collapse all' }));
    expect(screen.queryByText('Section One')).toBeNull();
    expect(screen.getByRole('button', { name: /Expand 1\.0 Chapter One/ })).toBeTruthy();
  });

  it('switches to the flat filtered list and restores the tree on clear', () => {
    renderAllTasks();
    fireEvent.change(screen.getByPlaceholderText('Search by task ID or title…'), {
      target: { value: '1.1.1.1' },
    });
    expect(screen.getByText('1 matching task')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Leaf Task' })).toBeTruthy();
    expect(screen.queryByText('WBS tree')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.getByText('WBS tree')).toBeTruthy();
  });
});
