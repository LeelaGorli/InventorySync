"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/Icons";
import { MetricCard } from "@/components/MetricCard";
import { useInventory } from "@/context/InventoryContext";
import { compact, money, norm, num } from "@/lib/format";
import type { ParsedBOMRecord } from "@/types/inventory";

export interface ExtractedDrawerRow extends ParsedBOMRecord {
  _rowId: string;
}

interface BomUploadDrawerProps {
  open: boolean;
  fileNames: string[];
  initialRows: ParsedBOMRecord[];
  targetProjectCode?: string;
  onClose: () => void;
  onConfirmed?: (summary: {
    importedCount: number;
    deductedUnits: number;
    updatedItemCount: number;
    purchaseRequestCount: number;
    purchaseProject: string;
  }) => void;
}

export function BomUploadDrawer({
  open,
  fileNames,
  initialRows,
  targetProjectCode,
  onClose,
  onConfirmed
}: BomUploadDrawerProps) {
  const router = useRouter();
  const { state, confirmBomWithStockDeduction, showToast } = useInventory();
  const [rows, setRows] = useState<ExtractedDrawerRow[]>([]);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [viewMode, setViewMode] = useState<"table" | "cards">("table");
  const [projectOverride, setProjectOverride] = useState(targetProjectCode || "");

  useEffect(() => {
    if (!open) return;
    setRows(initialRows.map((r, i) => ({ ...r, _rowId: `${i}-${r.model || r.name}` })));
    setQuery("");
    setStatusFilter("All");
    setProjectOverride(targetProjectCode || "");
  }, [open, initialRows, targetProjectCode]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const enriched = useMemo(() => {
    return rows.map(r => {
      const matchedItems = r.model
        ? state.items
            .filter(
              i =>
                norm(i.model) === norm(r.model) &&
                i.unit === r.unit &&
                (!i.make || !r.make || norm(i.make) === norm(r.make))
            )
            .sort((a, b) => Number(a.sourceType !== "Actual stock") - Number(b.sourceType !== "Actual stock"))
        : [];
      const availableInMaster = matchedItems.reduce((sum, i) => sum + Math.max(0, i.qty), 0);
      const stores = [...new Set(matchedItems.map(i => i.store))].join(", ");
      const deductQty = Math.min(availableInMaster, r.qty);
      let statusLabel: "Available" | "Partial Stock" | "Not Available" = "Not Available";
      let statusColor: "green" | "orange" | "red" = "red";
      if (!r.model) {
        statusLabel = "Not Available";
        statusColor = "red";
      } else if (availableInMaster >= r.qty && r.qty > 0) {
        statusLabel = "Available";
        statusColor = "green";
      } else if (availableInMaster > 0) {
        statusLabel = "Partial Stock";
        statusColor = "orange";
      }
      return {
        row: r,
        matchedItems,
        availableInMaster,
        stores,
        deductQty,
        statusLabel,
        statusColor
      };
    });
  }, [rows, state.items]);

  const stats = useMemo(() => {
    const avail = enriched.filter(x => x.statusLabel === "Available").length;
    const partial = enriched.filter(x => x.statusLabel === "Partial Stock").length;
    const notAvail = enriched.filter(x => x.statusLabel === "Not Available").length;
    const totalDeduct = enriched.reduce((n, x) => n + x.deductQty, 0);
    const knownVal = enriched.reduce((n, x) => n + (x.row.lineValue ?? 0), 0);
    return { total: enriched.length, avail, partial, notAvail, totalDeduct, knownVal };
  }, [enriched]);

  const visible = useMemo(() => {
    return enriched.filter(x => {
      if (statusFilter !== "All" && x.statusLabel !== statusFilter) return false;
      if (
        query &&
        ![x.row.name, x.row.description, x.row.model, x.row.make, x.row.project, x.row.panel].some(v =>
          String(v || "").toLowerCase().includes(query.toLowerCase())
        )
      ) {
        return false;
      }
      return true;
    });
  }, [enriched, statusFilter, query]);

  const handleDeleteRow = (rowId: string) => {
    setRows(prev => prev.filter(r => r._rowId !== rowId));
  };

  const handleQtyChange = (rowId: string, val: string) => {
    const n = Number(val);
    if (!Number.isFinite(n) || n < 0) return;
    setRows(prev =>
      prev.map(r => {
        if (r._rowId !== rowId) return r;
        const lineValue = r.unitPrice != null ? r.unitPrice * n : r.lineValue;
        return { ...r, qty: n, lineValue };
      })
    );
  };

  const handleConfirm = () => {
    const validRows = rows.filter(r => r.qty > 0);
    if (!validRows.length) {
      showToast("No rows with positive quantity to confirm.");
      return;
    }
    const label = fileNames.join(", ") || "BOM upload";
    const result = confirmBomWithStockDeduction(
      validRows,
      label,
      projectOverride.trim() || undefined
    );
    if (result.purchaseRequestCount > 0) {
      showToast(
        `Confirmed ${result.importedCount} BOM item(s). ${result.purchaseRequestCount} unavailable item(s) sent to Purchase team.`
      );
      onConfirmed?.(result);
      onClose();
      const targetProj = result.purchaseProject || projectOverride.trim() || targetProjectCode || "";
      router.push(
        targetProj
          ? `/purchase-requests?project=${encodeURIComponent(targetProj)}`
          : "/purchase-requests"
      );
      return;
    }
    showToast(
      `Confirmed ${result.importedCount} BOM item(s). Reduced ${num(result.deductedUnits)} unit(s) across ${result.updatedItemCount} Item Master record(s).`
    );
    onConfirmed?.(result);
    onClose();
  };

  if (!open) return null;

  return (
    <div
      className="drawer-backdrop"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="side-drawer" role="dialog" aria-modal="true" aria-labelledby="drawerTitle">
        <div className="drawer-header">
          <div>
            <h2 id="drawerTitle">BOM Workbook Extraction & Item Store Check</h2>
            <p>
              Source: {fileNames.join(", ")} · Review extracted rows, check Item Master stock availability, delete
              unwanted rows, and confirm to update stock.
            </p>
          </div>
          <button type="button" className="icon-btn" aria-label="Close drawer" onClick={onClose}>
            <Icon name="x" />
          </button>
        </div>

        <div className="drawer-body">
          <div className="metric-grid three" style={{ marginBottom: 16 }}>
            <MetricCard
              label="Extracted BOM Items"
              value={num(stats.total)}
              caption="Rows ready for confirmation"
              icon="file"
              color="blue"
            />
            <MetricCard
              label="Available in Store"
              value={num(stats.avail)}
              caption="Full required qty in Item Master"
              icon="check"
              color="green"
            />
            <MetricCard
              label="Partial Stock"
              value={num(stats.partial)}
              caption="Partially available in Item Master"
              icon="alert"
              color="orange"
            />
            <MetricCard
              label="Not Available"
              value={num(stats.notAvail)}
              caption="Missing code or zero stock"
              icon="boxX"
              color="red"
            />
            <MetricCard
              label="Stock to Deduct"
              value={num(stats.totalDeduct)}
              caption="Units reduced from Item Master on confirm"
              icon="transfer"
            />
            <MetricCard
              label="Known BOM Value"
              value={compact(stats.knownVal)}
              caption="From priced rows"
              icon="wallet"
              color="neutral"
            />
          </div>

          <div className="form-grid" style={{ marginBottom: 12 }}>
            <div className="field">
              <label htmlFor="drawer-proj">Target Project Code (optional override)</label>
              <input
                id="drawer-proj"
                placeholder="Keep project from Excel or override (e.g. NXA-26-850)"
                value={projectOverride}
                onChange={e => setProjectOverride(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Stock Deduction Rule</label>
              <div className="import-mode">
                <span className="pill green">Auto-deduct matched Item Master qty</span>
                <small>Updates On Hand & Movement History</small>
              </div>
            </div>
          </div>

          <div className="bom-preview-toolbar">
            <label className="search">
              <Icon name="search" />
              <input
                placeholder="Search extracted item, Item Code, panel..."
                value={query}
                onChange={e => setQuery(e.target.value)}
              />
            </label>
            <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
              {["All", "Available", "Partial Stock", "Not Available"].map(s => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <div className="view-toggle" role="group" aria-label="View mode">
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
            <div className="table-wrap" style={{ border: "1px solid var(--line)", borderRadius: 10 }}>
              <table>
                <thead>
                  <tr>
                    <th>Item / Description</th>
                    <th>Item Code</th>
                    <th>Project / Panel</th>
                    <th>Available in Store</th>
                    <th>Required Qty</th>
                    <th>Will Deduct</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.length ? (
                    visible.map(({ row, availableInMaster, stores, deductQty, statusLabel, statusColor }) => (
                      <tr key={row._rowId}>
                        <td>
                          <div className="item-name">{row.name}</div>
                          <div className="item-code">{row.make || "—"}</div>
                        </td>
                        <td>
                          <span className="mono">{row.model || "No code"}</span>
                        </td>
                        <td>
                          {projectOverride.trim() || row.project}
                          <div className="item-code">{row.panel}</div>
                        </td>
                        <td>
                          <strong>
                            {num(availableInMaster)} {row.unit}
                          </strong>
                          {stores && <div className="item-code">{stores}</div>}
                        </td>
                        <td>
                          <input
                            type="number"
                            min="0"
                            step="any"
                            className="qty-inline-input"
                            value={row.qty}
                            onChange={e => handleQtyChange(row._rowId, e.target.value)}
                          />{" "}
                          <span className="subtle">{row.unit}</span>
                        </td>
                        <td>
                          <strong>
                            {num(deductQty)} {row.unit}
                          </strong>
                        </td>
                        <td>
                          <span className={`pill ${statusColor}`}>{statusLabel}</span>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="btn-icon-danger"
                            onClick={() => handleDeleteRow(row._rowId)}
                            title="Delete extracted row"
                          >
                            <Icon name="trash" /> Delete
                          </button>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={8} className="empty">
                        No extracted BOM rows remaining.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="bom-cards-container">
              {visible.length ? (
                visible.map(({ row, availableInMaster, stores, deductQty, statusLabel, statusColor }) => (
                  <article className="bom-item-card" key={row._rowId}>
                    <div className="item-card-top">
                      <span className={`pill ${statusColor}`}>{statusLabel}</span>
                      <button
                        type="button"
                        className="btn-icon-danger"
                        onClick={() => handleDeleteRow(row._rowId)}
                      >
                        <Icon name="trash" /> Delete
                      </button>
                    </div>
                    <h4>{row.name}</h4>
                    <div className="bom-item-sub">
                      {projectOverride.trim() || row.project} · {row.panel}
                      {row.make ? ` · ${row.make}` : ""}
                    </div>
                    <div className="bom-code-row">
                      {row.model ? (
                        <span className="bom-code-chip">{row.model}</span>
                      ) : (
                        <span className="pill orange">Item Code missing</span>
                      )}
                      {stores && <span className="pill gray">{stores}</span>}
                    </div>
                    <div className="item-card-stats">
                      <div>
                        <small>In Item Store</small>
                        <strong>
                          {num(availableInMaster)} {row.unit}
                        </strong>
                      </div>
                      <div>
                        <small>Required Qty</small>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          className="qty-inline-input"
                          value={row.qty}
                          onChange={e => handleQtyChange(row._rowId, e.target.value)}
                        />
                      </div>
                      <div>
                        <small>Unit Price</small>
                        <strong>{money(row.unitPrice)}</strong>
                      </div>
                    </div>
                    <div className="bom-match-bar">
                      <span>
                        Deduct on confirm:{" "}
                        <strong>
                          {num(deductQty)} {row.unit}
                        </strong>
                      </span>
                      <span>
                        Shortfall:{" "}
                        <strong>
                          {num(Math.max(0, row.qty - deductQty))} {row.unit}
                        </strong>
                      </span>
                    </div>
                  </article>
                ))
              ) : (
                <div className="empty">No extracted BOM rows remaining.</div>
              )}
            </div>
          )}
        </div>

        <div className="drawer-footer">
          <div className="subtle">
            {rows.length} row(s) selected · Confirming will add BOM items, reduce{" "}
            <strong>{num(stats.totalDeduct)}</strong> available unit(s) from Item Master
            {stats.partial + stats.notAvail > 0 ? (
              <>
                , and redirect <strong>{num(stats.partial + stats.notAvail)}</strong> unavailable item(s) to Purchase
              </>
            ) : null}
            .
          </div>
          <div className="actions">
            <button type="button" className="btn secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="button" className="btn" disabled={rows.length === 0} onClick={handleConfirm}>
              <Icon name="check" /> Confirm & Deduct Stock ({rows.length} items)
            </button>
          </div>
        </div>
      </aside>
    </div>
  );
}
