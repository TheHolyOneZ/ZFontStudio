import { useEffect, useId, useState, type ReactNode } from "react";
import "./ui.css";

export function formatNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Math.round(value * 100) / 100);
}

interface NumberFieldProps {
  readonly label: string;
  readonly value: number | null;
  readonly disabled?: boolean;
  readonly onCommit: (value: number) => void;
  readonly onClear?: () => void;
}

export function NumberField({ label, value, disabled, onCommit, onClear }: NumberFieldProps) {
  const id = useId();
  const shown = value === null ? "" : formatNumber(value);
  const [draft, setDraft] = useState(shown);
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (!editing) setDraft(shown);
  }, [shown, editing]);

  const commit = (text: string) => {
    const n = Number(text.trim().replace(",", "."));
    if (text.trim() === "" && onClear && value !== null) onClear();
    else if (text.trim() !== "" && Number.isFinite(n) && n !== value) onCommit(n);
    else setDraft(shown);
  };

  return (
    <div className="zs-field">
      <label className="zs-field-label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className="zs-field-input zs-field-number"
        inputMode="decimal"
        value={disabled ? "" : draft}
        disabled={disabled || (value === null && !onClear)}
        onFocus={() => setEditing(true)}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          setEditing(false);
          commit(draft);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            commit(draft);
            e.currentTarget.select();
          } else if (e.key === "Escape") {
            setDraft(shown);
            e.currentTarget.blur();
          } else if ((e.key === "ArrowUp" || e.key === "ArrowDown") && value !== null) {
            e.preventDefault();
            const step = (e.shiftKey ? 10 : 1) * (e.key === "ArrowUp" ? 1 : -1);
            onCommit(Math.round(value + step));
          }
        }}
      />
    </div>
  );
}

interface TextFieldProps {
  readonly label: string;
  readonly value: string;
  readonly placeholder?: string;
  readonly multiline?: boolean;
  readonly error?: string | null;
  readonly onCommit: (value: string) => void;
}

export function TextField({ label, value, placeholder, multiline, error, onCommit }: TextFieldProps) {
  const id = useId();
  const errorId = useId();
  const [draft, setDraft] = useState(value);
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (!editing) setDraft(value);
  }, [value, editing]);
  const common = {
    id,
    className: `zs-field-input${multiline ? " zs-field-area" : ""}`,
    value: draft,
    placeholder,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": error ? errorId : undefined,
    onFocus: () => setEditing(true),
    onBlur: () => {
      setEditing(false);
      if (draft !== value) onCommit(draft);
    },
  };
  return (
    <div className="zs-field zs-field-wide">
      <label className="zs-field-label" htmlFor={id}>
        {label}
      </label>
      {multiline ? (
        <textarea {...common} rows={3} onChange={(e) => setDraft(e.target.value)} />
      ) : (
        <input
          {...common}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && draft !== value) onCommit(draft);
            else if (e.key === "Escape") {
              setDraft(value);
              e.currentTarget.blur();
            }
          }}
        />
      )}
      {error && (
        <p id={errorId} className="zs-field-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function FieldRow({ children }: { children: ReactNode }) {
  return <div className="zs-field-row">{children}</div>;
}
