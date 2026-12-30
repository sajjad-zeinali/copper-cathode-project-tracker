import { useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HashRouter, Link, Route, Routes, useNavigate } from 'react-router-dom';
import { ScrollToTop } from './ScrollToTop';

let scrollY = 0;
const scrollToMock = vi.fn((_x: number, y: number) => {
  scrollY = y;
});
const originalScrollTo = window.scrollTo;

function setScroll(y: number) {
  scrollY = y;
}

function DashboardPage() {
  const navigate = useNavigate();
  return (
    <div>
      <h1>Dashboard</h1>
      <Link to="/tasks">All Tasks</Link>
      <button type="button" onClick={() => navigate('/reviews')}>Programmatic Reviews</button>
    </div>
  );
}

function TasksPage() {
  const navigate = useNavigate();
  const [tab, setTab] = useState('first');
  const [expanded, setExpanded] = useState(false);
  return (
    <div>
      <h1>All Tasks</h1>
      <Link to="/reviews">Reviews</Link>
      <button type="button" onClick={() => navigate('/reviews')}>Programmatic Reviews</button>
      <button type="button" onClick={() => setTab((t) => (t === 'first' ? 'second' : 'first'))}>
        Switch tab
      </button>
      <button type="button" onClick={() => setExpanded((e) => !e)}>Toggle section</button>
      {expanded && <p>Expanded details</p>}
      <p>Current tab: {tab}</p>
    </div>
  );
}

function ReviewsPage() {
  return (
    <div>
      <h1>Reviews</h1>
      <Link to="/dashboard">Dashboard</Link>
    </div>
  );
}

function Harness() {
  return (
    <HashRouter>
      <ScrollToTop />
      <Routes>
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/tasks" element={<TasksPage />} />
        <Route path="/reviews" element={<ReviewsPage />} />
        <Route path="*" element={<DashboardPage />} />
      </Routes>
    </HashRouter>
  );
}

beforeEach(() => {
  scrollY = 0;
  scrollToMock.mockClear();
  window.scrollTo = scrollToMock as unknown as typeof window.scrollTo;
  Object.defineProperty(window, 'scrollY', { get: () => scrollY, configurable: true });
  window.history.replaceState(null, '', '#/dashboard');
});

afterEach(() => {
  cleanup();
  window.scrollTo = originalScrollTo;
  Object.defineProperty(window, 'scrollY', { value: 0, writable: true, configurable: true });
  window.history.replaceState(null, '', '#/dashboard');
});

describe('ScrollToTop', () => {
  it('resets window scroll on link and programmatic navigation', async () => {
    render(<Harness />);
    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeTruthy();
    expect(scrollToMock).toHaveBeenCalledWith(0, 0);

    setScroll(420);
    fireEvent.click(screen.getByRole('link', { name: 'All Tasks' }));
    expect(await screen.findByRole('heading', { name: 'All Tasks' })).toBeTruthy();
    expect(scrollToMock).toHaveBeenLastCalledWith(0, 0);
    expect(window.scrollY).toBe(0);

    setScroll(310);
    fireEvent.click(screen.getByRole('button', { name: 'Programmatic Reviews' }));
    expect(await screen.findByRole('heading', { name: 'Reviews' })).toBeTruthy();
    expect(scrollToMock).toHaveBeenLastCalledWith(0, 0);
    expect(window.scrollY).toBe(0);
  });

  it('does not reset window scroll on same-route interactions', async () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('link', { name: 'All Tasks' }));
    await screen.findByRole('heading', { name: 'All Tasks' });
    scrollToMock.mockClear();

    setScroll(275);
    fireEvent.click(screen.getByRole('button', { name: 'Switch tab' }));
    expect(screen.getByText('Current tab: second')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Toggle section' }));
    expect(screen.getByText('Expanded details')).toBeTruthy();
    expect(scrollToMock).not.toHaveBeenCalled();
    expect(window.scrollY).toBe(275);
  });

  it('resets window scroll on browser Back and Forward navigation', async () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('link', { name: 'All Tasks' }));
    await screen.findByRole('heading', { name: 'All Tasks' });
    fireEvent.click(screen.getByRole('link', { name: 'Reviews' }));
    await screen.findByRole('heading', { name: 'Reviews' });

    setScroll(500);
    window.history.back();
    await waitFor(() => expect(screen.getByRole('heading', { name: 'All Tasks' })).toBeTruthy());
    expect(scrollToMock).toHaveBeenLastCalledWith(0, 0);
    expect(window.scrollY).toBe(0);

    setScroll(450);
    window.history.forward();
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Reviews' })).toBeTruthy());
    expect(scrollToMock).toHaveBeenLastCalledWith(0, 0);
    expect(window.scrollY).toBe(0);
  });

  it('takes over scroll restoration from the browser while mounted', () => {
    render(<Harness />);
    expect(window.history.scrollRestoration).toBe('manual');
    cleanup();
    expect(window.history.scrollRestoration).not.toBe('manual');
  });
});
