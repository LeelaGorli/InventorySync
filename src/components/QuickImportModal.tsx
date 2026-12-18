"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/Icons";
import { Modal } from "@/components/Modal";
import { MASTER_STORES } from "@/data/seedData";
import { useInventory } from "@/context/InventoryContext";
import { exportCsv } from "@/lib/csv";
import { todayISO } from "@/lib/format";
import {
  analyzeMasterRows,
  autoItemMap,
  masterHeader,
  readCSVSheets,
  readXlsx
} from "@/lib/xlsxParser";
import type { MasterImportRow } from "@/types/inventory";

interface QuickImportModalProps {
  open: boolean;
  onClose: () => void;
}

export function QuickImportModal({ open, onClose }: QuickImportModalProps) {
  const { state, commitMasterItems, showToast } = useInventory();
  const [defaultStore, setDefaultStore] = useState<string>(MASTER_STORES[0]);
  const [defaultDate, setDefaultDate] = useState<string>(todayISO());
  const [file, setFile] = useState<File | null>(null);
  const [message, setMessage] = useState("");
  const [rows, setRows] = useState<MasterImportRow[] | null>(null);

  const downloadTemplate = () => {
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

  const validateFile = async (selectedFile?: File, storeVal = defaultStore, dateVal = defaultDate) => {
    const target = selectedFile || file;
    setRows(null);
    if (!target) {
      setMessage("Choose a .xlsx or .csv file first.");
      return;
    }
    setMessage("Reading and validating file…");
    try {
      if (target.size > 20 * 1024 * 1024) throw Error("Please use a file smaller than 20 MB.");
      const sheets = /\.csv$/i.test(target.name)
        ? readCSVSheets(await target.text(), "CSV item list")
        : /\.xlsx$/i.test(target.name)
          ? await readXlsx(target)
          : null;
      if (!sheets) throw Error("Choose a .xlsx or .csv file.");
      const usable = sheets.filter(s => s.rows.length > 1);
      if (!usable.length) throw Error("No item data rows found.");
      const sheet = usable[0];
      const headerRow = masterHeader(sheet);
      const headerObj = sheet.rows.find(r => r.row === headerRow);
      if (!headerObj) throw Error("Header row not detected.");
      const mapping = autoItemMap(headerObj);
      const analyzed = analyzeMasterRows(sheet, headerRow, mapping, storeVal, target.name, state.items, dateVal);
      if (!analyzed.length) throw Error("No rows found below header.");
      setRows(analyzed);
      const readyCount = analyzed.filter(r => r.status === "Ready").length;
      setMessage(
        readyCount
          ? `${readyCount} new item(s) validated and ready to import.`
          : "No new valid items to import (check duplicates or columns)."
      );
    } catch (err: any) {
      setMessage(err?.message || "Unable to read file.");
    }
  };

  const readyRows = rows?.filter(r => r.status === "Ready") ?? [];
  const dupesCount = rows?.filter(r => ["Existing item", "Duplicate in file"].includes(r.status)).length ?? 0;
  const invalidCount = rows?.filter(r => r.status === "Invalid").length ?? 0;

  const handleCommit = () => {
    if (!rows || !readyRows.length) return;
    const added = commitMasterItems(readyRows.map(r => r.record));
    const skipped = rows.length - added;
    setRows(null);
    setFile(null);
    setMessage("");
    onClose();
    showToast(`${added} new items imported with zero stock; ${skipped} skipped.`);
  };

  return (
    <Modal open={open} title="Import items into Item Master" onClose={onClose}>
      <p className="subtle">
        Upload a <strong>.xlsx</strong> or <strong>.csv</strong> item list to add new Item Master records right here.
        Existing codes in the same store are automatically skipped.
      </p>
      <div className="form-grid">
        <div className="field full">
          <label htmlFor="qMasterFile">Item list file (.xlsx or .csv)</label>
          <input
            id="qMasterFile"
            type="file"
            accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            onChange={e => {
              const f = e.target.files?.[0] || null;
              setFile(f);
              if (f) validateFile(f);
            }}
          />
        </div>
        <div className="field">
          <label htmlFor="qMasterStore">Default physical store</label>
          <select
            id="qMasterStore"
            value={defaultStore}
            onChange={e => {
              setDefaultStore(e.target.value);
              if (file) validateFile(file, e.target.value, defaultDate);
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
          <label htmlFor="qMasterDate">Default item date (if not in file)</label>
          <input
            id="qMasterDate"
            type="date"
            value={defaultDate}
            onChange={e => {
              setDefaultDate(e.target.value);
              if (file) validateFile(file, defaultStore, e.target.value);
            }}
          />
        </div>
        <div className="field full">
          <label>Need custom column mapping?</label>
          <div className="import-mode">
            <Link href="/import-items" className="btn secondary small" onClick={onClose}>
              <Icon name="file" /> Open full column mapper
            </Link>
          </div>
        </div>
      </div>

      <div className="actions" style={{ justifyContent: "flex-start", marginTop: 12 }}>
        <button type="button" className="btn secondary small" onClick={downloadTemplate}>
          <Icon name="download" /> Download template
        </button>
        <button type="button" className="btn small" onClick={() => validateFile()}>
          <Icon name="search" /> Validate file
        </button>
      </div>

      {message && (
        <div className="inline-note" role="status">
          {message}
        </div>
      )}

      {rows && (
        <>
          <div className="summary-strip">
            <div>
              <small>Ready to import</small>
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
                  <th>Item</th>
                  <th>Item Code</th>
                  <th>Store</th>
                  <th>Date</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 8).map(r => (
                  <tr key={r.row}>
                    <td>{r.row}</td>
                    <td>{r.record.name || "—"}</td>
                    <td>{r.record.model || "—"}</td>
                    <td>{r.record.store || "—"}</td>
                    <td>{r.record.addedDate || "—"}</td>
                    <td>
                      <span
                        className={`pill ${
                          r.status === "Ready" ? "green" : r.status === "Invalid" ? "red" : "orange"
                        }`}
                      >
                        {r.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <div className="form-actions">
        <button type="button" className="btn secondary" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="btn" disabled={readyRows.length === 0} onClick={handleCommit}>
          <Icon name="check" /> Import {readyRows.length > 0 ? readyRows.length : ""} valid items
        </button>
      </div>
    </Modal>
  );
}
