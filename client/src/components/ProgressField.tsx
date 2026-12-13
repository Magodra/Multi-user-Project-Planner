/** Percent done of a task or work package, with quick buttons for 0, 25, 50, 75 and 100%. */
import { PROGRESS_STEPS, progressText } from "@planning/shared";
import { Field } from "./ui";

export function ProgressField({
  name,
  value,
  onChange,
  disabled = false,
  rolledUp,
}: {
  name: string;
  value: number | null;
  onChange(progress: number): void;
  disabled?: boolean;
  /** Shown instead of the controls' use: where the value comes from (an activity, a summary element). */
  rolledUp?: string;
}) {
  const readOnly = disabled || rolledUp !== undefined;
  const valid = (v: number) => Number.isFinite(v) && v >= 0 && v <= 100;
  return (
    <div className="pp-progress">
      <div className="pp-row pp-progress-row">
        <Field label="Progress (%)">
          <input
            name={name}
            type="number"
            min={0}
            max={100}
            step={1}
            value={value === null ? "" : value}
            placeholder={value === null ? progressText(null) : undefined}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (e.target.value !== "" && valid(v)) onChange(v);
            }}
            disabled={readOnly}
          />
        </Field>
        {!readOnly && (
          <span className="pp-button-group" role="group" aria-label="Set progress">
            {PROGRESS_STEPS.map((step) => (
              <button
                key={step}
                type="button"
                aria-pressed={value === step}
                disabled={readOnly}
                onClick={() => onChange(step)}
              >
                {step}%
              </button>
            ))}
          </span>
        )}
      </div>
      {rolledUp !== undefined && <p className="pp-hint">{rolledUp}</p>}
    </div>
  );
}
