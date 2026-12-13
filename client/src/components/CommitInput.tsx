/**
 * An input that reports its value when the user leaves it or presses Enter. A
 * date chosen in the browser's date picker is reported at once; a typed date is
 * not, because it passes through other valid dates (year 0002) on its way.
 */
import { useEffect, useRef, useState } from "react";

/** Keys that edit the date in the field itself; Alt+ArrowDown opens the picker. */
const isDateEditing = (e: { key: string; altKey: boolean }) =>
  !e.altKey && /^(\d|Backspace|Delete|ArrowUp|ArrowDown)$/.test(e.key);

export function CommitInput({
  value,
  onCommit,
  required,
  ...rest
}: {
  value: string;
  /** If it returns a promise and the value is still the old one then, the old one is shown again. */
  onCommit(value: string): unknown;
  name: string;
  type?: "text" | "date";
  maxLength?: number;
  placeholder?: string;
  className?: string;
  "aria-label"?: string;
  /** An empty value is not saved: the last one comes back. */
  required?: boolean;
}) {
  const [text, setText] = useState(value);
  const stored = useRef(value);
  useEffect(() => {
    stored.current = value;
    setText(value);
  }, [value]);
  const typing = useRef(false);
  const committing = useRef<string | null>(null);

  const commit = (entered: string) => {
    typing.current = false;
    if (required && !entered.trim()) return setText(value);
    if (entered === value || entered === committing.current) return;
    const result = onCommit(entered);
    if (!(result instanceof Promise)) return;
    committing.current = entered;
    void result.finally(() => {
      if (committing.current === entered) committing.current = null;
      setText((shown) => (shown === entered ? stored.current : shown));
    });
  };

  return (
    <input
      {...rest}
      // Without it, a typed year can have six digits.
      max={rest.type === "date" ? "9999-12-31" : undefined}
      value={text}
      onPointerDown={() => (typing.current = false)}
      onKeyDown={(e) => {
        if (e.key === "Enter") commit(text);
        else if (isDateEditing(e)) typing.current = true;
      }}
      onChange={(e) => {
        const entered = e.target.value;
        setText(entered);
        if (rest.type === "date" && entered && !typing.current) commit(entered);
      }}
      onBlur={() => commit(text)}
    />
  );
}
