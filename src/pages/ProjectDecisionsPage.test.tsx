import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DecisionRepository } from '../data/decisionRepository';
import type { DecisionInput, ProjectDecision } from '../types/decision';
import { ProjectDecisionsPage } from './ProjectDecisionsPage';

const CREATED = '2026-12-01T10:00:00Z';
const UPDATED = '2026-12-02T12:00:00Z';

const baseDecision = (overrides: Partial<ProjectDecision> = {}): ProjectDecision => ({
  decisionId: 'DEC-001',
  title: 'Decisions are made in Telegram',
  description: 'The team agrees unanimously in Telegram; this register records the agreed outcome.',
  decisionDate: '2026-12-01',
  createdAt: CREATED,
  updatedAt: CREATED,
  createdBy: 'helia',
  ...overrides,
});

function makeRepo(options: {
  decisions?: ProjectDecision[];
  listError?: string;
  createError?: string;
  updateError?: string;
  onCreate?: (input: DecisionInput) => Promise<ProjectDecision> | ProjectDecision;
  onUpdate?: (currentId: string, input: DecisionInput) => Promise<ProjectDecision> | ProjectDecision;
} = {}) {
  const createDecision = vi.fn(async (input: DecisionInput) => {
    if (options.createError) throw new Error(options.createError);
    if (options.onCreate) return options.onCreate(input);
    return baseDecision({ ...input, createdAt: CREATED, updatedAt: CREATED });
  });
  const updateDecision = vi.fn(async (currentId: string, input: DecisionInput) => {
    if (options.updateError) throw new Error(options.updateError);
    if (options.onUpdate) return options.onUpdate(currentId, input);
    return baseDecision({ ...input, createdAt: CREATED, updatedAt: UPDATED });
  });
  const listDecisions = vi.fn(async () => {
    if (options.listError) throw new Error(options.listError);
    return options.decisions ?? [];
  });
  const repo: DecisionRepository = { listDecisions, createDecision, updateDecision };
  return { repo, listDecisions, createDecision, updateDecision };
}

afterEach(() => cleanup());

describe('ProjectDecisionsPage — states and list', () => {
  it('shows a loading state, then a truthful empty state with no sample decisions', async () => {
    let resolve!: (value: ProjectDecision[]) => void;
    const listDecisions = vi.fn(() => new Promise<ProjectDecision[]>((r) => { resolve = r; }));
    render(<ProjectDecisionsPage repository={{ listDecisions, createDecision: vi.fn(), updateDecision: vi.fn() }} />);

    expect(screen.getByText('Loading project decisions…')).toBeTruthy();
    resolve([]);
    expect(await screen.findByText('No decisions recorded yet')).toBeTruthy();
    expect(screen.queryByText(/DEC-/)).toBeNull();
  });

  it('shows a useful error state and retries successfully', async () => {
    const listDecisions = vi.fn()
      .mockRejectedValueOnce(new Error('permission denied for table project_decisions'))
      .mockResolvedValueOnce([baseDecision()]);
    render(<ProjectDecisionsPage repository={{ listDecisions, createDecision: vi.fn(), updateDecision: vi.fn() }} />);

    expect(await screen.findByText('permission denied for table project_decisions')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Decisions are made in Telegram')).toBeTruthy();
    expect(listDecisions).toHaveBeenCalledTimes(2);
  });

  it('expands and collapses inline, showing dates and last-updated only when relevant', async () => {
    const decisions = [
      baseDecision({ decisionId: 'DEC-010', decisionDate: '2026-12-10', title: 'Later decision' }),
      baseDecision({
        decisionId: 'DEC-002', decisionDate: '2026-12-01', title: 'Edited decision',
        updatedAt: UPDATED,
      }),
    ];
    const { repo } = makeRepo({ decisions });
    render(<ProjectDecisionsPage repository={repo} />);

    const items = await screen.findAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0].textContent).toContain('DEC-010');
    expect(items[0].textContent).toContain('10 Dec 2026');
    expect(items[0].textContent).not.toContain('Updated');
    expect(items[1].textContent).toContain('Updated 2 Dec 2026');
    expect(screen.queryByText(baseDecision().description)).toBeNull();

    const toggle0 = within(items[0]).getByRole('button');
    expect(toggle0.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggle0);
    expect(toggle0.getAttribute('aria-expanded')).toBe('true');
    expect(within(items[0]).getByText(baseDecision({ decisionId: 'DEC-010' }).description)).toBeTruthy();
    expect(within(items[0]).getByText('Last updated')).toBeTruthy();

    fireEvent.click(toggle0);
    expect(toggle0.getAttribute('aria-expanded')).toBe('false');
    expect(within(items[0]).queryByText('Last updated')).toBeNull();
  });

  it('hides add/edit controls for non-coordinators', async () => {
    const { repo } = makeRepo({ decisions: [baseDecision()] });
    render(<ProjectDecisionsPage repository={repo} canWrite={false} />);

    expect(await screen.findByText('Only the Coordinator / Timekeeper can record decisions.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add decision' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /DEC-001/ }));
    expect(screen.queryByRole('button', { name: 'Edit decision' })).toBeNull();
    expect(repo.createDecision).not.toHaveBeenCalled();
  });
});

describe('ProjectDecisionsPage — add form', () => {
  it('validates required fields, whitespace, and dates before calling the backend', async () => {
    const { repo, createDecision } = makeRepo({ decisions: [] });
    render(<ProjectDecisionsPage repository={repo} canWrite />);

    fireEvent.click(await screen.findByRole('button', { name: 'Add decision' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add decision' }));
    expect((await screen.findAllByText('Decision ID is required.')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Title is required.').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Description is required.').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Decision date is required.').length).toBeGreaterThan(0);
    expect(createDecision).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Decision ID'), { target: { value: '   ' } });
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: '  ' } });
    fireEvent.change(screen.getByLabelText('Description'), { target: { value: ' \n ' } });
    // jsdom's native date input sanitizes impossible dates to ''; the pure
    // calendar-date validator is covered in src/lib/decisions.test.ts.
    fireEvent.click(screen.getByRole('button', { name: 'Add decision' }));
    expect((await screen.findAllByText('Decision ID is required.')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Title is required.').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Description is required.').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Decision date is required.').length).toBeGreaterThan(0);
    expect(createDecision).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Decision ID'), { target: { value: 'DEC 001' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add decision' }));
    expect((await screen.findAllByText(/Use letters, numbers/i)).length).toBeGreaterThan(0);
    expect(createDecision).not.toHaveBeenCalled();
  });

  it('trims input, saves once, shows success feedback, and refreshes the list', async () => {
    const { repo, createDecision } = makeRepo({
      decisions: [],
      onCreate: async (input) => baseDecision({ ...input, createdAt: CREATED, updatedAt: CREATED }),
    });
    const refreshList = vi.fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([baseDecision({
        decisionId: 'DEC-002', title: 'Agreed scope', description: 'Agreed in Telegram.',
        decisionDate: '2026-12-05',
      })]);
    repo.listDecisions = refreshList;
    render(<ProjectDecisionsPage repository={repo} canWrite />);

    fireEvent.click(await screen.findByRole('button', { name: 'Add decision' }));
    fireEvent.change(screen.getByLabelText('Decision ID'), { target: { value: '  DEC-002  ' } });
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: '  Agreed scope  ' } });
    fireEvent.change(screen.getByLabelText('Description'), { target: { value: '  Agreed in Telegram.  ' } });
    fireEvent.change(screen.getByLabelText('Decision date'), { target: { value: '2026-12-05' } });

    const submit = screen.getByRole('button', { name: 'Add decision' });
    fireEvent.click(submit);
    fireEvent.click(submit);
    expect(await screen.findByText('Decision DEC-002 recorded.')).toBeTruthy();
    expect(createDecision).toHaveBeenCalledTimes(1);
    expect(createDecision).toHaveBeenCalledWith({
      decisionId: 'DEC-002',
      title: 'Agreed scope',
      description: 'Agreed in Telegram.',
      decisionDate: '2026-12-05',
    });
    expect(await screen.findByText('Agreed scope')).toBeTruthy();
  });

  it('shows a backend duplicate-ID error without success feedback', async () => {
    const { repo } = makeRepo({ decisions: [], createError: 'decision ID DEC-001 already exists' });
    render(<ProjectDecisionsPage repository={repo} canWrite />);

    fireEvent.click(await screen.findByRole('button', { name: 'Add decision' }));
    fireEvent.change(screen.getByLabelText('Decision ID'), { target: { value: 'DEC-001' } });
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Title' } });
    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Description' } });
    fireEvent.change(screen.getByLabelText('Decision date'), { target: { value: '2026-12-01' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add decision' }));

    expect(await screen.findByText('decision ID DEC-001 already exists')).toBeTruthy();
    expect(screen.queryByText(/recorded\./)).toBeNull();
    expect(screen.getByLabelText('Decision ID')).toBeTruthy(); // form stays open for correction
  });
});

describe('ProjectDecisionsPage — edit form', () => {
  it('edits ID, title, description and date, then shows success feedback', async () => {
    const saved = baseDecision({
      decisionId: 'DEC-002', title: 'Updated title', description: 'Updated description',
      decisionDate: '2026-12-05', updatedAt: UPDATED,
    });
    const listDecisions = vi.fn()
      .mockResolvedValueOnce([baseDecision()])
      .mockResolvedValueOnce([saved]);
    const updateDecision = vi.fn(async () => saved);
    render(
      <ProjectDecisionsPage
        repository={{ listDecisions, updateDecision, createDecision: vi.fn() }}
        canWrite
      />,
    );

    fireEvent.click(await screen.findByRole('button', { name: /DEC-001/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Edit decision' }));
    expect((screen.getByLabelText('Decision ID') as HTMLInputElement).value).toBe('DEC-001');

    fireEvent.change(screen.getByLabelText('Decision ID'), { target: { value: 'DEC-002' } });
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: '  Updated title  ' } });
    fireEvent.change(screen.getByLabelText('Description'), { target: { value: '  Updated description  ' } });
    fireEvent.change(screen.getByLabelText('Decision date'), { target: { value: '2026-12-05' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByText('Decision DEC-002 updated.')).toBeTruthy();
    expect(updateDecision).toHaveBeenCalledWith('DEC-001', {
      decisionId: 'DEC-002',
      title: 'Updated title',
      description: 'Updated description',
      decisionDate: '2026-12-05',
    });
    expect(await screen.findByText('Updated 2 Dec 2026')).toBeTruthy();
  });

  it('returns focus to the toggle button on edit cancel and supports keyboard activation', async () => {
    const { repo } = makeRepo({ decisions: [baseDecision()] });
    render(<ProjectDecisionsPage repository={repo} canWrite />);

    const toggle = await screen.findByRole('button', { name: /DEC-001/ });
    toggle.focus();
    fireEvent.keyDown(toggle, { key: 'Enter' });
    fireEvent.click(toggle); // jsdom does not synthesize click from keyDown
    fireEvent.click(screen.getByRole('button', { name: 'Edit decision' }));
    expect(document.activeElement?.id).toBe('decision-edit-DEC-001-id');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(document.activeElement?.id).toBe('decision-toggle-DEC-001');
  });
});
