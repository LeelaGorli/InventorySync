"use client";

import React, { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Icon } from "@/components/Icons";
import { ItemFormModal } from "@/components/ItemFormModal";
import { MetricCard } from "@/components/MetricCard";
import { Modal } from "@/components/Modal";
import { useInventory } from "@/context/InventoryContext";
import { STORES } from "@/data/seedData";
import { exportCsv } from "@/lib/csv";
import {
  compact,
  computeTotals,
  dup,
  freeQty,
  itemAgeDays,
  itemStatus,
  money,
  num,
  stockPlan
} from "@/lib/format";
import { parseNonMovingStock, readCSVSheets, readXlsx } from "@/lib/xlsxParser";
import type { InventoryItem } from "@/types/inventory";

function StockControlContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { state, forecastHorizon, applyDemoLimits, importNonMovingItems, showToast } = useInventory();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState("");
  const [storeFilter, setStoreFilter] = useState("All stores");
  const [rackFilter, setRackFilter] = useState("All racks");
  const [statusFilter, setStatusFilter] = useState("All statuses");
  const [viewMode, setViewMode] = useState<"table" | "cards">("table");
  const [editItem, setEditItem] = useState<InventoryItem | null>(null);
  const [demoLimitsOpen, setDemoLimitsOpen] = useState(false);

  const isDeadStockView = statusFilter === "Dead stock (180+d)";

  useEffect(() => {
    const f = searchParams.get("filter");
    if (f) setStatusFilter(f);
  }, [searchParams]);

  const t = useMemo(() => computeTotals(state, forecastHorizon), [state, forecastHorizon]);
  const reusableLabel =
    num(t.reusablePcs) + " pcs" + (t.reusableMetres > 0 ? " + " + num(t.reusableMetres) + " m" : "");

  const deadStockTotalValue = useMemo(
    () => state.nonMovingItems.reduce((sum, x) => sum + (x.stockOnHand || 0) * (x.price || 0), 0),
    [state.nonMovingItems]
  );

  const rackOptions = useMemo(
    () => [...new Set(state.nonMovingItems.map(x => x.rackGroup).filter(Boolean))].sort(),
    [state.nonMovingItems]
  );

  const filteredDeadStock = useMemo(() => {
    const q = query.trim().toLowerCase();
    return state.nonMovingItems.filter(x => {
      if (rackFilter !== "All racks" && x.rackGroup !== rackFilter) return false;
      if (
        q &&
        ![x.sNo, x.description, x.itemCode, x.nonMovingFrom, x.rackGroup, x.rack].some(v =>
          String(v || "").toLowerCase().includes(q)
        )
      ) {
        return false;
      }
      return true;
    });
  }, [state.nonMovingItems, query, rackFilter]);

  const handleDeadStockUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const sheets = /\.csv$/i.test(file.name)
        ? readCSVSheets(await file.text(), "Dead Stock")
        : /\.xlsx$/i.test(file.name)
          ? await readXlsx(file)
          : null;
      if (!sheets) throw Error("Upload a valid .xlsx or .csv file.");
      const parsed = parseNonMovingStock(sheets, file.name);
      const count = importNonMovingItems(parsed.records, true);
      setStatusFilter("Dead stock (180+d)");
      showToast(`Loaded ${num(count)} dead stock items from ${file.name}.`);
    } catch (err: any) {
      showToast(err?.message || "Could not read Excel file.");
    }
  };

  const filtered = useMemo(() => {
    if (isDeadStockView) return [];
    return state.items.filter(i => {
      if (storeFilter !== "All stores" && i.store !== storeFilter) return false;
      if (statusFilter !== "All statuses") {
        if (statusFilter === "Review required") {
          if (!dup(i, state.items) && !["Review required", "Damaged"].includes(i.condition)) return false;
        } else if (statusFilter === "Ageing > 90d") {
          if (i.sourceType !== "Actual stock" || i.qty <= 0 || itemAgeDays(i, state.ledger) <= 90) return false;
        } else if (statusFilter === "Reusable") {
          if (i.sourceType !== "Actual stock" || freeQty(i, state.items, state.requests) <= 0) return false;
        } else if (statusFilter === "Reorder") {
          if (
            i.sourceType !== "Actual stock" ||
            !((i.min != null && i.qty < i.min) || stockPlan(i, state, forecastHorizon).label === "Replenish")
          ) {
            return false;
          }
        } else if (itemStatus(i)[0] !== statusFilter) {
          return false;
        }
      }
      if (
        query &&
        ![i.name, i.model, i.id, i.description, i.make].some(v =>
          String(v || "").toLowerCase().includes(query.toLowerCase())
        )
      ) {
        return false;
      }
      return true;
    });
  }, [state, storeFilter, statusFilter, query, forecastHorizon, isDeadStockView]);

  const toggleKpiFilter = (key: string) => {
    setStatusFilter(prev => (prev === key && key !== "All statuses" ? "All statuses" : key));
  };

  const handleExport = () => {
    if (isDeadStockView) {
      exportCsv(
        "InventorySync_Dead_Stock.csv",
        ["S.no", "Description", "Item Code/MLFB", "Stock On Hand", "Price", "Non-moving from", "RACK", "Rack", "Open Qty"],
        filteredDeadStock.map(x => [
          x.sNo,
          x.description,
          x.itemCode,
          x.stockOnHand,
          x.price,
          x.nonMovingFrom,
          x.rackGroup,
          x.rack,
          x.openQty
        ])
      );
      showToast("Dead Stock CSV exported.");
      return;
    }
    exportCsv(
      "InventorySync_Stock_Control.csv",
      [
        "Code",
        "Item",
        "Item Code",
        "Store",
        "On hand",
        "Unit",
        "Unit price INR",
        "Allocated",
        "Min",
        "Max",
        `Future Min Qty (${forecastHorizon}d)`,
        `Future Max Qty (${forecastHorizon}d)`,
        "Reusable",
        "Stock value INR",
        "Status"
      ],
      filtered.map(x => {
        const plan = x.sourceType === "Actual stock" ? stockPlan(x, state, forecastHorizon) : null;
        return [
          x.id,
          x.name,
          x.model,
          x.store,
          x.qty,
          x.unit,
          x.price,
          x.allocated,
          x.min,
          x.max,
          plan?.planMin ?? null,
          plan?.planMax ?? null,
          freeQty(x, state.items, state.requests),
          x.qty * x.price,
          itemStatus(x)[0]
        ];
      })
    );
    showToast("CSV exported.");
  };

  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Stock control</h1>
          <p>Review actual stock, ageing, utilisation, safety limits and procurement triggers.</p>
        </div>
        <div className="actions">
          <button type="button" className="btn secondary" onClick={handleExport}>
            <Icon name="download" /> Export CSV
          </button>
          <button type="button" className="btn secondary" onClick={() => setDemoLimitsOpen(true)}>
            <Icon name="layers" /> Apply demo min/max
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => router.push("/stores-operations?movement=1")}
          >
            <Icon name="plus" /> Record movement
          </button>
        </div>
      </div>

      <div className="data-note">
        <Icon name="info" />
        <div>
          The supplied stock sheets did not include min/max, reservations or condition. Selected materials use clearly
          marked illustrative min/max values for the demo; other limits remain unset. Reusable = on hand − allocation −
          minimum − pending reservations. Future Min/Max Qty uses the Dashboard planning horizon: base minimum/maximum
          plus estimated future project demand.
        </div>
      </div>

      {/* Row 1: Core Stock & Alert Cards (Assumed quote stock & Stock limits unset removed) */}
      <div className="metric-grid">
        <MetricCard
          label="Physical stock value"
          value={compact(t.actual)}
          caption={`${num(t.actualQty)} pcs`}
          icon="wallet"
        />
        <MetricCard
          label="Low stock"
          value={num(t.low)}
          caption="On hand below minimum"
          icon="alert"
          color="red"
          active={statusFilter === "Low stock"}
          onClick={() => toggleKpiFilter("Low stock")}
        />
        <MetricCard
          label="Excess stock"
          value={num(t.excess)}
          caption="On hand above maximum"
          icon="layers"
          color="orange"
          active={statusFilter === "Excess"}
          onClick={() => toggleKpiFilter("Excess")}
        />
        <MetricCard
          label="Rejected value"
          value={compact(t.rejected)}
          caption="Recorded in demo"
          icon="wallet"
          color="red"
        />
      </div>

      {/* Row 2: 6 KPI Cards from Image 3 */}
      <div className="kpi-section-head">
        <h2>Stock health, ageing & procurement KPIs</h2>
        <span>Click a highlighted card to filter the stock control table below</span>
      </div>
      <div className="metric-grid three">
        <MetricCard
          label="Stock Ageing"
          value={compact(t.ageingValue)}
          caption="Stock held above 90 days"
          icon="calendarClock"
          color="neutral"
          active={statusFilter === "Ageing > 90d"}
          onClick={() => toggleKpiFilter("Ageing > 90d")}
        />
        <MetricCard
          label="Dead Stock"
          value={compact(deadStockTotalValue)}
          caption={`${num(state.nonMovingItems.length)} non-moving items`}
          icon="boxX"
          color="neutral"
          active={statusFilter === "Dead stock (180+d)"}
          onClick={() => toggleKpiFilter("Dead stock (180+d)")}
        />
        <MetricCard
          label="Reusable Stock"
          value={reusableLabel}
          caption="Available for other projects"
          icon="recycle"
          color="green"
          active={statusFilter === "Reusable"}
          onClick={() => toggleKpiFilter("Reusable")}
        />
        <MetricCard
          label="Stock Utilisation"
          value={`${t.utilisationPct}%`}
          caption="Consumed versus available stock"
          icon="trendingUp"
          color="neutral"
        />
        <MetricCard
          label="Pending Project Stock"
          value={compact(t.pendingProjectValue)}
          caption="Allocated but not consumed"
          icon="briefcase"
          color="neutral"
        />
        <MetricCard
          label="Reorder Suggestions"
          value={`${num(t.reorderCount)} ${t.reorderCount === 1 ? "Item" : "Items"}`}
          caption="Items requiring procurement"
          icon="cart"
          color="neutral"
          active={statusFilter === "Reorder"}
          onClick={() => toggleKpiFilter("Reorder")}
        />
      </div>

      <section className="panel table-panel">
        <div className="panel-head">
          <div>
            <h2>{isDeadStockView ? "Dead Stock items (from Excel)" : "Stock levels & safety limits"}</h2>
            <p>
              {isDeadStockView
                ? "Uploaded non-moving inventory records with Item Code/MLFB, ageing duration, price, and rack location."
                : "Compare on-hand quantities, allocations, future demand min/max and reusable surplus."}
            </p>
          </div>
          <div className="actions">
            {isDeadStockView && (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.csv"
                  style={{ display: "none" }}
                  onChange={handleDeadStockUpload}
                />
                <button
                  type="button"
                  className="btn small"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Icon name="upload" /> Upload Excel
                </button>
              </>
            )}
            {statusFilter !== "All statuses" && (
              <button
                type="button"
                className="btn secondary small"
                onClick={() => setStatusFilter("All statuses")}
              >
                <Icon name="x" /> Clear filter: {statusFilter}
              </button>
            )}
            <button type="button" className="btn secondary small" onClick={handleExport}>
              <Icon name="download" /> Export CSV
            </button>
          </div>
        </div>

        <div className="table-toolbar">
          <label className="search">
            <Icon name="search" />
            <input
              placeholder={
                isDeadStockView
                  ? "Search description, Item Code/MLFB, rack, non-moving from..."
                  : "Search item, Item Code or description"
              }
              aria-label="Search item"
              value={query}
              onChange={e => setQuery(e.target.value)}
            />
          </label>
          {isDeadStockView ? (
            <select aria-label="Rack" value={rackFilter} onChange={e => setRackFilter(e.target.value)}>
              <option value="All racks">All racks</option>
              {rackOptions.map(rk => (
                <option key={rk} value={rk}>
                  {rk}
                </option>
              ))}
            </select>
          ) : (
            <select aria-label="Store" value={storeFilter} onChange={e => setStoreFilter(e.target.value)}>
              {["All stores", ...STORES].map(s => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          )}
          <select aria-label="Status" value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
            {[
              "All statuses",
              "Healthy",
              "Low stock",
              "Excess",
              "Limits unset",
              "Review required",
              "Ageing > 90d",
              "Dead stock (180+d)",
              "Reusable",
              "Reorder"
            ].map(s => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <div className="view-toggle" role="group" aria-label="Display mode">
            <button
              type="button"
              className={viewMode === "table" ? "active" : ""}
              onClick={() => setViewMode("table")}
            >
              <Icon name="list" /> Table
            </button>
            <button
              type="button"
              className={viewMode === "cards" ? "active" : ""}
              onClick={() => setViewMode("cards")}
            >
              <Icon name="cards" /> Cards
            </button>
          </div>
        </div>

        {isDeadStockView ? (
          viewMode === "table" ? (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>S.no</th>
                    <th>Description</th>
                    <th>Item Code/MLFB</th>
                    <th>Stock On Hand</th>
                    <th>Price</th>
                    <th>Non-moving from</th>
                    <th>RACK</th>
                    <th>Rack</th>
                    <th>Open Qty</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredDeadStock.length ? (
                    filteredDeadStock.map(x => (
                      <tr key={x.id}>
                        <td>{x.sNo}</td>
                        <td>
                          <div className="item-name">{x.description || "—"}</div>
                        </td>
                        <td className="mono">{x.itemCode || "—"}</td>
                        <td>
                          <strong>{x.rackGroup === "#N/A" ? "#N/A" : num(x.stockOnHand)}</strong>
                        </td>
                        <td>{x.rackGroup === "#N/A" ? "#N/A" : money(x.price)}</td>
                        <td>
                          <span className="pill orange">{x.nonMovingFrom || "—"}</span>
                        </td>
                        <td>{x.rackGroup || "—"}</td>
                        <td>{x.rack || "—"}</td>
                        <td>{x.openQty > 0 ? num(x.openQty) : "—"}</td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={9} className="empty">
                        No matching dead stock records.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          ) : filteredDeadStock.length ? (
            <div className="cards-grid">
              {filteredDeadStock.map(x => (
                <article className="item-card" key={x.id}>
                  <div className="item-card-top">
                    <span className="item-card-id">S.no {x.sNo}</span>
                    <span className="pill orange">{x.nonMovingFrom || "Non-moving"}</span>
                  </div>
                  <h3 style={{ fontSize: 13 }}>{x.description}</h3>
                  <div className="bom-code-row">
                    <span className="bom-code-chip">{x.itemCode || "—"}</span>
                    <span className="pill gray">
                      {x.rackGroup || "—"} {x.rack ? `/ ${x.rack}` : ""}
                    </span>
                  </div>
                  <div className="item-card-stats">
                    <div>
                      <small>Stock On Hand</small>
                      <strong>{x.rackGroup === "#N/A" ? "#N/A" : num(x.stockOnHand)}</strong>
                    </div>
                    <div>
                      <small>Price</small>
                      <strong>{x.rackGroup === "#N/A" ? "#N/A" : money(x.price)}</strong>
                    </div>
                    <div>
                      <small>Open Qty</small>
                      <strong>{x.openQty > 0 ? num(x.openQty) : "—"}</strong>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="empty">
              <h3>No matching dead stock records</h3>
            </div>
          )
        ) : viewMode === "table" ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Item / InventorySync ID</th>
                  <th>Item Code</th>
                  <th>Store</th>
                  <th>On hand</th>
                  <th>Unit price</th>
                  <th>Allocated</th>
                  <th>Min / Max</th>
                  <th>Future Min Qty ({forecastHorizon}d)</th>
                  <th>Future Max Qty ({forecastHorizon}d)</th>
                  <th>Reorder qty</th>
                  <th>Reusable</th>
                  <th>Stock value</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {filtered.length ? (
                  filtered.map(i => {
                    const st = itemStatus(i);
                    const isDup = dup(i, state.items);
                    const plan = i.sourceType === "Actual stock" ? stockPlan(i, state, forecastHorizon) : null;
                    const reusable = freeQty(i, state.items, state.requests);
                    const reorderQty =
                      i.min != null && i.max != null && i.qty < i.min
                        ? num(Math.max(0, i.max - i.qty))
                        : "—";
                    return (
                      <tr key={i.id}>
                        <td>
                          <div className="item-name">{i.name}</div>
                          <div className="item-code">{i.id}</div>
                        </td>
                        <td>
                          <div className="mono">{i.model}</div>
                          {isDup && <div className="code-conflict">Duplicate Item Code · verify</div>}
                        </td>
                        <td>{i.store}</td>
                        <td>
                          {num(i.qty)} {i.unit}
                        </td>
                        <td>{money(i.price)}</td>
                        <td>{num(i.allocated)}</td>
                        <td>
                          {String(i.min ?? "—")} / {String(i.max ?? "—")}
                        </td>
                        <td>
                          {plan ? (
                            plan.planMin == null ? (
                              "—"
                            ) : (
                              <>
                                {num(plan.planMin)} {i.unit}
                                {plan.demand > 0 && <div className="item-code">+{num(plan.demand)} demand</div>}
                              </>
                            )
                          ) : (
                            <span className="subtle">—</span>
                          )}
                        </td>
                        <td>
                          {plan ? (
                            plan.planMax == null ? (
                              "—"
                            ) : (
                              <>
                                {num(plan.planMax)} {i.unit}
                                {plan.demand > 0 && <div className="item-code">+{num(plan.demand)} demand</div>}
                              </>
                            )
                          ) : (
                            <span className="subtle">—</span>
                          )}
                        </td>
                        <td>{reorderQty}</td>
                        <td>{num(reusable)}</td>
                        <td>{money(i.qty * i.price)}</td>
                        <td>
                          <span className={`pill ${st[1]}`}>{st[0]}</span>
                          {i.demoLimits && <div className="item-code">Demo limits</div>}
                        </td>
                        <td>
                          <button type="button" className="text-button" onClick={() => setEditItem(i)}>
                            Update
                          </button>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={14} className="empty">
                      No matching records.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        ) : filtered.length ? (
          <div className="cards-grid">
            {filtered.map(i => {
              const st = itemStatus(i);
              const reusable = freeQty(i, state.items, state.requests);
              return (
                <article className="item-card" key={i.id}>
                  <div className="item-card-top">
                    <span className="item-card-id">
                      {i.id} · {i.store}
                    </span>
                    <span className={`pill ${st[1]}`}>{st[0]}</span>
                  </div>
                  <h3>{i.name}</h3>
                  <div className="bom-code-row">
                    <span className="bom-code-chip">{i.model}</span>
                    {i.demoLimits && <span className="pill gray">Demo limits</span>}
                  </div>
                  <div className="item-card-stats">
                    <div>
                      <small>On hand</small>
                      <strong>
                        {num(i.qty)} {i.unit}
                      </strong>
                    </div>
                    <div>
                      <small>Reusable</small>
                      <strong>
                        {num(reusable)} {i.unit}
                      </strong>
                    </div>
                    <div>
                      <small>Min / Max</small>
                      <strong>
                        {String(i.min ?? "—")} / {String(i.max ?? "—")}
                      </strong>
                    </div>
                  </div>
                  <div className="item-card-foot">
                    <span className="subtle">
                      Value: {compact(i.qty * i.price)}
                      {i.sourceType === "Actual stock" ? ` · ${itemAgeDays(i, state.ledger)}d held` : ""}
                    </span>
                    <button type="button" className="btn secondary small" onClick={() => setEditItem(i)}>
                      Update limits
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="empty">
            <h3>No matching records</h3>
          </div>
        )}

        <div className="panel-foot">
          <span>
            {isDeadStockView
              ? `${filteredDeadStock.length} of ${state.nonMovingItems.length} dead stock records`
              : `${filtered.length} of ${state.items.length} item records`}
          </span>
        </div>
      </section>

      <ItemFormModal open={!!editItem} item={editItem} stockOnly onClose={() => setEditItem(null)} />

      <Modal open={demoLimitsOpen} title="Configure illustrative stock limits" onClose={() => setDemoLimitsOpen(false)}>
        <p>
          Original workbooks do not specify min/max values. Apply a small clearly labelled set of example limits to
          demonstrate healthy, low, and excess stock alerts. Existing configured limits are preserved.
        </p>
        <div className="form-actions">
          <button type="button" className="btn secondary" onClick={() => setDemoLimitsOpen(false)}>
            Cancel
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              const count = applyDemoLimits();
              setDemoLimitsOpen(false);
              showToast(`${count} illustrative min/max settings applied. Reset to restore original limits.`);
            }}
          >
            Apply example limits
          </button>
        </div>
      </Modal>
    </>
  );
}

export default function StockControlPage() {
  return (
    <Suspense fallback={<div className="panel-body">Loading Stock Control…</div>}>
      <StockControlContent />
    </Suspense>
  );
}
