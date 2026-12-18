"use client";

import React, { useState } from "react";
import { Icon } from "@/components/Icons";
import { MetricCard } from "@/components/MetricCard";
import { useInventory } from "@/context/InventoryContext";
import { compact, money, num, previewMatchForRecord } from "@/lib/format";
import type { BatchBOMFileResult, ParsedBOMRecord } from "@/types/inventory";

export function BomItemCard({ record }: { record: ParsedBOMRecord }) {
  const { state } = useInventory();
  const m = previewMatchForRecord(record, state.items, state.requests);

  return (
    <article className="bom-item-card">
      <div className="item-card-top">
        <span className={`pill ${m.color}`}>{m.label}</span>
        <span className="subtle">
          {record.project} · {record.panel}
        </span>
      </div>
      <h4>{record.name || record.description}</h4>
      {record.description && record.description !== record.name && (
        <p className="item-card-desc">{record.description}</p>
      )}
      <div className="bom-code-row">
        {record.model ? (
          <span className="bom-code-chip">{record.model}</span>
        ) : (
          <span className="pill orange">Item Code missing</span>
        )}
        {record.make && <span className="pill gray">{record.make}</span>}
        {record.sourceCode && <span className="bom-code-chip">Src: {record.sourceCode}</span>}
        {record.focusSapCode && <span className="bom-code-chip">SAP: {record.focusSapCode}</span>}
      </div>
      <div className="item-card-stats">
        <div>
          <small>Required qty</small>
          <strong>
            {num(record.qty)} {record.unit}
          </strong>
        </div>
        <div>
          <small>Unit price</small>
          <strong>{money(record.unitPrice)}</strong>
        </div>
        <div>
          <small>Line value</small>
          <strong>{money(record.lineValue)}</strong>
        </div>
      </div>
      <div className="bom-match-bar">
        <span>
          Reusable in stock:{" "}
          <strong>
            {num(m.matchedQty)} {record.unit}
          </strong>
          {m.stores ? ` (${m.stores})` : ""}
        </span>
        <span>
          Gap:{" "}
          <strong>
            {num(m.gap)} {record.unit}
          </strong>
        </span>
      </div>
      <div className="item-code">{record.source}</div>
    </article>
  );
}

interface BomCardsPreviewProps {
  batch: BatchBOMFileResult[];
  onUpdateBatch: (next: BatchBOMFileResult[]) => void;
  onConfirmImport: () => void;
}

export function BomCardsPreview({ batch, onUpdateBatch, onConfirmImport }: BomCardsPreviewProps) {
  const { state } = useInventory();
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [viewMode, setViewMode] = useState<"cards" | "table">("cards");
  const [showAllMap, setShowAllMap] = useState<Record<number, boolean>>({});

  const valid = batch.filter(x => x.preview);
  const allRecords: ParsedBOMRecord[] = valid.flatMap(x => x.preview!.records as ParsedBOMRecord[]);
  const total = allRecords.length;
  const bad = batch.length - valid.length;
  const skippedTotal = valid.reduce((n, x) => n + x.preview!.skipped, 0);

  const matchStats = allRecords.reduce(
    (acc, r) => {
      const m = previewMatchForRecord(r, state.items, state.requests);
      if (m.matchedQty > 0) acc.matched++;
      if (m.gap > 0) acc.gap++;
      if (!r.model || r.unitPrice == null) acc.review++;
      if (r.lineValue != null) acc.knownValue += r.lineValue;
      return acc;
    },
    { matched: 0, gap: 0, review: 0, knownValue: 0 }
  );

  return (
    <div>
      <div className="kpi-section-head">
        <h2>Uploaded BOM summary</h2>
        <span>Read directly from the selected workbook(s) before import</span>
      </div>
      <div className="metric-grid three">
        <MetricCard
          label="Workbooks Read"
          value={`${valid.length} / ${batch.length}`}
          caption={`${skippedTotal} skipped non-item rows`}
          icon="file"
          color="blue"
        />
        <MetricCard
          label="BOM Items Read"
          value={num(total)}
          caption={`${valid.reduce((n, x) => n + x.preview!.matchedSheets.length, 0)} sheet(s) parsed`}
          icon="box"
          color="neutral"
        />
        <MetricCard
          label="Matched in Stock"
          value={num(matchStats.matched)}
          caption="Reusable surplus available"
          icon="recycle"
          color="green"
        />
        <MetricCard
          label="Purchase Gap Items"
          value={num(matchStats.gap)}
          caption="Items requiring procurement"
          icon="cart"
          color="orange"
        />
        <MetricCard
          label="Known BOM Value"
          value={compact(matchStats.knownValue)}
          caption="Sum of priced line values"
          icon="wallet"
          color="neutral"
        />
        <MetricCard
          label="Needs Code / Price"
          value={num(matchStats.review)}
          caption="Missing Item Code or unit price"
          icon="alert"
          color="red"
        />
      </div>

      {batch.map((x, idx) => {
        if (!x.preview) {
          return (
            <div className="bom-file-card" key={`${x.file}-${idx}`}>
              <strong>{x.file}</strong>
              <p className="form-error">{x.error}</p>
            </div>
          );
        }

        const p = x.preview;
        const records = p.records as ParsedBOMRecord[];
        const detectedProjects = [...new Set(records.map(r => r.project))].join(", ");
        const filtered = records.filter(r => {
          const m = previewMatchForRecord(r, state.items, state.requests);
          if (statusFilter === "Matched" && m.matchedQty <= 0) return false;
          if (statusFilter === "Purchase gap" && m.gap <= 0) return false;
          if (statusFilter === "Missing code/price" && r.model && r.unitPrice != null) return false;
          if (
            query &&
            ![r.name, r.description, r.model, r.make, r.project, r.panel, r.sourceCode, r.focusSapCode].some(v =>
              String(v || "").toLowerCase().includes(query.toLowerCase())
            )
          ) {
            return false;
          }
          return true;
        });
        const showAll = !!showAllMap[idx];
        const visible = showAll ? filtered : filtered.slice(0, 24);

        return (
          <div className="bom-file-card" key={`${x.file}-${idx}`}>
            <div className="panel-head">
              <div>
                <h3>{x.file}</h3>
                <p>
                  {num(records.length)} material items read · {num(p.matchedSheets.length)} sheet(s) ·{" "}
                  {num(p.skipped)} skipped
                </p>
              </div>
              <span className="pill green">Ready for review</span>
            </div>

            <div className="form-grid">
              <div className="field">
                <label htmlFor={`bomProjectOverride-${idx}`}>Project override (optional)</label>
                <input
                  id={`bomProjectOverride-${idx}`}
                  value={x.projectOverride}
                  placeholder={`Detected: ${detectedProjects}`}
                  onChange={e => {
                    const copy = [...batch];
                    copy[idx] = { ...copy[idx], projectOverride: e.target.value };
                    onUpdateBatch(copy);
                  }}
                />
              </div>
              <div className="field">
                <label htmlFor={`bomPanelPrefix-${idx}`}>Panel prefix (optional)</label>
                <input
                  id={`bomPanelPrefix-${idx}`}
                  value={x.panelPrefix}
                  placeholder="Use to separate overlapping panel names"
                  onChange={e => {
                    const copy = [...batch];
                    copy[idx] = { ...copy[idx], panelPrefix: e.target.value };
                    onUpdateBatch(copy);
                  }}
                />
              </div>
            </div>

            <p className="subtle">
              Sheets: {p.matchedSheets.join(", ")}
              {p.unmatchedSheets?.length ? ` · Not imported: ${p.unmatchedSheets.join(", ")}` : ""}
              {` · Missing Item Codes: ${num(records.filter(r => !r.model).length)} · Missing price: ${num(
                records.filter(r => r.unitPrice == null).length
              )} · Assumed units: ${num(p.assumedUnits || 0)}`}
            </p>

            <div className="bom-preview-toolbar">
              <label className="search">
                <Icon name="search" />
                <input
                  placeholder="Filter uploaded items..."
                  value={query}
                  onChange={e => setQuery(e.target.value)}
                />
              </label>
              <select
                value={statusFilter}
                aria-label="Filter uploaded BOM items"
                onChange={e => setStatusFilter(e.target.value)}
              >
                {["All", "Matched", "Purchase gap", "Missing code/price"].map(o => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </select>
              <div className="view-toggle" role="group" aria-label="Preview view">
                <button
                  type="button"
                  className={viewMode === "cards" ? "active" : ""}
                  onClick={() => setViewMode("cards")}
                >
                  <Icon name="cards" /> Cards
                </button>
                <button
                  type="button"
                  className={viewMode === "table" ? "active" : ""}
                  onClick={() => setViewMode("table")}
                >
                  <Icon name="list" /> Table
                </button>
              </div>
            </div>

            {viewMode === "cards" ? (
              visible.length ? (
                <div className="bom-cards-container">
                  {visible.map((rec, rIdx) => (
                    <BomItemCard key={`${rec.model}-${rIdx}`} record={rec} />
                  ))}
                </div>
              ) : (
                <div className="empty">
                  <h3>No BOM items match this filter</h3>
                </div>
              )
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Project / panel</th>
                      <th>Description</th>
                      <th>Item Code</th>
                      <th>Make</th>
                      <th>Qty</th>
                      <th>Unit price</th>
                      <th>Line value</th>
                      <th>Stock match</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visible.length ? (
                      visible.map((r, rIdx) => {
                        const m = previewMatchForRecord(r, state.items, state.requests);
                        return (
                          <tr key={rIdx}>
                            <td>
                              {r.project} · {r.panel}
                            </td>
                            <td className="item-name">{r.description}</td>
                            <td className="mono">{r.model || "—"}</td>
                            <td>{r.make || "—"}</td>
                            <td>
                              {num(r.qty)} {r.unit}
                            </td>
                            <td>{money(r.unitPrice)}</td>
                            <td>{money(r.lineValue)}</td>
                            <td>
                              <span className={`pill ${m.color}`}>{m.label}</span>
                            </td>
                          </tr>
                        );
                      })
                    ) : (
                      <tr>
                        <td colSpan={8} className="empty">
                          No BOM items match this filter.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {filtered.length > 24 && (
              <div className="form-actions" style={{ justifyContent: "center", marginTop: 12 }}>
                <button
                  type="button"
                  className="btn secondary small"
                  onClick={() => setShowAllMap(prev => ({ ...prev, [idx]: !prev[idx] }))}
                >
                  {showAll ? "Show fewer items (24)" : `Show all ${num(filtered.length)} read items`}
                </button>
              </div>
            )}
          </div>
        );
      })}

      <p className="inline-note">
        Import replaces BOM lines in the same project/panel; reuse approval history is protected.{" "}
        {bad
          ? "Resolve file errors and preview again before importing."
          : total > 5000
            ? "Maximum 5,000 valid rows per batch. Select fewer files."
            : "Only valid material rows are imported; inspect cards above before confirming."}
      </p>
      <div className="form-actions">
        <button
          type="button"
          className="btn"
          disabled={!!bad || !total || total > 5000}
          onClick={onConfirmImport}
        >
          <Icon name="check" /> Confirm import {num(total)} BOM lines
        </button>
      </div>
    </div>
  );
}
