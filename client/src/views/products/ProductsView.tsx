/**
 * Products panel: the project's products, all of them or those of a saved
 * product view, filtered by type, source and text. Under each product a line
 * per configuration identifier (can be hidden): the identifier with its
 * description, its creation date (the end of the task producing it; a span with
 * a warning when several tasks produce it), and the tasks and WBS elements
 * producing (output) and using (input) it.
 */
import { useMemo, useState } from "react";
import {
  type ConfigurationSummary,
  type Product,
  type ProductUse,
  type ProductViewFilter,
  productMatches,
  progressText,
} from "@planning/shared";
import { api } from "../../api/client";
import { Badge, Empty, ErrorText } from "../../components/ui";
import { useLive, useProject } from "../../workspace/ProjectContext";
import { useWorkspaceActions } from "../../workspace/panels";
import { ProductDialog } from "./ProductDialog";
import { ProductFilter } from "./ProductFilter";
import {
  PRODUCT_TYPE_LABELS,
  createdText,
  filterText,
  outputTaskCount,
  sameFilter,
  targetText,
  targetTitle,
} from "./productText";

/** Changes that can alter products, their links, or the names and dates shown for them. */
const SOURCES = new Set(["product", "productLink", "task", "plan", "wbsElement", "wbsProject"]);

const NO_FILTER: ProductViewFilter = { productTypes: [], sources: [] };

export function ProductsView({ viewId }: { viewId: string | null }) {
  const { project, canEditContent } = useProject();
  const { productViews, editProductView, openPanel } = useWorkspaceActions();
  const view = viewId ? productViews.find((v) => v.id === viewId) : undefined;
  const { data, error, reload } = useLive(
    () => api.products.overview(project.id),
    (c) => SOURCES.has(c.entityType),
    [project.id],
  );
  /** The filter shown; a view's own until changed here. */
  const [edited, setEdited] = useState<ProductViewFilter | null>(null);
  const filter = edited ?? view?.filter ?? NO_FILTER;
  const [text, setText] = useState("");
  /** Whether the configuration lines are shown under each product. */
  const [showConfigurations, setShowConfigurations] = useState(true);
  /** The product dialog: undefined = closed, null = new product. */
  const [dialog, setDialog] = useState<Product | null | undefined>(undefined);
  const [saveError, setSaveError] = useState<string | null>(null);

  const sources = useMemo(
    () =>
      [...new Set((data ?? []).map((o) => o.product.source))].sort((a, b) => a.localeCompare(b)),
    [data],
  );
  const needle = text.trim().toLowerCase();
  const shown = (data ?? []).filter(
    (o) =>
      productMatches(o.product, filter) &&
      (!needle ||
        o.product.title.toLowerCase().includes(needle) ||
        o.product.description.toLowerCase().includes(needle) ||
        o.product.configurations.some(
          (c) =>
            c.identifier.toLowerCase().includes(needle) ||
            (c.description ?? "").toLowerCase().includes(needle),
        )),
  );
  const changed = view ? !sameFilter(filter, view.filter) : !sameFilter(filter, NO_FILTER);

  const saveFilter = async () => {
    if (!view) return;
    try {
      await api.products.updateView(view.id, { version: view.version, filter });
      setEdited(null);
      setSaveError(null);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : String(err));
    }
  };

  const openTarget = (use: ProductUse) => {
    const t = use.target;
    if (t.kind === "task") openPanel("gantt", { planId: t.planId }, t.planName);
    if (t.kind === "wbsElement" && t.codes[0])
      openPanel("wbs", { wbsProjectId: t.codes[0].wbsProjectId }, t.codes[0].wbsName);
  };

  return (
    <div className="pp-panel pp-products">
      <div className="pp-toolbar">
        {canEditContent && (
          <button type="button" className="pp-primary" onClick={() => setDialog(null)}>
            + Product
          </button>
        )}
        <input
          type="search"
          aria-label="Search products"
          name="productSearch"
          placeholder="Search"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button
          type="button"
          aria-pressed={showConfigurations}
          onClick={() => setShowConfigurations(!showConfigurations)}
          title={
            showConfigurations
              ? "Hide the configuration identifiers"
              : "Show the configuration identifiers"
          }
        >
          Configurations
        </button>
        <span className="pp-hint" data-testid="product-filter-text">
          {view ? `${view.name}: ` : ""}
          {filterText(filter)}
        </span>
        <span className="pp-spacer" />
        {view ? (
          <>
            {canEditContent && (
              <button type="button" disabled={!changed} onClick={() => void saveFilter()}>
                Save filter
              </button>
            )}
            <button type="button" disabled={!changed} onClick={() => setEdited(null)}>
              Reset filter
            </button>
            {canEditContent && (
              <button type="button" onClick={() => editProductView(view)}>
                Edit view…
              </button>
            )}
          </>
        ) : (
          canEditContent && (
            <button
              type="button"
              onClick={() => editProductView(null, filter)}
              title="Save this filter as a product view in the Project panel"
            >
              Save as view…
            </button>
          )
        )}
      </div>
      <ProductFilter filter={filter} sources={sources} onChange={setEdited} />
      {view?.description && <p className="pp-hint">{view.description}</p>}
      <ErrorText error={error ?? saveError} />
      <div className="pp-scroll">
        {data && shown.length === 0 && (
          <Empty>
            {data.length === 0
              ? "The project has no products yet."
              : "No products match the filter."}
          </Empty>
        )}
        {shown.length > 0 && (
          <table className="pp-table pp-product-table" aria-label="Products">
            <thead hidden={!showConfigurations}>
              <tr>
                <th>Configuration</th>
                <th>Created</th>
                <th>Output of</th>
                <th>Input to</th>
              </tr>
            </thead>
            {shown.map(({ product, configurations }) => (
              <tbody key={product.id} aria-label={product.title}>
                <tr className="pp-product-row">
                  <th colSpan={4} scope="rowgroup">
                    <span className="pp-row">
                      <Badge
                        className={`pp-b-ptype pp-b-${product.productType.toLowerCase()}`}
                        title="Type"
                      >
                        {PRODUCT_TYPE_LABELS[product.productType]}
                      </Badge>
                      {canEditContent ? (
                        <button
                          type="button"
                          className="pp-link pp-product-title"
                          onClick={() => setDialog(product)}
                          title="Edit this product"
                        >
                          {product.title}
                        </button>
                      ) : (
                        <span className="pp-product-title">{product.title}</span>
                      )}
                      <Badge className="pp-b-source" title="Source">
                        {product.source}
                      </Badge>
                      <Badge className="pp-b-progress" title="Progress">
                        {progressText(product.progress ?? 0)}
                      </Badge>
                      <span className="pp-spacer" />
                      {canEditContent && (
                        <button
                          type="button"
                          className="pp-link"
                          aria-label={`Edit product ${product.title}`}
                          onClick={() => setDialog(product)}
                        >
                          Edit
                        </button>
                      )}
                    </span>
                    {product.description && (
                      <span className="pp-product-desc">{product.description}</span>
                    )}
                  </th>
                </tr>
                {showConfigurations && configurations.length === 0 && (
                  <tr>
                    <td colSpan={4} className="pp-hint">
                      No configuration identifiers.
                    </td>
                  </tr>
                )}
                {showConfigurations &&
                  configurations.map((line) => (
                    <ConfigurationLine
                      key={line.configuration?.id ?? "none"}
                      line={line}
                      onOpen={openTarget}
                    />
                  ))}
              </tbody>
            ))}
          </table>
        )}
      </div>
      {dialog !== undefined && (
        <ProductDialog
          projectId={project.id}
          product={dialog}
          sources={sources}
          initialType={dialog ? undefined : filter.productTypes[0]}
          initialSource={dialog ? undefined : filter.sources[0]}
          onClose={() => setDialog(undefined)}
          onChanged={() => {
            setDialog(undefined);
            void reload();
          }}
        />
      )}
    </div>
  );
}

function ConfigurationLine({
  line,
  onOpen,
}: {
  line: ConfigurationSummary;
  onOpen(use: ProductUse): void;
}) {
  const tasks = outputTaskCount(line);
  return (
    <tr className="pp-config-row">
      <td>
        {line.configuration ? (
          <>
            <span className="pp-config-id">{line.configuration.identifier}</span>
            {line.configuration.description && (
              <span className="pp-product-desc">{line.configuration.description}</span>
            )}
          </>
        ) : (
          <span className="pp-hint">No configuration</span>
        )}
      </td>
      <td>
        {createdText(line)}
        {line.multipleOutputTasks && (
          <Badge
            className="pp-b-late"
            title={`Produced by ${tasks} tasks: the creation date spans their end dates.`}
          >
            ⚠ {tasks} tasks
          </Badge>
        )}
      </td>
      <td>
        <Uses uses={line.outputs} onOpen={onOpen} />
      </td>
      <td>
        <Uses uses={line.inputs} onOpen={onOpen} />
      </td>
    </tr>
  );
}

/** The tasks and WBS elements of one direction, each opening its plan or WBS. */
function Uses({ uses, onOpen }: { uses: ProductUse[]; onOpen(use: ProductUse): void }) {
  if (uses.length === 0) return null;
  return (
    <ul className="pp-product-uses">
      {uses.map((u) => (
        <li key={u.link.id}>
          <span className="pp-hint">
            {u.target.kind === "task" ? "Task" : u.target.kind === "wbsElement" ? "WBS" : ""}
          </span>{" "}
          {u.target.kind === "hidden" ? (
            <span title={targetTitle(u.target)}>{targetText(u.target)}</span>
          ) : (
            <button
              type="button"
              className="pp-link"
              title={targetTitle(u.target)}
              onClick={() => onOpen(u)}
            >
              {targetText(u.target)}
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
