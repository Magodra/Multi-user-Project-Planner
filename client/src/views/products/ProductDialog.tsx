/**
 * Create or edit a product: title, type, source, description and its
 * configuration identifiers (revisions, versions, baselines), or delete it.
 * A configuration identifier removed here is removed from the product; the
 * tasks and WBS elements linked to it keep the product in general.
 */
import { useState } from "react";
import { ProgressField } from "../../components/ProgressField";
import { ResourcesField } from "../../components/ResourcesField";
import {
  DEFAULT_PRODUCT_SOURCE,
  PRODUCT_TYPES,
  type Product,
  type ProductType,
} from "@planning/shared";
import { api } from "../../api/client";
import { Dialog, ErrorText, Field, useAction } from "../../components/ui";
import { PRODUCT_TYPE_LABELS } from "./productText";

interface ConfigurationRow {
  /** The stored id; undefined for a new identifier. */
  id?: string;
  /** Key for React (the id, or a local one for new rows). */
  key: string;
  identifier: string;
  description: string;
}

export function ProductDialog({
  projectId,
  product,
  sources,
  initialType = "DOCUMENT",
  initialSource = DEFAULT_PRODUCT_SOURCE,
  onClose,
  onChanged,
}: {
  projectId: string;
  /** The product to edit; null to create one. */
  product: Product | null;
  /** Sources in use, offered as suggestions. */
  sources: string[];
  initialType?: ProductType;
  initialSource?: string;
  onClose(): void;
  /** After a save (with the product) or a delete (null). */
  onChanged(product: Product | null): void;
}) {
  const [title, setTitle] = useState(product?.title ?? "");
  const [productType, setProductType] = useState<ProductType>(product?.productType ?? initialType);
  const [source, setSource] = useState(product?.source ?? initialSource);
  const [description, setDescription] = useState(product?.description ?? "");
  const [resourceIds, setResourceIds] = useState<string[]>(product?.resourceIds ?? []);
  const [progress, setProgress] = useState<number>(product?.progress ?? 0);
  const [rows, setRows] = useState<ConfigurationRow[]>(
    (product?.configurations ?? []).map((c) => ({
      id: c.id,
      key: c.id,
      identifier: c.identifier,
      description: c.description ?? "",
    })),
  );
  const { busy, error, run } = useAction();

  const identifiers = rows.map((r) => r.identifier.trim().toLowerCase());
  const duplicate = identifiers.find((v, i) => v && identifiers.indexOf(v) !== i);
  const empty = rows.some((r) => !r.identifier.trim());
  const valid = title.trim() !== "" && !duplicate && !empty;

  const setRow = (key: string, patch: Partial<ConfigurationRow>) =>
    setRows((list) => list.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const save = () => {
    if (!valid || busy) return;
    const configurations = rows.map((r) => ({
      ...(r.id ? { id: r.id } : {}),
      identifier: r.identifier.trim(),
      description: r.description.trim(),
    }));
    const removed = (product?.configurations ?? []).filter((c) => !rows.some((r) => r.id === c.id));
    if (
      removed.length > 0 &&
      !window.confirm(
        `Remove ${removed.map((c) => `'${c.identifier}'`).join(", ")}? Tasks and WBS elements linked to it keep the product without a configuration identifier.`,
      )
    )
      return;
    const fields = {
      title: title.trim(),
      productType,
      source: source.trim() || DEFAULT_PRODUCT_SOURCE,
      description,
      configurations,
      resourceIds,
      progress,
    };
    void run(async () =>
      onChanged(
        product
          ? await api.products.update(product.id, { version: product.version, ...fields })
          : await api.products.create(projectId, fields),
      ),
    );
  };
  const remove = () => {
    if (!product) return;
    if (
      !window.confirm(
        `Delete the product '${product.title}'? Its links to tasks and WBS elements are removed too. This cannot be undone.`,
      )
    )
      return;
    void run(async () => {
      await api.products.delete(product.id);
      onChanged(null);
    });
  };

  return (
    <Dialog
      title={product ? "Edit product" : "New product"}
      onClose={onClose}
      footer={
        <>
          {product && (
            <button type="button" className="pp-danger" onClick={remove} disabled={busy}>
              Delete product
            </button>
          )}
          <span className="pp-spacer" />
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="pp-primary" onClick={save} disabled={busy || !valid}>
            {product ? "Save" : "Create"}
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
        <Field label="Title">
          <input
            name="productTitle"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Interface control document"
            autoFocus
          />
        </Field>
        <Field label="Type">
          <select
            name="productType"
            value={productType}
            onChange={(e) => setProductType(e.target.value as ProductType)}
          >
            {PRODUCT_TYPES.map((t) => (
              <option key={t} value={t}>
                {PRODUCT_TYPE_LABELS[t]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Source">
          <input
            name="productSource"
            value={source}
            list="pp-product-sources"
            onChange={(e) => setSource(e.target.value)}
            placeholder={DEFAULT_PRODUCT_SOURCE}
          />
        </Field>
        <datalist id="pp-product-sources">
          {[...new Set([DEFAULT_PRODUCT_SOURCE, ...sources])].map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
        <Field label="Description">
          <textarea
            name="productDescription"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </Field>
        <ProgressField name="productProgress" value={progress} onChange={setProgress} />
        <ResourcesField projectId={projectId} value={resourceIds} onChange={setResourceIds} />
        <fieldset className="pp-product-configs">
          <legend>Configuration identifiers</legend>
          <p className="pp-hint">Revisions, versions or baselines of the product, e.g. "Rev A".</p>
          {rows.map((r, i) => (
            <div key={r.key} className="pp-row pp-product-config-row">
              <input
                aria-label={`Configuration identifier ${i + 1}`}
                name={`configurationIdentifier-${i}`}
                value={r.identifier}
                onChange={(e) => setRow(r.key, { identifier: e.target.value })}
                placeholder="Rev A"
              />
              <input
                aria-label={`Configuration description ${i + 1}`}
                name={`configurationDescription-${i}`}
                value={r.description}
                onChange={(e) => setRow(r.key, { description: e.target.value })}
                placeholder="Description (optional)"
              />
              <button
                type="button"
                className="pp-icon-button"
                aria-label={`Remove configuration ${r.identifier || i + 1}`}
                title="Remove this configuration identifier"
                onClick={() => setRows((list) => list.filter((x) => x.key !== r.key))}
              >
                ×
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() =>
              setRows((list) => [
                ...list,
                { key: crypto.randomUUID(), identifier: "", description: "" },
              ])
            }
          >
            + Configuration
          </button>
          {duplicate && <p className="pp-error">Each configuration identifier can be used once.</p>}
        </fieldset>
        {/* Lets Enter in a field submit the form. */}
        <button type="submit" hidden />
      </form>
      <ErrorText error={error} />
    </Dialog>
  );
}
