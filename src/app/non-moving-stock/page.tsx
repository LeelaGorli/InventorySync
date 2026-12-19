"use client";

import React, { useMemo, useRef, useState } from "react";
import { Icon } from "@/components/Icons";
import { MetricCard } from "@/components/MetricCard";
import { Modal } from "@/components/Modal";
import { useInventory } from "@/context/InventoryContext";
import { exportCsv } from "@/lib/csv";
import { compact, money, num } from "@/lib/format";
import {
  type NonMovingParseResult,
  parseNonMovingStock,
  readCSVSheets,
  readXlsx
} from "@/lib/xlsxParser";

const TEMPLATE_HEADERS = [
  "S.no",
  "Description",
  "Item Code/MLFB",
  "Stock On Hand",
  "Price",
  "Non-moving from",
  "RACK",
  "Rack",
  "Open Qty"
];

export default function NonMovingStockPage() {
  const {
    state,
    importNonMovingItems,
    deleteNonMovingItem,
    clearNonMovingItems,
    showToast
  } = useInventory();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState("");
  const [rackFilter, setRackFilter] = useState("All racks");

  const [preview, setPreview] = useState<NonMovingParseResult | null>(null);
  const [previewFileName, setPreviewFileName] = useState("");
  const [replaceExisting, setReplaceExisting] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [busy, setBusy] = useState(false);

  const [clearModalOpen, setClearModalOpen] = useState(false);

  const rackOptions = useMemo(() => {
    const vals = state.nonMovingItems
      .map(i => i.rackGroup || i.rack)
      .filter(Boolean);
    return [...new Set(vals)].sort();
  }, [state.nonMovingItems]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return state.nonMovingItems.filter(item => {
      if (rackFilter !== "All racks" && item.rackGroup !== rackFilter && item.rack !== rackFilter) {
        return false;
      }
      if (
        q &&
        ![
          item.sNo,
          item.description,
          item.itemCode,
          item.nonMovingFrom,
          item.rackGroup,
          item.rack
        ].some(v => String(v || "").toLowerCase().includes(q))
      ) {
        return false;
      }
      return true;
    });
  }, [state.nonMovingItems, query, rackFilter]);

  const stats = useMemo(() => {
    const all = state.nonMovingItems;
    return {
      count: all.length,
      totalOnHand: all.reduce((n, i) => n + (Number(i.stockOnHand) || 0), 0),
      totalOpenQty: all.reduce((n, i) => n + (Number(i.openQty) || 0), 0),
      totalValue: all.reduce((n, i) => n + (Number(i.stockOnHand) || 0) * (Number(i.price) || 0), 0)
    };
  }, [state.nonMovingItems]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setUploadError("");
    setPreview(null);
    setBusy(true);
    try {
      if (file.size > 20 * 1024 * 1024) {
        throw Error("File exceeds 20 MB limit.");
      }
      const sheets = /\.csv$/i.test(file.name)
        ? readCSVSheets(await file.text(), "Non-Moving Stock")
        : /\.xlsx$/i.test(file.name)
          ? await readXlsx(file)
          : null;
      if (!sheets) {
        throw Error("Please upload a valid .xlsx or .csv file.");
      }
      const parsed = parseNonMovingStock(sheets, file.name);
      setPreview(parsed);
      setPreviewFileName(file.name);
      showToast(`Read ${num(parsed.records.length)} item(s) from ${file.name}. Review and confirm import.`);
    } catch (err: any) {
      setUploadError(err?.message || "Could not read uploaded file.");
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmImport = () => {
    if (!preview) return;
    try {
      const count = importNonMovingItems(preview.records, replaceExisting);
      showToast(
        replaceExisting
          ? `Replaced list with ${num(count)} non-moving stock item(s).`
          : `Imported ${num(count)} non-moving stock item(s).`
      );
      setPreview(null);
      setPreviewFileName("");
      setReplaceExisting(false);
    } catch (err: any) {
      setUploadError(err?.message || "Import failed.");
    }
  };

  const handleDownloadTemplate = () => {
    exportCsv("InventorySync_Non_Moving_Stock_Template.csv", TEMPLATE_HEADERS, [
      ["1", "SIMATIC S7-1200 CPU 1214C", "6ES7214-1AG40-0XB0", 4, 28500, "2024-06-15", "A", "A-04", 4],
      ["2", "SITOP PSU100L 24V/10A", "6EP1334-1LB00", 2, 13811, "2025-01-10", "B", "B-12", 2]
    ]);
    showToast("Template CSV downloaded.");
  };

  const handleExportCsv = () => {
    exportCsv(
      "InventorySync_Non_Moving_Stock.csv",
      TEMPLATE_HEADERS,
      visible.map(i => [
        i.sNo,
        i.description,
        i.itemCode,
        i.stockOnHand,
        i.price,
        i.nonMovingFrom,
        i.rackGroup,
        i.rack,
        i.openQty
      ])
    );
    showToast("Non-Moving Stock CSV exported.");
  };

  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Non-Moving Stock</h1>
          <p>
            Upload and track slow-moving or idle inventory items by Item Code/MLFB, non-moving date, rack location,
            price, and open quantity.
          </p>
        </div>
        <div className="actions">
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
            style={{ display: "none" }}
            onChange={handleFileChange}
          />
          <button type="button" className="btn secondary" onClick={handleDownloadTemplate}>
            <Icon name="download" /> Download template
          </button>
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => fileInputRef.current?.click()}
          >
            <Icon name="upload" /> {busy ? "Reading file..." : "Upload Excel"}
          </button>
        </div>
      </div>

      <div className="metric-grid">
        <MetricCard
          label="Non-moving items"
          value={num(stats.count)}
          caption="Total uploaded line items"
          icon="clock"
          color="orange"
        />
        <MetricCard
          label="Stock On Hand"
          value={num(stats.totalOnHand)}
          caption="Total idle units on hand"
          icon="box"
          color="blue"
        />
        <MetricCard
          label="Open Qty"
          value={num(stats.totalOpenQty)}
          caption="Unallocated open quantity"
          icon="layers"
        />
        <MetricCard
          label="Total Stock Value"
          value={compact(stats.totalValue)}
          caption="Stock On Hand × Price"
          icon="wallet"
          color="red"
        />
      </div>

      <section className="panel" style={{ marginBottom: 16 }}>
        <div className="panel-head">
          <div>
            <h2>Upload Excel / CSV sheet</h2>
            <p>
              Supported headers:{" "}
              <strong>
                S.no · Description · Item Code/MLFB · Stock On Hand · Price · Non-moving from · RACK · Rack · Open Qty
              </strong>
            </p>
          </div>
          <button
            type="button"
            className="btn secondary small"
            disabled={busy}
            onClick={() => fileInputRef.current?.click()}
          >
            <Icon name="file" /> Choose .xlsx / .csv
          </button>
        </div>

        {(uploadError || preview) && (
          <div className="panel-body">
            {uploadError && (
              <div className="form-error" role="alert" style={{ marginBottom: preview ? 12 : 0 }}>
                {uploadError}
              </div>
            )}

            {preview && (
              <>
                <div className="data-note" style={{ marginBottom: 12 }}>
                  <Icon name="info" />
                  <div>
                    Ready to import <strong>{num(preview.records.length)}</strong> row(s) from{" "}
                    <strong>{previewFileName}</strong> (sheet: {preview.sheetName}
                    {preview.skipped > 0 ? `, ${preview.skipped} empty row(s) skipped` : ""}).
                  </div>
                </div>

                <div className="table-wrap" style={{ border: "1px solid var(--line)", borderRadius: 10, maxHeight: 320 }}>
                  <table>
                    <thead>
                      <tr>
                        {TEMPLATE_HEADERS.map((h, idx) => (
                          <th key={`${h}-${idx}`}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {preview.records.slice(0, 50).map((row, idx) => (
                        <tr key={idx}>
                          <td>{row.sNo}</td>
                          <td className="item-name">{row.description || "—"}</td>
                          <td className="mono">{row.itemCode || "—"}</td>
                          <td>{num(row.stockOnHand)}</td>
                          <td>{money(row.price)}</td>
                          <td>{row.nonMovingFrom || "—"}</td>
                          <td>{row.rackGroup || "—"}</td>
                          <td>{row.rack || "—"}</td>
                          <td>{num(row.openQty)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {preview.records.length > 50 && (
                  <p className="subtle" style={{ marginTop: 8 }}>
                    Showing first 50 of {num(preview.records.length)} rows in preview. All rows will be imported.
                  </p>
                )}

                <label className="check-line" style={{ marginTop: 12 }}>
                  <input
                    type="checkbox"
                    checked={replaceExisting}
                    onChange={e => setReplaceExisting(e.target.checked)}
                  />
                  <span>Replace existing Non-Moving Stock list instead of appending new rows.</span>
                </label>

                <div className="form-actions">
                  <button
                    type="button"
                    className="btn secondary"
                    onClick={() => {
                      setPreview(null);
                      setPreviewFileName("");
                      setReplaceExisting(false);
                    }}
                  >
                    Cancel preview
                  </button>
                  <button type="button" className="btn" onClick={handleConfirmImport}>
                    <Icon name="check" /> Import {num(preview.records.length)} item(s)
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </section>

      <section className="panel table-panel">
        <div className="panel-head">
          <div>
            <h2>Non-Moving Stock register</h2>
            <p>All uploaded idle and non-moving materials stored in this browser.</p>
          </div>
          <div className="actions">
            {state.nonMovingItems.length > 0 && (
              <button
                type="button"
                className="btn secondary small"
                onClick={() => setClearModalOpen(true)}
              >
                <Icon name="trash" /> Clear all
              </button>
            )}
            <button
              type="button"
              className="btn secondary small"
              disabled={!visible.length}
              onClick={handleExportCsv}
            >
              <Icon name="download" /> Export CSV
            </button>
          </div>
        </div>

        <div className="table-toolbar">
          <label className="search">
            <Icon name="search" />
            <input
              placeholder="Search description, Item Code/MLFB, rack, non-moving from..."
              value={query}
              onChange={e => setQuery(e.target.value)}
            />
          </label>
          <select
            aria-label="Filter by rack"
            value={rackFilter}
            onChange={e => setRackFilter(e.target.value)}
          >
            <option value="All racks">All racks</option>
            {rackOptions.map(rk => (
              <option key={rk} value={rk}>
                {rk}
              </option>
            ))}
          </select>
        </div>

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
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {visible.length ? (
                visible.map(item => (
                  <tr key={item.id}>
                    <td>{item.sNo}</td>
                    <td>
                      <div className="item-name">{item.description || "—"}</div>
                      {item.source && <div className="item-code">{item.source}</div>}
                    </td>
                    <td className="mono">{item.itemCode || "—"}</td>
                    <td>
                      <strong>{num(item.stockOnHand)}</strong>
                    </td>
                    <td>{money(item.price)}</td>
                    <td>{item.nonMovingFrom || "—"}</td>
                    <td>{item.rackGroup || "—"}</td>
                    <td>{item.rack || "—"}</td>
                    <td>
                      <strong>{num(item.openQty)}</strong>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn-icon-danger"
                        onClick={() => {
                          deleteNonMovingItem(item.id);
                          showToast("Item removed from Non-Moving Stock.");
                        }}
                      >
                        <Icon name="trash" /> Delete
                      </button>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={10} className="empty">
                    No non-moving stock items uploaded yet. Click &ldquo;Upload Excel&rdquo; to import your sheet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="panel-foot">
          <span>
            Showing {visible.length} of {state.nonMovingItems.length} item(s)
          </span>
        </div>
      </section>

      <Modal
        open={clearModalOpen}
        title="Clear Non-Moving Stock list"
        onClose={() => setClearModalOpen(false)}
      >
        <p>
          Remove all <strong>{num(state.nonMovingItems.length)}</strong> uploaded item(s) from Non-Moving Stock?
        </p>
        <div className="form-actions">
          <button type="button" className="btn secondary" onClick={() => setClearModalOpen(false)}>
            Cancel
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              clearNonMovingItems();
              setClearModalOpen(false);
              showToast("Non-Moving Stock list cleared.");
            }}
          >
            <Icon name="trash" /> Clear all
          </button>
        </div>
      </Modal>
    </>
  );
}
