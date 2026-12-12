/**
 * Create, edit or delete a product view: a named filter over the project's
 * products (types and sources), e.g. "GFI documents". Opened from the top
 * bar (Products → + New product view…), the Project panel (Edit) and the
 * Products panel (Save as view…, Edit view…).
 */
import { useEffect, useState } from "react";
import type { ProductView, ProductViewFilter } from "@planning/shared";
import { api } from "../../api/client";
import { Dialog, ErrorText, Field, useAction } from "../../components/ui";
import { ProductFilter } from "./ProductFilter";

export function ProductViewDialog({
  projectId,
  view,
  initialFilter,
  onClose,
  onChanged,
}: {
  projectId: string;
  /** The view to edit; null to create one. */
  view: ProductView | null;
  /** The filter a new view starts with. */
  initialFilter?: ProductViewFilter;
  onClose(): void;
  /** After a create or save (with the view) or a delete (null). */
  onChanged(view: ProductView | null): void;
}) {
  const [name, setName] = useState(view?.name ?? "");
  const [description, setDescription] = useState(view?.description ?? "");
  const [filter, setFilter] = useState<ProductViewFilter>(
    view?.filter ?? initialFilter ?? { productTypes: [], sources: [] },
  );
  const { busy, error, run } = useAction();
  // The sources in use, offered as checkboxes.
  const [sources, setSources] = useState<string[]>([]);
  useEffect(() => {
    let live = true;
    api.products.list(projectId).then(
      (list) => live && setSources([...new Set(list.map((p) => p.source))]),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [projectId]);
  const valid = name.trim() !== "";

  const save = () => {
    if (!valid || busy) return;
    const fields = { name: name.trim(), description, filter };
    void run(async () =>
      onChanged(
        view
          ? await api.products.updateView(view.id, { version: view.version, ...fields })
          : await api.products.createView(projectId, fields),
      ),
    );
  };
  const remove = () => {
    if (!view) return;
    if (!window.confirm(`Delete the product view '${view.name}'? Its products stay.`)) return;
    void run(async () => {
      await api.products.deleteView(view.id);
      onChanged(null);
    });
  };

  return (
    <Dialog
      title={view ? "Edit product view" : "New product view"}
      onClose={onClose}
      footer={
        <>
          {view && (
            <button type="button" className="pp-danger" onClick={remove} disabled={busy}>
              Delete product view
            </button>
          )}
          <span className="pp-spacer" />
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="pp-primary" onClick={save} disabled={busy || !valid}>
            {view ? "Save" : "Create"}
          </button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <Field label="Name">
          <input
            name="productViewName"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. GFI documents"
            autoFocus
          />
        </Field>
        <Field label="Description">
          <textarea
            name="productViewDescription"
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </Field>
        <p className="pp-hint">Show products of these types and sources (none checked: any).</p>
        <ProductFilter filter={filter} sources={sources} onChange={setFilter} allowNewSource />
        <button type="submit" hidden />
      </form>
      <ErrorText error={error} />
    </Dialog>
  );
}
