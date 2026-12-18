"use client";

import React, { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Icon } from "@/components/Icons";
import { ItemFormModal } from "@/components/ItemFormModal";
import { MetricCard } from "@/components/MetricCard";
import { ProposalSummaryPanel } from "@/components/ProposalSummaryPanel";
import { QuickImportModal } from "@/components/QuickImportModal";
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
  stockPlan,
  todayISO
} from "@/lib/format";
import type { InventoryItem } from "@/types/inventory";

function ItemMasterContent() {
  const searchParams = useSearchParams();
  const { state, forecastHorizon, showToast } = useInventory();
  const [query, setQuery] = useState("");
  const [storeFilter, setStoreFilter] = useState("All stores");
  const [statusFilter, setStatusFilter] = useState("All statuses");
  const [sourceFilter, setSourceFilter] = useState<"All" | "Actual stock" | "Quotation stock (demo)">("All");
  const [viewMode, setViewMode] = useState<"table" | "cards">("table");
  const [modalItem, setModalItem] = useState<{ open: boolean; item: InventoryItem | null }>({
    open: false,
    item: null
  });
  const [quickImportOpen, setQuickImportOpen] = useState(false);

  useEffect(() => {
    const s = searchParams.get("store");
    const st = searchParams.get("status");
    const src = searchParams.get("source");
    if (s) setStoreFilter(s);
    if (st) setStatusFilter(st);
    if (src === "Actual stock" || src === "Quotation stock (demo)") setSourceFilter(src);
  }, [searchParams]);

  const t = useMemo(() => computeTotals(state, forecastHorizon), [state, forecastHorizon]);
  const actualCount = state.items.filter(i => i.sourceType === "Actual stock").length;
  const demoCount = state.items.filter(i => i.sourceType === "Quotation stock (demo)").length;

  const filtered = useMemo(() => {
    return state.items.filter(i => {
      if (storeFilter !== "All stores" && i.store !== storeFilter) return false;
      if (sourceFilter !== "All" && i.sourceType !== sourceFilter) return false;
      if (statusFilter !== "All statuses") {
        if (statusFilter === "Review required") {
          if (!dup(i, state.items) && !["Review required", "Damaged"].includes(i.condition)) return false;
        } else if (itemStatus(i)[0] !== statusFilter) {
          return false;
        }
      }
      if (
        query &&
        ![i.name, i.model, i.id, i.description, i.make, i.addedDate].some(v =>
          String(v || "").toLowerCase().includes(query.toLowerCase())
        )
      ) {
        return false;
      }
      return true;
    });
  }, [state.items, storeFilter, sourceFilter, statusFilter, query]);

  const handleExportItems = () => {
    exportCsv(
      "InventorySync_Item_Master.csv",
      [
        "Code",
        "Item",
        "Item Code",
        "Description",
        "Make",
        "Store",
        "Date",
        "Supporting Docs",
        "Project or quote ref",
        "Quantity",
        "Unit",
        "Allocated",
        "Min",
        "Max",
        "Unit price INR",
        "Stock value INR",
        "Condition",
        "Status",
        "Reusable",
        "Source type",
        "Source reference",
        "Delivery",
        `Future Min Qty (${forecastHorizon}d)`,
        `Future Max Qty (${forecastHorizon}d)`
      ],
      filtered.map(x => [
        x.id,
        x.name,
        x.model,
        x.description,
        x.make,
        x.store,
        x.addedDate || "",
        (x.supportingDocs || []).map(d => d.name).join("; "),
        x.project,
        x.qty,
        x.unit,
        x.allocated,
        x.min,
        x.max,
        x.price,
        x.qty * x.price,
        x.condition,
        itemStatus(x)[0],
        freeQty(x, state.items, state.requests),
        x.sourceType,
        x.source,
        x.delivery,
        x.sourceType === "Actual stock" ? stockPlan(x, state, forecastHorizon).planMin : null,
        x.sourceType === "Actual stock" ? stockPlan(x, state, forecastHorizon).planMax : null
      ])
    );
    showToast("CSV exported.");
  };

  const handleDownloadTemplate = () => {
    exportCsv(
      "InventorySync_Item_Import_Template.csv",
      ["Item Name", "Item Code / SKU", "Description", "Make", "Store", "Unit", "Purchase Rate", "Minimum Stock", "Maximum Stock", "Date"],
      [
        ["Example 24V relay", "DEMO-RELAY-24V", "24 V DC control relay", "Example make", "Siemens Store", "pcs", 250, 2, 20, todayISO()],
        ["Example Ethernet cable", "DEMO-CABLE-001", "Industrial Ethernet cable", "Example make", "Workshop Warehouse", "m", 80, 10, 100, todayISO()]
      ]
    );
    showToast("CSV template downloaded.");
  };

  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Item master</h1>
          <p>InventorySync IDs, source item codes, dates, supporting documents, actual & demo stock.</p>
        </div>
        <div className="actions">
          <button type="button" className="btn" onClick={() => setModalItem({ open: true, item: null })}>
            <Icon name="plus" /> Add item
          </button>
        </div>
      </div>

      <div className="metric-grid">
        <MetricCard
          label="Total catalog items"
          value={num(state.items.length)}
          caption={`${actualCount} physical · ${demoCount} quotation demo`}
          icon="box"
          active={sourceFilter === "All" && statusFilter === "All statuses" && storeFilter === "All stores"}
          onClick={() => {
            setSourceFilter("All");
            setStatusFilter("All statuses");
            setStoreFilter("All stores");
          }}
        />
        <MetricCard
          label="Physical warehouse stock"
          value={compact(t.actual)}
          caption={`${num(actualCount)} records · ${num(t.actualQty)} pcs`}
          icon="wallet"
          color="green"
          active={sourceFilter === "Actual stock"}
          onClick={() =>
            setSourceFilter(prev => (prev === "Actual stock" ? "All" : "Actual stock"))
          }
        />
        <MetricCard
          label="Quotation demo stock"
          value={compact(t.demo)}
          caption={`${num(demoCount)} records · assumed demo stock`}
          icon="layers"
          color="blue"
          active={sourceFilter === "Quotation stock (demo)"}
          onClick={() =>
            setSourceFilter(prev =>
              prev === "Quotation stock (demo)" ? "All" : "Quotation stock (demo)"
            )
          }
        />
        <MetricCard
          label="Needs review / conflicts"
          value={num(t.conflicts)}
          caption="Duplicate codes or condition check"
          icon="alert"
          color="orange"
          active={statusFilter === "Review required"}
          onClick={() =>
            setStatusFilter(prev => (prev === "Review required" ? "All statuses" : "Review required"))
          }
        />
      </div>

      <div className="data-note">
        <Icon name="info" />
        <div>
          Initially loaded 25 actual inventory records and 14 quotation records. Duplicate model CF4U 6V-60V and the ET
          200SP model/specification conflict are flagged for review; original descriptions and source references are
          preserved.
        </div>
      </div>

      <ProposalSummaryPanel />

      <section className="panel table-panel">
        <div className="panel-head">
          <div>
            <h2>Item master catalog</h2>
            <p>Manage standard item definitions, upload supporting documents, import spreadsheets, or export CSV.</p>
          </div>
          <div className="actions">
            <button type="button" className="btn secondary small" onClick={handleDownloadTemplate}>
              <Icon name="download" /> Download template
            </button>
            <button type="button" className="btn secondary small" onClick={() => setQuickImportOpen(true)}>
              <Icon name="upload" /> Import items
            </button>
            <button type="button" className="btn secondary small" onClick={handleExportItems}>
              <Icon name="download" /> Export CSV
            </button>
            <button
              type="button"
              className="btn small"
              onClick={() => setModalItem({ open: true, item: null })}
            >
              <Icon name="plus" /> Add item
            </button>
          </div>
        </div>

        <div className="table-toolbar">
          <label className="search">
            <Icon name="search" />
            <input
              placeholder="Search item, Item Code, date or description"
              aria-label="Search item"
              value={query}
              onChange={e => setQuery(e.target.value)}
            />
          </label>
          <select aria-label="Store" value={storeFilter} onChange={e => setStoreFilter(e.target.value)}>
            {["All stores", ...STORES].map(s => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <select aria-label="Status" value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
            {["All statuses", "Healthy", "Low stock", "Excess", "Limits unset", "Review required"].map(s => (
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

        {viewMode === "table" ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Item / InventorySync ID</th>
                  <th>Item Code / model</th>
                  <th>Make</th>
                  <th>Store</th>
                  <th>Date</th>
                  <th>Docs</th>
                  <th>On hand</th>
                  <th>Unit price</th>
                  <th>Source</th>
                  <th>Condition</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {filtered.length ? (
                  filtered.map(i => {
                    const isDup = dup(i, state.items);
                    const needsReview = isDup || ["Review required", "Damaged"].includes(i.condition);
                    const docCount = i.supportingDocs?.length || 0;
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
                        <td>{i.make || "—"}</td>
                        <td>{i.store}</td>
                        <td>{i.addedDate || "2026-12-17"}</td>
                        <td>
                          {docCount > 0 ? (
                            <span className="pill blue">{docCount} file{docCount === 1 ? "" : "s"}</span>
                          ) : (
                            <span className="subtle">—</span>
                          )}
                        </td>
                        <td>
                          {num(i.qty)} {i.unit}
                        </td>
                        <td>{money(i.price)}</td>
                        <td>
                          {i.sourceType === "Actual stock" ? (
                            <span className="pill green">Physical</span>
                          ) : (
                            <span className="pill orange">Demo quote</span>
                          )}
                        </td>
                        <td>
                          {needsReview ? (
                            <span className="pill orange">Review required</span>
                          ) : (
                            <span className="pill gray">{i.condition}</span>
                          )}
                        </td>
                        <td>
                          <button
                            type="button"
                            className="text-button"
                            onClick={() => setModalItem({ open: true, item: i })}
                          >
                            View / edit
                          </button>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={11} className="empty">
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
              const isActual = i.sourceType === "Actual stock";
              const flagged = dup(i, state.items) || ["Review required", "Damaged"].includes(i.condition);
              const docCount = i.supportingDocs?.length || 0;
              return (
                <article className="item-card" key={i.id}>
                  <div className="item-card-top">
                    <span className="item-card-id">
                      {i.id} · {i.store}
                    </span>
                    {isActual ? (
                      <span className="pill green">Physical</span>
                    ) : (
                      <span className="pill orange">Demo quote</span>
                    )}
                  </div>
                  <h3>{i.name}</h3>
                  <p className="item-card-desc">{i.description || "No specification recorded."}</p>
                  <div className="bom-code-row">
                    <span className="bom-code-chip">{i.model}</span>
                    {i.make && <span className="pill gray">{i.make}</span>}
                    {docCount > 0 && <span className="pill blue">{docCount} doc{docCount === 1 ? "" : "s"}</span>}
                    {flagged && <span className="pill orange">Review required</span>}
                  </div>
                  <div className="item-card-stats">
                    <div>
                      <small>On hand</small>
                      <strong>
                        {num(i.qty)} {i.unit}
                      </strong>
                    </div>
                    <div>
                      <small>Unit price</small>
                      <strong>{money(i.price)}</strong>
                    </div>
                    <div>
                      <small>Date</small>
                      <strong>{i.addedDate || "2026-12-17"}</strong>
                    </div>
                  </div>
                  <div className="item-card-foot">
                    <span className="subtle">
                      {i.condition}
                      {isActual ? ` · ${itemAgeDays(i, state.ledger)}d held` : ""}
                    </span>
                    <button
                      type="button"
                      className="btn secondary small"
                      onClick={() => setModalItem({ open: true, item: i })}
                    >
                      View / edit
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="empty">
            <h3>No matching item records</h3>
            <p>Adjust your search or filters, or import new items.</p>
          </div>
        )}

        <div className="panel-foot">
          <span>
            {filtered.length} of {state.items.length} item records
          </span>
          <div className="actions">
            <button type="button" className="btn secondary small" onClick={() => setQuickImportOpen(true)}>
              <Icon name="upload" /> Import items (CSV / Excel)
            </button>
            <button type="button" className="btn secondary small" onClick={handleExportItems}>
              <Icon name="download" /> Export items CSV
            </button>
          </div>
        </div>
      </section>

      <ItemFormModal
        open={modalItem.open}
        item={modalItem.item}
        onClose={() => setModalItem({ open: false, item: null })}
      />
      <QuickImportModal open={quickImportOpen} onClose={() => setQuickImportOpen(false)} />
    </>
  );
}

export default function ItemMasterPage() {
  return (
    <Suspense fallback={<div className="panel-body">Loading Item Master…</div>}>
      <ItemMasterContent />
    </Suspense>
  );
}
