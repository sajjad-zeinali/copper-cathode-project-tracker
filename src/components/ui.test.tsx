import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TaskIdWithCopy } from './ui';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('TaskIdWithCopy', () => {
  it('falls back to execCommand when the Clipboard API is unavailable', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    const execCommand = vi.fn(() => true);
    document.execCommand = execCommand;

    render(<TaskIdWithCopy taskId="1.1.1.1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy task ID 1.1.1.1' }));
    expect(await screen.findByText('Copied')).toBeTruthy();
    expect(execCommand).toHaveBeenCalledWith('copy');
    expect(document.querySelector('textarea')).toBeNull();
  });
});
