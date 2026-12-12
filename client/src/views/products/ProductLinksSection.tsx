/**
 * The products a WBS element or a task uses (inputs) and produces (outputs),
 * each optionally of one configuration identifier. Shown in the WBS panel's
 * element form and in the task dialog; every change is saved at once.
 */
import { useState } from "react";
import type { Product, ProductDirection, ProductLink } from "@planning/shared";
import { api } from "../../api/client";
import { ErrorText } from "../../components/ui";
import { useLive } from "../../workspace/ProjectContext";
import { PRODUCT_TYPE_LABELS } from "./productText";

export type ProductLinkTarget = { taskId: string } | { wbsElementId: string };

const DIRECTIONS: { direction: ProductDirection; title: string; hint: string }[] = [
  { direction: "INPUT", title: "Input products", hint: "Products it uses" },
  { direction: "OUTPUT", title: "Output products", hint: "Products it produces" },
];

export function ProductLinksSection({
  projectId,
  target,
  disabled = false,
  headingLevel = 4,
}: {
  /** The project whose products can be linked. */
  projectId: string;
  target: ProductLinkTarget;
  disabled?: boolean;
  headingLevel?: 3 | 4;
}) {
  const targetId = "taskId" in target ? target.taskId : target.wbsElementId;
  const { data: products } = useLive(
    () => api.products.list(projectId),
    (c) => c.entityType === "product",
    [projectId],
  );
  const { data: links, reload } = useLive(
    () =>
      "taskId" in target
        ? api.products.linksOfTask(target.taskId)
        : api.products.linksOfElement(target.wbsElementId),
    (c) => c.entityType === "productLink" || c.entityType === "product",
    [targetId],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  const byId = new Map((products ?? []).map((p) => [p.id, p]));
  const Heading = `h${headingLevel}` as const;

  return (
    <section className="pp-product-links" aria-label="Products">
      {DIRECTIONS.map(({ direction, title, hint }) => {
        const own = (links ?? [])
          .filter((l) => l.direction === direction)
          .sort((a, b) =>
            (byId.get(a.productId)?.title ?? "").localeCompare(byId.get(b.productId)?.title ?? ""),
          );
        return (
          <section key={direction} aria-label={title}>
            <Heading title={hint}>{title}</Heading>
            {own.length === 0 && <p className="pp-hint">None.</p>}
            {own.length > 0 && (
              <ul className="pp-product-link-list">
                {own.map((link) => (
                  <LinkRow
                    key={`${link.id}:${link.version}`}
                    link={link}
                    product={byId.get(link.productId)}
                    disabled={disabled || busy}
                    onConfiguration={(configurationId) =>
                      void save(() =>
                        api.products.updateLink(link.id, {
                          version: link.version,
                          configurationId,
                        }),
                      )
                    }
                    onRemove={() => void save(() => api.products.removeLink(link.id))}
                  />
                ))}
              </ul>
            )}
            {!disabled && (
              <AddLink
                direction={direction}
                products={products ?? []}
                busy={busy}
                onAdd={(productId, configurationId) =>
                  void save(() =>
                    api.products.addLink(productId, {
                      direction,
                      configurationId,
                      ...("taskId" in target
                        ? { taskId: target.taskId }
                        : { wbsElementId: target.wbsElementId }),
                    }),
                  )
                }
              />
            )}
          </section>
        );
      })}
      {products && products.length === 0 && (
        <p className="pp-hint">The project has no products yet (top bar: Products).</p>
      )}
      <ErrorText error={error} />
    </section>
  );
}

function LinkRow({
  link,
  product,
  disabled,
  onConfiguration,
  onRemove,
}: {
  link: ProductLink;
  product: Product | undefined;
  disabled: boolean;
  onConfiguration(configurationId: string | null): void;
  onRemove(): void;
}) {
  const name = product?.title ?? "Product";
  return (
    <li className="pp-row">
      <span
        className="pp-product-link-name"
        title={product ? PRODUCT_TYPE_LABELS[product.productType] : ""}
      >
        {name}
      </span>
      <select
        aria-label={`Configuration of ${name}`}
        name={`productLinkConfiguration-${link.id}`}
        value={link.configurationId ?? ""}
        disabled={disabled}
        onChange={(e) => onConfiguration(e.target.value || null)}
      >
        <option value="">Any configuration</option>
        {product?.configurations.map((c) => (
          <option key={c.id} value={c.id}>
            {c.identifier}
          </option>
        ))}
      </select>
      <button
        type="button"
        className="pp-icon-button"
        aria-label={`Remove ${name}`}
        title="Remove"
        disabled={disabled}
        onClick={onRemove}
      >
        ×
      </button>
    </li>
  );
}

/** Pick a product (and a configuration of it) and add it. */
function AddLink({
  direction,
  products,
  busy,
  onAdd,
}: {
  direction: ProductDirection;
  products: Product[];
  busy: boolean;
  onAdd(productId: string, configurationId: string | null): void;
}) {
  const [productId, setProductId] = useState("");
  const [configurationId, setConfigurationId] = useState("");
  const product = products.find((p) => p.id === productId);
  const label = direction === "INPUT" ? "input" : "output";
  if (products.length === 0) return null;
  return (
    <div className="pp-row pp-product-link-add">
      <select
        aria-label={`New ${label} product`}
        name={`new-${label}-product`}
        value={productId}
        disabled={busy}
        onChange={(e) => {
          setProductId(e.target.value);
          setConfigurationId("");
        }}
      >
        <option value="">Product…</option>
        {products.map((p) => (
          <option key={p.id} value={p.id}>
            {p.title} ({PRODUCT_TYPE_LABELS[p.productType]})
          </option>
        ))}
      </select>
      <select
        aria-label={`New ${label} configuration`}
        name={`new-${label}-configuration`}
        value={configurationId}
        disabled={busy || !product}
        onChange={(e) => setConfigurationId(e.target.value)}
      >
        <option value="">Any configuration</option>
        {product?.configurations.map((c) => (
          <option key={c.id} value={c.id}>
            {c.identifier}
          </option>
        ))}
      </select>
      <button
        type="button"
        disabled={busy || !product}
        onClick={() => {
          onAdd(productId, configurationId || null);
          setProductId("");
          setConfigurationId("");
        }}
      >
        Add {label}
      </button>
    </div>
  );
}
