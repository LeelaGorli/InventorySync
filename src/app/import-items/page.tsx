"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/Icons";
import { useInventory } from "@/context/InventoryContext";
import { MASTER_STORES } from "@/data/seedData";
import { exportCsv } from "@/lib/csv";
import { money, num, todayISO } from "@/lib/format";
import {
  analyzeMasterRows,
  autoItemMap,
  ITEM_IMPORT_FIELDS,
  masterHeader,
  readCSVSheets,
  readXlsx,
  sourceText
} from "@/lib/xlsxParser";
import type { MasterImportRow, ParsedSheet } from "@/types/inventory";

export default function ImportItemsPage() {
  const router = useRouter();
  const { state, commitMasterItems, showToast } = useInventory();

  const [file, setFile] = useState<File | null>(null);
  const [defaultStore, setDefaultStore] = useState<string>(MASTER_STORES[0]);
  const [defaultDate, setDefaultDate] = useState<string>(todayISO());
  const [fileMessage, setFileMessage] = useState("");
  const [mappingMessage, setMappingMessage] = useState("");
  const [sheets, setSheets] = useState<ParsedSheet[] | null>(null);
  const [sheetIdx, setSheetIdx] = useState(0);
  const [headerRow, setHeaderRow] = useState(1);
  const [mapping, setMapping] = useState<Record<string, number>>({});
  const [reviewRows, setReviewRows] = useState<MasterImportRow[] | null>(null);

  const currentSheet = sheets?.[sheetIdx] ?? null;
  const headerObj = currentSheet?.rows.find(r => r.row === headerRow) ?? null;

  const initSheet = (list: ParsedSheet[], idx: number, rowNum?: number) => {
    const sh = list[idx];
    const hRow = rowNum ?? masterHeader(sh);
    const hObj = sh.rows.find(r => r.row === hRow);
    setSheetIdx(idx);
    setHeaderRow(hRow);
    setMapping(hObj ? autoItemMap(hObj) : {});
    setReviewRows(null);
    setMappingMessage("");
  };

  const handleReadFile = async () => {
    if (!file) {
      setFileMessage("Choose an Excel or CSV file first.");
      return;
    }
    setSheets(null);
    setReviewRows(null);
    setFileMessage("Reading file…");
    try {
      if (file.size > 20 * 1024 * 1024) throw Error("Please use a file smaller than 20 MB.");
      const parsed = /\.csv$/i.test(file.name)
        ? readCSVSheets(await file.text(), "CSV item list")
        : /\.xlsx$/i.test(file.name)
          ? await readXlsx(file)
          : null;
      if (!parsed) throw Error("Choose a .xlsx or .csv file. Save legacy .xls workbooks as .xlsx first.");
      const usable = parsed.filter(s => s.rows.length > 1);
      if (!usable.length) throw Error("No item data rows found.");
      setSheets(usable);
      initSheet(usable, 0);
      setFileMessage("File read successfully. Review the column mapping.");
    } catch (e: any) {
      setFileMessage(e?.message || "Unable to read the file.");
    }
  };

  const handleValidate = () => {
    if (!currentSheet || !file) return;
    try {
      const rows = analyzeMasterRows(currentSheet, headerRow, mapping, defaultStore, file.name, state.items, defaultDate);
      if (!rows.length) throw Error("No rows after the selected header.");
      setReviewRows(rows);
      setMappingMessage("Preview ready. Review new and skipped rows below.");
    } catch (e: any) {
      setReviewRows(null);
      setMappingMessage(e?.message || "Validation failed.");
    }
  };

  const readyRows = reviewRows?.filter(r => r.status === "Ready") ?? [];
  const dupesCount = reviewRows?.filter(r => ["Existing item", "Duplicate in file"].includes(r.status)).length ?? 0;
  const invalidCount = reviewRows?.filter(r => r.status === "Invalid").length ?? 0;

  const handleCommit = () => {
    if (!readyRows.length || !reviewRows) return;
    const count = commitMasterItems(readyRows.map(r => r.record));
    const skipped = reviewRows.length - count;
    showToast(`${count} new items imported with zero stock; ${skipped} skipped.`);
    router.push("/item-master");
  };

  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Import item master</h1>
          <p>Add item definitions from Excel or CSV without modifying existing stock balances.</p>
        </div>
        <div className="actions">
          <Link href="/item-master" className="btn secondary">
            <Icon name="box" /> Back to Item Master
          </Link>
          <button
            type="button"
            className="btn secondary"
            onClick={() => {
              exportCsv(
                "InventorySync_Item_Import_Template.csv",
                ["Item Name", "Item Code / SKU", "Description", "Make", "Store", "Unit", "Purchase Rate", "Minimum Stock", "Maximum Stock", "Date"],
                [
                  ["Example 24V relay", "DEMO-RELAY-24V", "24 V DC control relay", "Example make", "Siemens Store", "pcs", 250, 2, 20, todayISO()],
                  ["Example Ethernet cable", "DEMO-CABLE-001", "Industrial Ethernet cable", "Example make", "Workshop Warehouse", "m", 80, 10, 100, todayISO()]
                ]
              );
              showToast("CSV template downloaded.");
            }}
          >
            <Icon name="download" /> Download CSV template
          </button>
        </div>
      </div>

      <div className="process-grid import-steps">
        {[
          ["1. Upload", "Choose a .xlsx or .csv item list."],
          ["2. Map columns", "Match your headers to InventorySync fields."],
          ["3. Review", "Check validation and duplicates."],
          ["4. Import", "Create new items with zero stock."]
        ].map(([h, d]) => (
          <div key={h}>
            <strong>{h}</strong>
            <small>{d}</small>
          </div>
        ))}
      </div>

      <div className="data-note">
        <Icon name="info" />
        <div>
          Item catalog import creates <strong>new physical item master records only</strong>. Quantities, allocations and
          prior movements are not overwritten or imported.
        </div>
      </div>

      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Upload item list</h2>
            <p>Use the template or an item master spreadsheet.</p>
          </div>
        </div>
        <div className="panel-body">
          <div className="form-grid">
            <div className="field full">
              <label htmlFor="masterFile">Item list file (.xlsx or .csv)</label>
              <input
                id="masterFile"
                type="file"
                accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onChange={e => {
                  setFile(e.target.files?.[0] || null);
                  setSheets(null);
                  setReviewRows(null);
                  setFileMessage("");
                }}
              />
            </div>
            <div className="field">
              <label htmlFor="masterStore">Default physical store (when not mapped)</label>
              <select
                id="masterStore"
                value={defaultStore}
                onChange={e => {
                  setDefaultStore(e.target.value);
                  setReviewRows(null);
                }}
              >
                {MASTER_STORES.map(s => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="masterDate">Default item date (when not mapped)</label>
              <input
                id="masterDate"
                type="date"
                value={defaultDate}
                onChange={e => {
                  setDefaultDate(e.target.value);
                  setReviewRows(null);
                }}
              />
            </div>
            <div className="field full">
              <label>Import mode</label>
              <div className="import-mode">
                <span className="pill green">Add new items only</span>
                <small>Existing records skipped</small>
              </div>
            </div>
          </div>
          <div className="form-actions">
            <button type="button" className="btn" onClick={handleReadFile}>
              <Icon name="file" /> Read file & map columns
            </button>
          </div>
          {fileMessage && (
            <p className="inline-note" role="status">
              {fileMessage}
            </p>
          )}
        </div>
      </section>

      {sheets && currentSheet && headerObj && (
        <div className="item-import-block">
          <section className="panel">
            <div className="panel-head">
              <div>
                <h2>Map source columns</h2>
                <p>
                  {file?.name} · {num(currentSheet.rows.length)} non-empty rows
                </p>
              </div>
            </div>
            <div className="panel-body">
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="masterSheet">Workbook sheet</label>
                  <select
                    id="masterSheet"
                    value={sheetIdx}
                    onChange={e => initSheet(sheets, Number(e.target.value))}
                  >
                    {sheets.map((s, i) => (
                      <option key={s.name} value={i}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="masterHeader">Header row</label>
                  <select
                    id="masterHeader"
                    value={headerRow}
                    onChange={e => initSheet(sheets, sheetIdx, Number(e.target.value))}
                  >
                    {currentSheet.rows.slice(0, 25).map(r => (
                      <option key={r.row} value={r.row}>
                        Row {r.row} · {r.cells.filter(v => sourceText(v)).slice(0, 3).join(" / ")}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="import-column-title">InventorySync fields</div>
              <div className="form-grid master-map">
                {ITEM_IMPORT_FIELDS.map(([key, label]) => (
                  <div className="field" key={key}>
                    <label htmlFor={`map-${key}`}>{label}</label>
                    <select
                      id={`map-${key}`}
                      value={mapping[key] ?? -1}
                      onChange={e => {
                        setMapping(prev => ({ ...prev, [key]: Number(e.target.value) }));
                        setReviewRows(null);
                      }}
                    >
                      <option value={-1}>Not mapped</option>
                      {headerObj.cells.map((v, i) =>
                        sourceText(v) ? (
                          <option key={i} value={i}>
                            {sourceText(v)} (column {i + 1})
                          </option>
                        ) : null
                      )}
                    </select>
                  </div>
                ))}
              </div>
              <p className="subtle">
                Required: item name and Item Code / SKU. Unmapped store uses the default; unmapped unit is pcs, price is
                ₹0, and stock limits remain unset.
              </p>
              <div className="form-actions">
                <button type="button" className="btn" onClick={handleValidate}>
                  <Icon name="check" /> Preview & validate items
                </button>
              </div>
              {mappingMessage && (
                <p className="inline-note" role="status">
                  {mappingMessage}
                </p>
              )}
            </div>
          </section>
        </div>
      )}

      {reviewRows && (
        <div className="item-import-block">
          <section className="panel">
            <div className="panel-head">
              <div>
                <h2>Review item import</h2>
                <p>Check the rows before saving. Existing and invalid items are skipped.</p>
              </div>
            </div>
            <div className="panel-body">
              <div className="summary-strip">
                <div>
                  <small>New items</small>
                  <strong>{readyRows.length}</strong>
                </div>
                <div>
                  <small>Duplicates / existing</small>
                  <strong>{dupesCount}</strong>
                </div>
                <div>
                  <small>Invalid rows</small>
                  <strong>{invalidCount}</strong>
                </div>
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Row</th>
                      <th>Item name</th>
                      <th>Item Code / SKU</th>
                      <th>Store</th>
                      <th>Unit</th>
                      <th>Purchase rate</th>
                      <th>Date</th>
                      <th>Validation</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reviewRows.slice(0, 100).map(r => (
                      <tr key={r.row}>
                        <td>{r.row}</td>
                        <td>{r.record.name || "—"}</td>
                        <td>{r.record.model || "—"}</td>
                        <td>{r.record.store || "—"}</td>
                        <td>{r.record.unit || "—"}</td>
                        <td>{money(r.record.price)}</td>
                        <td>{r.record.addedDate || "—"}</td>
                        <td>
                          <span
                            className={`pill ${
                              r.status === "Ready" ? "green" : r.status === "Invalid" ? "red" : "orange"
                            }`}
                          >
                            {r.status}
                          </span>
                          <div className="item-code">{r.reason}</div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="subtle">
                Showing {Math.min(100, reviewRows.length)} of {reviewRows.length} rows. Quantity is always 0.
              </p>
              <div className="form-actions">
                <button
                  type="button"
                  className="btn secondary"
                  onClick={() => {
                    exportCsv(
                      "InventorySync_Item_Import_Validation.csv",
                      ["Row", "Item", "Item Code / SKU", "Store", "Unit", "Purchase rate", "Status", "Reason"],
                      reviewRows.map(r => [
                        r.row,
                        r.record.name,
                        r.record.model,
                        r.record.store,
                        r.record.unit,
                        r.record.price,
                        r.status,
                        r.reason
                      ])
                    );
                    showToast("Validation report exported.");
                  }}
                >
                  <Icon name="download" /> Export validation report
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={!readyRows.length}
                  onClick={handleCommit}
                >
                  <Icon name="plus" />{" "}
                  {readyRows.length
                    ? `Import ${readyRows.length} new item${readyRows.length === 1 ? "" : "s"}`
                    : "No new items to import"}
                </button>
              </div>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
