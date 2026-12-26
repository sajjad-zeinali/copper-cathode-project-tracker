import { useRef, useState, type FormEvent } from 'react';
import { ChevronIcon } from '../components/icons';
import { EmptyState, ErrorState, LoadingState } from '../components/ui';
import { getDecisionRepository, type DecisionRepository } from '../data/decisionRepository';
import { formatDecisionDate, formatTimestampDate, validateDecisionInput } from '../lib/decisions';
import { useDecisions } from '../lib/useDecisions';
import type { DecisionFieldErrors, DecisionInput, ProjectDecision } from '../types/decision';
import type { Member } from '../types/task';

type FormMode = { type: 'add' } | { type: 'edit'; decisionId: string } | null;

function feedbackText(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim()) return error.message;
  return fallback;
}

function DecisionForm({
  initial,
  busy,
  idPrefix,
  onSubmit,
  onCancel,
}: {
  initial?: ProjectDecision;
  busy: boolean;
  idPrefix: string;
  onSubmit: (input: DecisionInput) => Promise<void>;
  onCancel: () => void;
}) {
  const [fields, setFields] = useState<DecisionInput>({
    decisionId: initial?.decisionId ?? '',
    title: initial?.title ?? '',
    description: initial?.description ?? '',
    decisionDate: initial?.decisionDate ?? '',
  });
  const [fieldErrors, setFieldErrors] = useState<DecisionFieldErrors>({});
  const inflightRef = useRef(false);

  const update = (field: keyof DecisionInput, value: string) => {
    setFields((prev) => ({ ...prev, [field]: value }));
    if (fieldErrors[field]) setFieldErrors((prev) => ({ ...prev, [field]: undefined }));
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (inflightRef.current || busy) return;
    const { values, errors } = validateDecisionInput(fields);
    setFieldErrors(errors);
    if (!values) return;
    inflightRef.current = true;
    try {
      await onSubmit(values);
    } finally {
      inflightRef.current = false;
    }
  };

  const errorList = Object.values(fieldErrors).filter((e): e is string => Boolean(e));
  const busyNow = busy || inflightRef.current;

  return (
    <form className="decision-form" onSubmit={(e) => void handleSubmit(e)} noValidate>
      <h3 id={`${idPrefix}-heading`}>{initial ? `Edit ${initial.decisionId}` : 'Add decision'}</h3>
      {errorList.length > 0 && (
        <div className="form-errors" role="alert">
          <ul>
            {errorList.map((msg) => <li key={msg}>{msg}</li>)}
          </ul>
        </div>
      )}
      <div className="decision-form-grid">
        <div className="field">
          <label htmlFor={`${idPrefix}-id`}>Decision ID</label>
          <input
            id={`${idPrefix}-id`}
            name="decisionId"
            autoFocus
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            placeholder="DEC-001"
            value={fields.decisionId}
            onChange={(e) => update('decisionId', e.target.value)}
            aria-invalid={Boolean(fieldErrors.decisionId)}
            aria-describedby={fieldErrors.decisionId ? `${idPrefix}-id-error` : undefined}
          />
          {fieldErrors.decisionId && <p className="field-error" id={`${idPrefix}-id-error`}>{fieldErrors.decisionId}</p>}
        </div>
        <div className="field">
          <label htmlFor={`${idPrefix}-date`}>Decision date</label>
          <input
            id={`${idPrefix}-date`}
            name="decisionDate"
            type="date"
            value={fields.decisionDate}
            onChange={(e) => update('decisionDate', e.target.value)}
            aria-invalid={Boolean(fieldErrors.decisionDate)}
            aria-describedby={fieldErrors.decisionDate ? `${idPrefix}-date-error` : undefined}
          />
          {fieldErrors.decisionDate && <p className="field-error" id={`${idPrefix}-date-error`}>{fieldErrors.decisionDate}</p>}
        </div>
      </div>
      <div className="field">
        <label htmlFor={`${idPrefix}-title`}>Title</label>
        <input
          id={`${idPrefix}-title`}
          name="title"
          type="text"
          value={fields.title}
          onChange={(e) => update('title', e.target.value)}
          aria-invalid={Boolean(fieldErrors.title)}
          aria-describedby={fieldErrors.title ? `${idPrefix}-title-error` : undefined}
        />
        {fieldErrors.title && <p className="field-error" id={`${idPrefix}-title-error`}>{fieldErrors.title}</p>}
      </div>
      <div className="field">
        <label htmlFor={`${idPrefix}-description`}>Description</label>
        <textarea
          id={`${idPrefix}-description`}
          name="description"
          rows={4}
          value={fields.description}
          onChange={(e) => update('description', e.target.value)}
          aria-invalid={Boolean(fieldErrors.description)}
          aria-describedby={fieldErrors.description ? `${idPrefix}-description-error` : undefined}
        />
        {fieldErrors.description && <p className="field-error" id={`${idPrefix}-description-error`}>{fieldErrors.description}</p>}
      </div>
      <div className="decision-form-actions">
        <button type="submit" className="button button-primary" disabled={busyNow}>
          {busyNow ? 'Saving…' : initial ? 'Save changes' : 'Add decision'}
        </button>
        <button type="button" className="button button-secondary" disabled={busyNow} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/**
 * Project Decisions Register: a read-only list for all four members and an
 * inline add/edit form for the Coordinator / Timekeeper.
 *
 * `canWrite` is a UI mirror only — the RPCs independently enforce the role
 * from auth.uid() + profiles.is_coordinator.
 */
export function ProjectDecisionsPage({
  repository,
  canWrite = false,
  enabled = true,
  members = [],
}: {
  repository?: DecisionRepository;
  canWrite?: boolean;
  enabled?: boolean;
  members?: Member[];
}) {
  const repo = repository ?? getDecisionRepository();
  const { status, decisions, error: loadError, retry, refresh } = useDecisions(enabled, repository);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [formMode, setFormMode] = useState<FormMode>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const addButtonRef = useRef<HTMLButtonElement | null>(null);

  const memberName = (id: string | null) => (id ? (members.find((m) => m.id === id)?.displayName ?? id) : null);

  const handleSave = async (input: DecisionInput, targetId?: string): Promise<void> => {
    setBusy(true);
    setNotice(null);
    setActionError(null);
    try {
      if (targetId) {
        await repo.updateDecision(targetId, input);
        setNotice(`Decision ${input.decisionId} updated.`);
      } else {
        await repo.createDecision(input);
        setNotice(`Decision ${input.decisionId} recorded.`);
      }
      setFormMode(null);
      setExpandedId(null);
      await refresh();
    } catch (err) {
      setActionError(feedbackText(err, 'Could not save the decision. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = () => {
    const editingId = formMode?.type === 'edit' ? formMode.decisionId : null;
    setFormMode(null);
    setActionError(null);
    if (editingId) {
      document.getElementById(`decision-toggle-${editingId}`)?.focus();
    } else {
      addButtonRef.current?.focus();
    }
  };

  return (
    <div className="page">
      <header className="page-header">
        <h1>Project Decisions</h1>
        <p className="page-subtitle">
          Official record of decisions already discussed and unanimously agreed in Telegram.
          Decisions are made in Telegram; this page only records the outcomes.
        </p>
      </header>

      {notice && <p className="success-note decision-feedback" role="status">{notice}</p>}
      {actionError && <p className="form-errors decision-feedback" role="alert">{actionError}</p>}

      {status === 'loading' && <LoadingState label="Loading project decisions…" />}
      {status === 'error' && <ErrorState message={loadError ?? 'Failed to load project decisions.'} onRetry={retry} />}

      {status === 'ready' && decisions && (
        <>
          {canWrite ? (
            <div className="decision-toolbar">
              {formMode?.type !== 'add' && (
                <button
                  ref={addButtonRef}
                  type="button"
                  className="button button-primary"
                  disabled={busy}
                  onClick={() => {
                    setNotice(null);
                    setActionError(null);
                    setFormMode({ type: 'add' });
                  }}
                >
                  Add decision
                </button>
              )}
              <span className="muted small">
                {decisions.length} recorded {decisions.length === 1 ? 'decision' : 'decisions'}
              </span>
            </div>
          ) : (
            <p className="muted small decision-readonly-note">
              Only the Coordinator / Timekeeper can record decisions.
            </p>
          )}

          {canWrite && formMode?.type === 'add' && (
            <section className="panel decision-form-panel" aria-labelledby="decision-add-heading">
              <DecisionForm
                busy={busy}
                idPrefix="decision-add"
                onSubmit={(input) => handleSave(input)}
                onCancel={handleCancel}
              />
            </section>
          )}

          {decisions.length === 0 ? (
            <EmptyState
              title="No decisions recorded yet"
              message="Decisions agreed unanimously in Telegram will appear here once the Coordinator / Timekeeper records them. No example decisions are shown."
            />
          ) : (
            <ul className="decision-list">
              {decisions.map((decision) => {
                const expanded = expandedId === decision.decisionId;
                const editing = formMode?.type === 'edit' && formMode.decisionId === decision.decisionId;
                const bodyId = `decision-body-${decision.decisionId}`;
                const toggleId = `decision-toggle-${decision.decisionId}`;
                const wasEdited = decision.updatedAt !== decision.createdAt;
                const creator = memberName(decision.createdBy);

                return (
                  <li key={decision.decisionId} className="decision-item">
                    <button
                      id={toggleId}
                      type="button"
                      className="decision-toggle"
                      aria-expanded={expanded}
                      aria-controls={bodyId}
                      onClick={() => {
                        setExpandedId(expanded ? null : decision.decisionId);
                        if (expanded && formMode?.type === 'edit' && formMode.decisionId === decision.decisionId) {
                          setFormMode(null);
                        }
                      }}
                    >
                      <span className="decision-toggle-main">
                        <code className="decision-id">{decision.decisionId}</code>
                        <span className="decision-title">{decision.title}</span>
                      </span>
                      <span className="decision-toggle-dates">
                        <span className="decision-date">{formatDecisionDate(decision.decisionDate)}</span>
                        {wasEdited && (
                          <span className="decision-updated">
                            Updated {formatTimestampDate(decision.updatedAt)}
                          </span>
                        )}
                      </span>
                      <ChevronIcon expanded={expanded} />
                    </button>

                    {expanded && (
                      <div id={bodyId} className="decision-body">
                        {editing ? (
                          <DecisionForm
                            initial={decision}
                            busy={busy}
                            idPrefix={`decision-edit-${decision.decisionId}`}
                            onSubmit={(input) => handleSave(input, decision.decisionId)}
                            onCancel={handleCancel}
                          />
                        ) : (
                          <>
                            <p className="prose">{decision.description}</p>
                            <dl className="decision-meta">
                              <div>
                                <dt>Decision date</dt>
                                <dd>{formatDecisionDate(decision.decisionDate)}</dd>
                              </div>
                              <div>
                                <dt>Recorded</dt>
                                <dd>
                                  {formatTimestampDate(decision.createdAt)}
                                  {creator ? ` · ${creator}` : ''}
                                </dd>
                              </div>
                              <div>
                                <dt>Last updated</dt>
                                <dd>{formatTimestampDate(decision.updatedAt)}</dd>
                              </div>
                            </dl>
                            {canWrite && (
                              <div className="decision-body-actions">
                                <button
                                  type="button"
                                  className="button button-secondary button-small"
                                  disabled={busy}
                                  onClick={() => {
                                    setNotice(null);
                                    setActionError(null);
                                    setFormMode({ type: 'edit', decisionId: decision.decisionId });
                                  }}
                                >
                                  Edit decision
                                </button>
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
