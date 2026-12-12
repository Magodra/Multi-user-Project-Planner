/**
 * Filter controls for products: which types and which sources to show (none
 * checked = any). Used by the Products panel and the product view dialog.
 */
import { useState } from "react";
import { PRODUCT_TYPES, type ProductType, type ProductViewFilter } from "@planning/shared";
import { PRODUCT_TYPE_LABELS } from "./productText";

export function ProductFilter({
  filter,
  sources,
  onChange,
  allowNewSource = false,
}: {
  filter: ProductViewFilter;
  /** The sources in use in the project. */
  sources: string[];
  onChange(filter: ProductViewFilter): void;
  /** Offer a field for a source no product has yet (the view dialog). */
  allowNewSource?: boolean;
}) {
  const [newSource, setNewSource] = useState("");
  const toggleType = (t: ProductType, on: boolean) =>
    onChange({
      ...filter,
      productTypes: on
        ? PRODUCT_TYPES.filter((x) => x === t || filter.productTypes.includes(x))
        : filter.productTypes.filter((x) => x !== t),
    });
  const has = (s: string) => filter.sources.some((x) => x.toLowerCase() === s.toLowerCase());
  const toggleSource = (s: string, on: boolean) =>
    onChange({
      ...filter,
      sources: on
        ? [...filter.sources, s]
        : filter.sources.filter((x) => x.toLowerCase() !== s.toLowerCase()),
    });
  // The view's own sources stay listed even when no product has them (yet).
  const shown = [...sources];
  for (const s of filter.sources)
    if (!shown.some((x) => x.toLowerCase() === s.toLowerCase())) shown.push(s);
  shown.sort((a, b) => a.localeCompare(b));

  return (
    <div className="pp-product-filter">
      <fieldset role="group" aria-label="Types">
        <legend>Types</legend>
        {PRODUCT_TYPES.map((t) => (
          <label key={t} className="pp-chip">
            <input
              type="checkbox"
              name={`productType-${t}`}
              checked={filter.productTypes.includes(t)}
              onChange={(e) => toggleType(t, e.target.checked)}
            />
            {PRODUCT_TYPE_LABELS[t]}
          </label>
        ))}
      </fieldset>
      <fieldset role="group" aria-label="Sources">
        <legend>Sources</legend>
        {shown.map((s) => (
          <label key={s} className="pp-chip">
            <input
              type="checkbox"
              name={`productSource-${s}`}
              checked={has(s)}
              onChange={(e) => toggleSource(s, e.target.checked)}
            />
            {s}
          </label>
        ))}
        {allowNewSource && (
          <span className="pp-row">
            <input
              aria-label="Other source"
              name="productOtherSource"
              placeholder="Other source"
              value={newSource}
              onChange={(e) => setNewSource(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                const s = newSource.trim();
                if (s && !has(s)) toggleSource(s, true);
                setNewSource("");
              }}
            />
            <button
              type="button"
              disabled={!newSource.trim() || has(newSource.trim())}
              onClick={() => {
                toggleSource(newSource.trim(), true);
                setNewSource("");
              }}
            >
              Add source
            </button>
          </span>
        )}
      </fieldset>
    </div>
  );
}
