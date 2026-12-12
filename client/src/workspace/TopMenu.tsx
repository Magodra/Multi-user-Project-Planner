/**
 * Top-bar items of the workspace: a button with its content icon, and a
 * drop-down menu (<details>) that closes when an item is chosen, on a click
 * outside it and on Escape, so an open menu never covers the panels. Panels
 * use the menu too, without an icon.
 */
import { type ReactNode, useEffect, useRef, useState } from "react";
import { type ContentKind, ContentIcon } from "../components/icons";

export function TopButton({
  icon,
  onClick,
  children,
}: {
  icon: ContentKind;
  onClick(): void;
  children: ReactNode;
}) {
  return (
    <button type="button" className="pp-top-button" onClick={onClick}>
      <ContentIcon kind={icon} />
      {children}
    </button>
  );
}

export function TopMenu({
  icon,
  label,
  children,
}: {
  icon?: ContentKind;
  label: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const close = () => ref.current?.removeAttribute("open");
    const onPointerDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) close();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <details ref={ref} className="pp-menu" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        {icon && <ContentIcon kind={icon} />}
        {label}
      </summary>
      <div
        className="pp-menu-body"
        onClick={(e) => {
          // Choosing an item closes the menu.
          if ((e.target as HTMLElement).closest("button")) ref.current?.removeAttribute("open");
        }}
      >
        {children}
      </div>
    </details>
  );
}
