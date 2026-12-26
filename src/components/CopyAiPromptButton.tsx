import { useEffect, useRef, useState } from 'react';
import { buildAiPrompt } from '../lib/aiPrompt';
import { copyTextToClipboard } from '../lib/clipboard';
import type { Member, Task, WbsNode } from '../types/task';
import { CopyIcon } from './icons';

/**
 * "Copy AI Prompt" action for the Task Details header. Generates the prompt
 * locally from the already-loaded task/member data (no network call, nothing
 * persisted, nothing sent to an external service). On clipboard failure it
 * reveals the prompt in a selectable textarea as a manual-copy fallback.
 */
export function CopyAiPromptButton({
  task,
  currentUser,
  allTasks,
  members = [],
  nodes = [],
}: {
  task: Task;
  currentUser: Member | null;
  allTasks: Task[];
  members?: Member[];
  nodes?: WbsNode[];
}) {
  const [copied, setCopied] = useState(false);
  const [fallbackPrompt, setFallbackPrompt] = useState<string | null>(null);
  const timerRef = useRef<number | undefined>(undefined);
  const fallbackRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (fallbackPrompt !== null) {
      fallbackRef.current?.focus();
      fallbackRef.current?.select();
    }
  }, [fallbackPrompt]);

  useEffect(() => () => window.clearTimeout(timerRef.current), []);

  const onCopy = async () => {
    const prompt = buildAiPrompt({ task, currentUser, allTasks, members, nodes });
    const ok = await copyTextToClipboard(prompt);
    if (ok) {
      setFallbackPrompt(null);
      setCopied(true);
      window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setCopied(false), 2000);
    } else {
      setCopied(false);
      setFallbackPrompt(prompt);
    }
  };

  return (
    <>
      <span className="ai-prompt-action">
        <button
          type="button"
          className="button button-secondary"
          onClick={() => void onCopy()}
          aria-label="Copy AI prompt for this task"
        >
          <CopyIcon size={15} /> Copy AI Prompt
        </button>
        {copied && (
          <span className="copy-feedback" role="status">
            AI prompt copied
          </span>
        )}
      </span>
      {fallbackPrompt !== null && (
        <div className="ai-prompt-fallback">
          <label htmlFor="ai-prompt-fallback-text">
            Clipboard copy was blocked — select and copy the prompt manually:
          </label>
          <textarea
            id="ai-prompt-fallback-text"
            ref={fallbackRef}
            readOnly
            rows={8}
            value={fallbackPrompt}
          />
        </div>
      )}
    </>
  );
}
