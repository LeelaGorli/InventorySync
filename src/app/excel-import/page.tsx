"use client";

import React, { useState } from "react";
import Link from "next/link";
import { BomItemCard } from "@/components/BomCardsPreview";
import { Icon } from "@/components/Icons";
import { useInventory } from "@/context/InventoryContext";
import { SOURCE_REFRESH } from "@/data/seedData";
import { money, num } from "@/lib/format";
import { fileRef, parseWorkbook, readXlsx } from "@/lib/xlsxParser";
import type { ParsedBOMRecord, ParsedWorkbookPreview } from "@/types/inventory";

export default function ExcelImportPage() {
  const { state, commitWorkbookImport, showToast } = useInventory();
  const [kind, setKind] = useState<"stock" | "quote" | "bom">("stock");
  const [refInput, setRefInput] = useState("");
  const [defaultStore, setDefaultStore] = useState("Siemens Store");
  const [file, setFile] = useState<File | null>(null);
  const [message, setMessage] = useState("");
  const [preview, setPreview] = useState<ParsedWorkbookPreview | null>(null);

  const handlePreview = async () => {
    if (!file) {
      setMessage("Choose an Excel workbook first.");
      return;
    }
    setMessage("Reading workbook…");
    setPreview(null);
    try {
      const ref = refInput.trim() || fileRef(file.name, kind);
      const parsed = parseWorkbook(await readXlsx(file), file, kind, ref, defaultStore);
      setPreview(parsed);
      setMessage("Workbook ready for review.");
    } catch (err: any) {
      setMessage(err?.message || "Unable to read workbook.");
    }
  };

  const handleCommit = () => {
    if (!preview) return;
    try {
      let replaceIds: Set<string> | undefined;
      if (preview.kind === "bom") {
        const bomScope = (proj: string, pan: string) =>
          JSON.stringify([String(proj).trim().toLowerCase(), String(pan).trim().toLowerCase()]);
        const scopes = new Set(
          (preview.records as ParsedBOMRecord[]).map(r => bomScope(r.project, r.panel))
        );
        const replacing = state.bom.filter(r => scopes.has(bomScope(r.project, r.panel)));
        replaceIds = new Set(replacing.map(r => r.id));
        if (state.requests.some(r => replaceIds!.has(r.bomId))) {
          throw Error(
            "A matching project/panel has reuse approval history. Use a new project reference or panel prefix to preserve that history."
          );
        }
      }
      commitWorkbookImport(preview, replaceIds);
      setPreview(null);
      setFile(null);
      setMessage("");
      showToast("Workbook imported. Stock and BOM matches updated.");
    } catch (err: any) {
      showToast(err?.message || "Import failed.");
    }
  };

  const pricedCount =
    preview?.kind === "bom"
      ? preview.records.filter((r: any) => r.lineValue != null).length
      : preview?.records.length ?? 0;
  const amount =
    preview?.kind === "bom"
      ? preview.records.reduce((a: number, r: any) => a + (r.lineValue ?? 0), 0)
      : preview?.records.reduce((a: number, r: any) => a + r.qty * r.price, 0) ?? 0;

  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Excel import</h1>
          <p>
            Opening stock import is for initial setup; ongoing physical movements are recorded in Stores Operations.
            Upload project BOMs here or use the bulk BOM import from BOM Matching.
          </p>
        </div>
        <div className="actions">
          <Link href="/bom-matching?batch=1" className="btn">
            <Icon name="file" /> Import BOM Excel files
          </Link>
          <Link href="/import-items" className="btn secondary">
            <Icon name="download" /> Import item master
          </Link>
        </div>
      </div>

      <div className="data-note">
        <Icon name="info" />
        <div>
          Excel import is local to this browser. Stock imports use Price / Qty; quotation imports use Unit Price / Qty as
          assumed demo stock; BOM imports read Item Code-based workbooks and Focus/SAP comparative proposals.
        </div>
      </div>

      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Import workbook</h2>
            <p>Choose the source type and upload one Excel workbook.</p>
          </div>
        </div>
        <div className="panel-body">
          <div className="form-grid">
            <div className="field">
              <label htmlFor="importKind">Source type</label>
              <select
                id="importKind"
                value={kind}
                onChange={e => setKind(e.target.value as "stock" | "quote" | "bom")}
              >
                <option value="stock">Physical stock sheet</option>
                <option value="quote">Quotation stock (demo)</option>
                <option value="bom">Project BOM workbook</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="importRef">Project / quotation reference (optional)</label>
              <input
                id="importRef"
                placeholder="Auto-detect from filename"
                value={refInput}
                onChange={e => setRefInput(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="importStore">Default stock location (for unnamed sheets)</label>
              <select
                id="importStore"
                value={defaultStore}
                onChange={e => setDefaultStore(e.target.value)}
              >
                {["Siemens Store", "Workshop Warehouse"].map(s => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="importFile">Excel file (.xlsx)</label>
              <input
                type="file"
                id="importFile"
                accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onChange={e => {
                  setFile(e.target.files?.[0] || null);
                  setPreview(null);
                  setMessage("");
                }}
              />
            </div>
          </div>
          <div className="form-actions">
            <button type="button" className="btn" onClick={handlePreview}>
              <Icon name="file" /> Preview Excel import
            </button>
          </div>
          {message && (
            <div className="inline-note" role="status">
              {message}
            </div>
          )}
        </div>
      </section>

      {preview && (
        <div style={{ marginTop: 18 }}>
          <section className="panel">
            <div className="panel-head">
              <div>
                <h2>Import preview</h2>
                <p>{preview.file}</p>
              </div>
            </div>
            <div className="panel-body">
              <div className="summary-strip">
                <div>
                  <small>Records</small>
                  <strong>{preview.records.length}</strong>
                </div>
                <div>
                  <small>Priced records</small>
                  <strong>{pricedCount}</strong>
                </div>
                <div>
                  <small>{preview.kind === "bom" ? "Priced BOM subtotal" : "Inventory value"}</small>
                  <strong>{money(amount)}</strong>
                </div>
              </div>
              <p className="subtle">
                Sheets: {preview.matchedSheets.join(", ")} · Skipped {preview.skipped} incomplete or non-item rows.
              </p>

              {preview.kind === "bom" ? (
                <>
                  <div className="bom-cards-container">
                    {(preview.records as ParsedBOMRecord[]).slice(0, 24).map((r, idx) => (
                      <BomItemCard key={idx} record={r} />
                    ))}
                  </div>
                  {preview.records.length > 24 && (
                    <p className="subtle">Showing first 24 of {preview.records.length} read BOM items.</p>
                  )}
                </>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Description</th>
                        <th>Item Code</th>
                        <th>Quantity</th>
                        <th>Unit price</th>
                        <th>Location / panel</th>
                      </tr>
                    </thead>
                    <tbody>
                      {preview.records.slice(0, 8).map((r: any, idx: number) => (
                        <tr key={idx}>
                          <td>{r.name}</td>
                          <td>{r.model || "—"}</td>
                          <td>
                            {num(r.qty)} {r.unit}
                          </td>
                          <td>{money(r.price ?? r.unitPrice)}</td>
                          <td>{r.store || r.panel}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <p className="inline-note">
                Import replaces{" "}
                {preview.kind === "stock"
                  ? "existing physical stock rows in the imported locations"
                  : preview.kind === "quote"
                    ? "existing assumed quotation rows with the same reference"
                    : "existing BOM rows with the same project and sheet names"}
                . Other sources remain in place.
              </p>
              <div className="form-actions">
                <button type="button" className="btn" onClick={handleCommit}>
                  <Icon name="check" /> Confirm import
                </button>
              </div>
            </div>
          </section>
        </div>
      )}

      <div style={{ height: 18 }} />

      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Latest source workbooks</h2>
            <p>Loaded 17 December 2026. Physical warehouse stock is retained from the earlier Srock sheet(2).xlsx snapshot.</p>
          </div>
        </div>
        <div className="panel-body">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Workbook</th>
                  <th>Type</th>
                  <th>Reference</th>
                  <th>Material records</th>
                  <th>Priced records</th>
                  <th>Known source value</th>
                </tr>
              </thead>
              <tbody>
                {SOURCE_REFRESH.map(r => (
                  <tr key={r.file}>
                    <td>{r.file}</td>
                    <td>{r.type}</td>
                    <td>{r.reference}</td>
                    <td>{num(r.records)}</td>
                    <td>{num(r.priced)}</td>
                    <td>{money(r.knownValue)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <div style={{ height: 18 }} />

      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Currently loaded data</h2>
            <p>Original source details are retained in the relevant item and BOM records.</p>
          </div>
        </div>
        <div className="panel-body">
          <div className="summary-strip">
            <div>
              <small>Physical stock records</small>
              <strong>{state.items.filter(i => i.sourceType === "Actual stock").length}</strong>
            </div>
            <div>
              <small>Assumed quotation records</small>
              <strong>{state.items.filter(i => i.sourceType === "Quotation stock (demo)").length}</strong>
            </div>
            <div>
              <small>Project BOM lines</small>
              <strong>{state.bom.length}</strong>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
