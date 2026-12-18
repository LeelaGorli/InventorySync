"use client";

import React, { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { BomCardsPreview } from "@/components/BomCardsPreview";
import { BomUploadDrawer } from "@/components/BomUploadDrawer";
import { Icon, type IconName } from "@/components/Icons";
import { MetricCard } from "@/components/MetricCard";
import { Modal } from "@/components/Modal";
import { useInventory } from "@/context/InventoryContext";
import { exportCsv } from "@/lib/csv";
import { compact, computeMatching, freeQty, matchStatus, money, norm, num } from "@/lib/format";
import { fileRef, parseBatchBOM, readCSVSheets, readXlsx, sourceText } from "@/lib/xlsxParser";
import type { BatchBOMFileResult, BOMLine, BOMMatchResult, ParsedBOMRecord } from "@/types/inventory";

function BomMatchingContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { state, saveBomLine, commitBomBatchRecords, createReuseRequests, showToast } = useInventory();

  const [bomProject, setBomProject] = useState("All projects");
  const [bomPanel, setBomPanel] = useState("All panels");
  const [bomStatus, setBomStatus] = useState("All results");
  const [bomQuery, setBomQuery] = useState("");
  const [viewMode, setViewMode] = useState<"table" | "cards">("table");

  const [batchOpen, setBatchOpen] = useState(false);
  const [batchFiles, setBatchFiles] = useState<File[]>([]);
  const [batchResults, setBatchResults] = useState<BatchBOMFileResult[] | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchMessage, setBatchMessage] = useState(
    "Select your BOM workbooks to automatically read and display items in the Side Drawer & cards."
  );
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerRows, setDrawerRows] = useState<ParsedBOMRecord[]>([]);
  const [drawerFiles, setDrawerFiles] = useState<string[]>([]);

  const [detailBom, setDetailBom] = useState<BOMMatchResult | null>(null);
  const [editModal, setEditModal] = useState<{ open: boolean; line: BOMLine | null }>({
    open: false,
    line: null
  });
  const [bProject, setBProject] = useState("NXA-26-206");
  const [bPanel, setBPanel] = useState("Additional BOM");
  const [bName, setBName] = useState("");
  const [bMake, setBMake] = useState("");
  const [bModel, setBModel] = useState("");
  const [bUnit, setBUnit] = useState("pcs");
  const [bQty, setBQty] = useState("1");
  const [bPrice, setBPrice] = useState("");
  const [bError, setBError] = useState("");

  const [reuseModal, setReuseModal] = useState<{
    open: boolean;
    title: string;
    allocs: { bom: BOMLine; item: any; qty: number; saving: number | null }[];
  }>({ open: false, title: "", allocs: [] });

  useEffect(() => {
    const p = searchParams.get("project");
    const pan = searchParams.get("panel");
    const st = searchParams.get("status");
    const q = searchParams.get("query");
    const batch = searchParams.get("batch");
    if (p) setBomProject(p);
    if (pan) setBomPanel(pan);
    if (st) setBomStatus(st);
    if (q) setBomQuery(q);
    if (batch === "1") setBatchOpen(true);
  }, [searchParams]);

  const allMatches = useMemo(() => computeMatching(state), [state]);

  const projects = useMemo(() => [...new Set(state.bom.map(b => b.project))], [state.bom]);
  const panels = useMemo(
    () => [...new Set(state.bom.filter(b => bomProject === "All projects" || b.project === bomProject).map(b => b.panel))],
    [state.bom, bomProject]
  );

  const visible = useMemo(() => {
    return allMatches.filter(
      x =>
        (bomProject === "All projects" || x.b.project === bomProject) &&
        (bomPanel === "All panels" || x.b.panel === bomPanel) &&
        (bomStatus === "All results" ||
          (bomStatus === "Reusable" ? x.avail + x.booked + x.received > 0 : matchStatus(x)[0] === bomStatus)) &&
        (!bomQuery ||
          [x.b.project, x.b.panel, x.b.model, x.b.sourceCode, x.b.focusSapCode, x.b.name, x.b.description, x.b.make].some(
            v =>
              String(v || "").toLowerCase().includes(bomQuery.toLowerCase()) ||
              norm(v).includes(norm(bomQuery))
          ))
    );
  }, [allMatches, bomProject, bomPanel, bomStatus, bomQuery]);

  const summary = useMemo(() => {
    return {
      lines: visible.length,
      matched: visible.filter(x => x.avail + x.booked + x.received > 0).length,
      gaps: visible.filter(x => x.purchase > 0).length,
      priced: visible.filter(x => x.b.lineValue != null).length,
      price: visible.reduce((a, x) => a + (x.b.lineValue ?? 0), 0),
      reuse: visible.reduce(
        (a, x) =>
          a +
          x.saving +
          x.booked * (x.b.unitPrice ?? 0) +
          state.requests
            .filter(r => r.bomId === x.b.id && r.status === "Transferred")
            .reduce((n, r) => n + r.qty * (r.avoidancePrice ?? 0), 0),
        0
      )
    };
  }, [visible, state.requests]);

  const previewFiles = async (filesInput?: File[]) => {
    const files = filesInput || batchFiles;
    if (batchBusy) return;
    if (!files.length) {
      setBatchMessage("Select at least one Excel or CSV BOM file.");
      return;
    }
    if (files.length > 10) {
      setBatchMessage("Select up to 10 files per batch.");
      return;
    }
    setBatchBusy(true);
    setBatchResults(null);
    setBatchMessage(`Reading and validating ${files.length} workbook(s)…`);

    const results: BatchBOMFileResult[] = [];
    try {
      for (const f of files) {
        try {
          if (f.size > 20 * 1024 * 1024) throw Error("File exceeds 20 MB.");
          const sheets = /\.csv$/i.test(f.name)
            ? readCSVSheets(await f.text(), "CSV item list")
            : /\.xlsx$/i.test(f.name)
              ? await readXlsx(f)
              : null;
          if (!sheets) throw Error("Only .xlsx and .csv files are supported.");
          const ref = fileRef(f.name.replace(/\.csv$/i, ".xlsx"), "bom").trim();
          const preview = parseBatchBOM(sheets, f, ref);
          results.push({ file: f.name, preview, projectOverride: "", panelPrefix: "" });
        } catch (err: any) {
          results.push({
            file: f.name,
            error: err?.message || "Could not read workbook.",
            projectOverride: "",
            panelPrefix: ""
          });
        }
      }
      setBatchResults(results);
      const validParsed = results.filter(x => x.preview);
      if (validParsed.length) {
        setDrawerRows(validParsed.flatMap(x => x.preview!.records as ParsedBOMRecord[]));
        setDrawerFiles(validParsed.map(x => x.file));
        setDrawerOpen(true);
      }
      setBatchMessage(
        results.some(x => x.error)
          ? "One or more files need correction. No BOM has been changed."
          : "Workbook read complete. Review extracted rows in the Side Drawer or cards below."
      );
    } finally {
      setBatchBusy(false);
    }
  };

  const handleConfirmBatchImport = () => {
    if (!batchResults || batchBusy) return;
    try {
      if (!batchResults.length || batchResults.some(x => !x.preview)) {
        throw Error("Preview all selected workbooks successfully before importing.");
      }
      const bomScope = (proj: string, pan: string) =>
        JSON.stringify([String(proj).trim().toLowerCase(), String(pan).trim().toLowerCase()]);

      const scopes = new Map<string, number>();
      const records: ParsedBOMRecord[] = [];
      for (let j = 0; j < batchResults.length; j++) {
        const x = batchResults[j];
        const ref = sourceText(x.projectOverride);
        const prefix = sourceText(x.panelPrefix);
        for (const r of x.preview!.records as ParsedBOMRecord[]) {
          const project = ref || r.project;
          const panelName = prefix ? `${prefix} · ${r.panel}` : r.panel;
          const k = bomScope(project, panelName);
          if (!project || !panelName) throw Error("Each BOM line needs a project and panel.");
          if (scopes.has(k) && scopes.get(k) !== j) {
            throw Error(
              `Overlapping project / panel: ${project} / ${panelName}. Give one file a unique panel prefix or project override.`
            );
          }
          scopes.set(k, j);
          records.push({ ...r, project, panel: panelName });
        }
      }
      if (!records.length || records.length > 5000) {
        throw Error("Import between 1 and 5,000 valid BOM rows at a time.");
      }
      const replacing = state.bom.filter(r => scopes.has(bomScope(r.project, r.panel)));
      const ids = new Set(replacing.map(r => r.id));
      if (state.requests.some(r => ids.has(r.bomId))) {
        throw Error(
          "A matching project/panel has reuse approval history. Use a new project reference or panel prefix to preserve that history."
        );
      }

      commitBomBatchRecords(records, ids);
      const count = records.length;
      const fileCount = batchResults.length;
      setBatchResults(null);
      setBatchOpen(false);
      setBomProject("All projects");
      setBomPanel("All panels");
      setBomQuery("");
      setBomStatus("All results");
      showToast(`${num(count)} BOM lines imported from ${fileCount} workbook(s). Reuse matches recalculated.`);
    } catch (err: any) {
      setBatchMessage(err?.message || "Import could not be completed.");
    }
  };

  const openEditBom = (line: BOMLine | null) => {
    if (line && state.requests.some(r => r.bomId === line.id && r.status !== "Rejected")) {
      showToast("This line has active or completed transfers. Add a new BOM line instead.");
      return;
    }
    setBError("");
    setBProject(line?.project || "NXA-26-206");
    setBPanel(line?.panel || "Additional BOM");
    setBName(line?.name || "");
    setBMake(line?.make || "");
    setBModel(line?.model || "");
    setBUnit(line?.unit || "pcs");
    setBQty(String(line?.qty ?? 1));
    setBPrice(line?.unitPrice == null ? "" : String(line.unitPrice));
    setEditModal({ open: true, line });
  };

  const handleSaveBom = (e: React.FormEvent) => {
    e.preventDefault();
    setBError("");
    try {
      const qVal = Number(bQty);
      const up = bPrice === "" ? null : Number(bPrice);
      saveBomLine(
        {
          project: bProject.trim(),
          panel: bPanel.trim(),
          group: editModal.line?.group || bPanel.trim(),
          name: bName.trim(),
          description: bName.trim(),
          make: bMake.trim(),
          model: bModel.trim(),
          unit: bUnit,
          qty: qVal,
          unitPrice: up,
          lineValue: up == null ? null : qVal * up,
          source: editModal.line?.source || "Manual BOM entry"
        },
        editModal.line?.id
      );
      setEditModal({ open: false, line: null });
      showToast("BOM requirement saved. Match recalculated.");
    } catch (err: any) {
      setBError(err?.message || "Unable to save BOM requirement.");
    }
  };

  const openReuseModal = (targetMatch?: BOMMatchResult) => {
    const matchesToUse = targetMatch ? [targetMatch] : visible.filter(x => x.avail > 0);
    if (!matchesToUse.length) {
      showToast("No currently available matches.");
      return;
    }
    const allocs = matchesToUse.flatMap(x =>
      x.allocs.map(a => ({
        bom: x.b,
        item: a.item,
        qty: a.qty,
        saving: x.b.unitPrice == null ? null : a.qty * x.b.unitPrice
      }))
    );
    setReuseModal({
      open: true,
      title: targetMatch ? "Request material reuse" : "Request visible material matches",
      allocs
    });
  };

  return (
    <>
      <div className="page-heading">
        <div>
          <h1>BOM matching & reuse</h1>
          <p>Project BOMs: compare required material with available physical and demo stock.</p>
        </div>
        <div className="actions">
          <button type="button" className="btn" onClick={() => setBatchOpen(true)}>
            <Icon name="file" /> Import BOM Excel files
          </button>
          <button type="button" className="btn secondary" onClick={() => openEditBom(null)}>
            <Icon name="plus" /> Add BOM line
          </button>
          <button
            type="button"
            className="btn secondary"
            onClick={() => {
              exportCsv(
                "InventorySync_BOM_Match.csv",
                [
                  "Project",
                  "Panel",
                  "Section",
                  "Description",
                  "Item Code",
                  "Source code",
                  "Focus / SAP code",
                  "Original unit",
                  "Make",
                  "Required quantity",
                  "Unit",
                  "Unit purchase price INR",
                  "BOM line value INR",
                  "Reuse coverage",
                  "New match",
                  "Pending",
                  "Transferred",
                  "Purchase gap",
                  "New purchase avoidance INR",
                  "Status",
                  "Source"
                ],
                visible.map(x => [
                  x.b.project,
                  x.b.panel,
                  x.b.group,
                  x.b.description,
                  x.b.model,
                  x.b.sourceCode || "",
                  x.b.focusSapCode || "",
                  x.b.sourceUnit || x.b.unit,
                  x.b.make,
                  x.b.qty,
                  x.b.unit,
                  x.b.unitPrice,
                  x.b.lineValue,
                  x.avail + x.booked + x.received,
                  x.avail,
                  x.booked,
                  x.received,
                  x.purchase,
                  x.b.unitPrice == null ? null : x.saving,
                  matchStatus(x)[0],
                  x.b.source
                ])
              );
              showToast("CSV exported.");
            }}
          >
            <Icon name="download" /> Export BOM / match CSV
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => showToast("BOM checked against current reusable stock.")}
          >
            <Icon name="search" /> Run reuse check
          </button>
        </div>
      </div>

      <div className="data-note">
        <Icon name="info" />
        <div>
          Loaded three project workbooks: NXA-26-206, NXA-26-617 and NXA-26-400. Numerical source and Focus/SAP codes are
          references only, not automatic stock matches. Item Code matching uses matching unit and declared make where
          both are supplied, prefers physical stock, and reserves each quantity once.
        </div>
      </div>

      {batchOpen && (
        <div className="bom-batch" id="bomBatchPanel">
          <section className="panel">
            <div className="panel-head">
              <div>
                <h2>Import project BOM files</h2>
                <p>
                  Select one or more Excel (.xlsx) or CSV files. All material sheets are read and displayed in cards
                  below; existing stock is not changed.
                </p>
              </div>
              <button
                type="button"
                className="btn secondary small"
                onClick={() => {
                  setBatchOpen(false);
                  setBatchResults(null);
                }}
              >
                Close import
              </button>
            </div>
            <div className="panel-body">
              <div className="form-grid">
                <div className="field full">
                  <label htmlFor="bomBatchFiles">BOM workbooks (multiple files)</label>
                  <input
                    id="bomBatchFiles"
                    type="file"
                    multiple
                    disabled={batchBusy}
                    accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
                    onChange={e => {
                      const list = Array.from(e.target.files || []);
                      setBatchFiles(list);
                      if (list.length) previewFiles(list);
                      else {
                        setBatchResults(null);
                        setBatchMessage("Select your BOM workbooks to automatically read and display items in cards.");
                      }
                    }}
                  />
                </div>
              </div>
              <div className="form-actions">
                <button
                  type="button"
                  className="btn secondary"
                  onClick={() => {
                    exportCsv(
                      "InventorySync_BOM_Import_Template.csv",
                      ["Project", "Panel", "Description", "Item Code", "Make", "Unit", "Required Qty", "Unit Price"],
                      [
                        ["NXA-26-700", "PLC Panel", "Example industrial relay", "DEMO-RELAY-01", "Example make", "pcs", 4, 250],
                        ["NXA-26-700", "PLC Panel", "Example cable", "DEMO-CABLE-01", "Example make", "m", 50, ""]
                      ]
                    );
                    showToast("BOM template downloaded.");
                  }}
                >
                  <Icon name="download" /> Download Excel-ready template
                </button>
                <button type="button" className="btn" disabled={batchBusy} onClick={() => previewFiles()}>
                  <Icon name="search" /> Preview selected files
                </button>
              </div>
              <p className="subtle">
                Standard headers: Description, Item Code, Required Qty, Unit, Make, Unit Price, Project and Panel.
                Project, panel and price are optional; missing codes/prices are flagged for review. Up to 10 files, 20
                MB each.
              </p>
              <div className="inline-note" role="status">
                {batchMessage}
              </div>
              {batchResults && (
                <>
                  <div className="actions" style={{ justifyContent: "flex-start", margin: "10px 0" }}>
                    <button
                      type="button"
                      className="btn small"
                      onClick={() => {
                        const validParsed = batchResults.filter(x => x.preview);
                        setDrawerRows(validParsed.flatMap(x => x.preview!.records as ParsedBOMRecord[]));
                        setDrawerFiles(validParsed.map(x => x.file));
                        setDrawerOpen(true);
                      }}
                    >
                      <Icon name="file" /> Open Extraction & Stock Check Drawer
                    </button>
                  </div>
                  <BomCardsPreview
                    batch={batchResults}
                    onUpdateBatch={setBatchResults}
                    onConfirmImport={handleConfirmBatchImport}
                  />
                </>
              )}
            </div>
          </section>
        </div>
      )}

      <div className="metric-grid">
        <MetricCard
          label="BOM lines"
          value={num(summary.lines)}
          caption={`${summary.priced} priced lines`}
          icon="file"
          color="blue"
        />
        <MetricCard
          label="Reuse match lines"
          value={num(summary.matched)}
          caption="Matched, pending or fulfilled"
          icon="transfer"
        />
        <MetricCard
          label="Lines with purchase gap"
          value={num(summary.gaps)}
          caption="Review uncovered requirements"
          icon="alert"
          color="orange"
        />
        <MetricCard
          label="Potential + completed reuse"
          value={compact(summary.reuse)}
          caption="Known BOM purchase prices only"
          icon="wallet"
        />
      </div>

      <section className="panel table-panel">
        <div className="panel-head">
          <div>
            <h2>Project requirements</h2>
            <p>Filter by project, section, model, source/SAP code or match status.</p>
          </div>
          <button
            type="button"
            className="btn small"
            disabled={!visible.some(x => x.avail > 0)}
            onClick={() => openReuseModal()}
          >
            Request visible matches
          </button>
        </div>

        <div className="table-toolbar">
          <select
            aria-label="Project"
            value={bomProject}
            onChange={e => {
              setBomProject(e.target.value);
              setBomPanel("All panels");
            }}
          >
            {["All projects", ...projects].map(p => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
          <select aria-label="Panel" value={bomPanel} onChange={e => setBomPanel(e.target.value)}>
            {["All panels", ...panels].map(p => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
          <select aria-label="Match status" value={bomStatus} onChange={e => setBomStatus(e.target.value)}>
            {[
              "All results",
              "Reusable",
              "Match found",
              "Partial match",
              "Not in stock",
              "Item Code missing",
              "Model mapping required",
              "No eligible surplus",
              "In approval",
              "Fulfilled"
            ].map(s => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <label className="search">
            <Icon name="search" />
            <input
              placeholder="Search model, SAP code or description"
              aria-label="Search BOM"
              value={bomQuery}
              onChange={e => setBomQuery(e.target.value)}
            />
          </label>
          <div className="view-toggle" role="group" aria-label="BOM display mode">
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
                  <th>Project / panel</th>
                  <th>Item / make</th>
                  <th>Item Code / source codes</th>
                  <th>Qty</th>
                  <th>Unit price</th>
                  <th>BOM value</th>
                  <th>Reuse coverage</th>
                  <th>Purchase gap</th>
                  <th>New reuse value</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {visible.length ? (
                  visible.map(x => {
                    const st = matchStatus(x);
                    return (
                      <tr key={x.b.id}>
                        <td>
                          {x.b.project}
                          <div className="item-code">{x.b.panel}</div>
                        </td>
                        <td>
                          <div className="item-name">{x.b.name}</div>
                          <div className="item-code">{x.b.make || x.b.group || ""}</div>
                        </td>
                        <td>
                          {x.b.model ? (
                            <span className="mono">{x.b.model}</span>
                          ) : (
                            <span className="pill orange">Item Code not supplied</span>
                          )}
                          {x.b.sourceCode && <div className="item-code">Source code: {x.b.sourceCode}</div>}
                          {x.b.focusSapCode && <div className="item-code">Focus / SAP: {x.b.focusSapCode}</div>}
                        </td>
                        <td>
                          {num(x.b.qty)} {x.b.unit}
                        </td>
                        <td>{money(x.b.unitPrice)}</td>
                        <td>{money(x.b.lineValue)}</td>
                        <td>{num(x.avail + x.booked + x.received)}</td>
                        <td>{num(x.purchase)}</td>
                        <td>{x.b.unitPrice == null ? "—" : money(x.saving)}</td>
                        <td>
                          <span className={`pill ${st[1]}`}>{st[0]}</span>
                        </td>
                        <td>
                          <div className="actions" style={{ justifyContent: "flex-start" }}>
                            {x.avail > 0 && (
                              <button
                                type="button"
                                className="btn small"
                                onClick={() => openReuseModal(x)}
                              >
                                Request reuse
                              </button>
                            )}
                            <button
                              type="button"
                              className="text-button"
                              onClick={() => setDetailBom(x)}
                            >
                              Details
                            </button>
                          </div>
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
        ) : visible.length ? (
          <div className="cards-grid">
            {visible.map(x => {
              const st = matchStatus(x);
              const reuseTotal = x.avail + x.booked + x.received;
              return (
                <article className="bom-item-card" key={x.b.id}>
                  <div className="item-card-top">
                    <span className={`pill ${st[1]}`}>{st[0]}</span>
                    <span className="subtle">{x.b.project}</span>
                  </div>
                  <h4>{x.b.name}</h4>
                  <div className="bom-item-sub">
                    {x.b.panel}
                    {x.b.make ? ` · ${x.b.make}` : ""}
                  </div>
                  <div className="bom-code-row">
                    {x.b.model ? (
                      <span className="bom-code-chip">{x.b.model}</span>
                    ) : (
                      <span className="pill orange">Item Code missing</span>
                    )}
                    {x.b.sourceCode && <span className="bom-code-chip">Src: {x.b.sourceCode}</span>}
                    {x.b.focusSapCode && <span className="bom-code-chip">SAP: {x.b.focusSapCode}</span>}
                  </div>
                  <div className="item-card-stats">
                    <div>
                      <small>Required</small>
                      <strong>
                        {num(x.b.qty)} {x.b.unit}
                      </strong>
                    </div>
                    <div>
                      <small>Unit price</small>
                      <strong>{money(x.b.unitPrice)}</strong>
                    </div>
                    <div>
                      <small>BOM value</small>
                      <strong>{money(x.b.lineValue)}</strong>
                    </div>
                  </div>
                  <div className="bom-match-bar">
                    <span>
                      Reusable: <strong>{num(reuseTotal)}</strong> · Gap: <strong>{num(x.purchase)}</strong>
                    </span>
                    <div className="actions">
                      {x.avail > 0 && (
                        <button type="button" className="btn small" onClick={() => openReuseModal(x)}>
                          Request reuse
                        </button>
                      )}
                      <button type="button" className="text-button" onClick={() => setDetailBom(x)}>
                        Details
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="empty">
            <h3>No matching BOM lines</h3>
          </div>
        )}

        <div className="panel-foot">
          <span>
            {visible.length} of {state.bom.length} source lines · Priced subtotal: {money(summary.price)} (unpriced lines
            excluded)
          </span>
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Decision rule</h2>
          </div>
        </div>
        <div className="panel-body">
          <div className="flow-grid" style={{ padding: 0 }}>
            {(
              [
                ["search", "Normalised Item Code", "Preserve original codes and verify exact specifications."],
                ["layers", "Available stock", "Protect allocations and minimum reserves if set."],
                ["clipboard", "Approval", "Confirm actual availability, condition and management sign-off."],
                ["transfer", "Reuse first", "Transfer approved material; purchase remaining requirement."]
              ] as [IconName, string, string][]
            ).map(([ic, h, d]) => (
              <div className="flow-step" key={h}>
                <span className="metric-icon">
                  <Icon name={ic} />
                </span>
                <strong>{h}</strong>
                <small>{d}</small>
              </div>
            ))}
          </div>
        </div>
      </section>

      <Modal
        open={!!detailBom}
        title={detailBom ? `BOM details · ${detailBom.b.id}` : ""}
        onClose={() => setDetailBom(null)}
      >
        {detailBom && (
          <>
            <div className="details">
              <strong>
                {detailBom.b.project} · {detailBom.b.panel}
              </strong>
              <p>{detailBom.b.description}</p>
              <p>
                <strong>Item Code:</strong> {detailBom.b.model || "Not supplied"} · {detailBom.b.make || ""}
              </p>
              {detailBom.b.proposal && (
                <p>
                  <strong>Source code:</strong> {detailBom.b.sourceCode || "Not supplied"} ·{" "}
                  <strong>Focus / SAP code:</strong> {detailBom.b.focusSapCode || "Not supplied"}
                  <br />
                  <strong>Original unit:</strong> {detailBom.b.sourceUnit || detailBom.b.unit}
                </p>
              )}
              <p>
                <strong>Source:</strong> {detailBom.b.source}
              </p>
              <p>
                Required: {num(detailBom.b.qty)} {detailBom.b.unit} · Unit price: {money(detailBom.b.unitPrice)} · Line
                value: {money(detailBom.b.lineValue)}
              </p>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Stock source</th>
                    <th>Source Item Code</th>
                    <th>Candidate qty</th>
                    <th>Price</th>
                    <th>Source type</th>
                  </tr>
                </thead>
                <tbody>
                  {detailBom.candidates.length ? (
                    detailBom.candidates.map(i => (
                      <tr key={i.id}>
                        <td>{i.store}</td>
                        <td>{i.model}</td>
                        <td>{num(freeQty(i, state.items, state.requests))}</td>
                        <td>{money(i.price)}</td>
                        <td>{i.sourceType}</td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={5} className="empty">
                        No exact stock model match.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="form-actions">
              <button
                type="button"
                className="btn secondary"
                onClick={() => {
                  const target = detailBom.b;
                  setDetailBom(null);
                  openEditBom(target);
                }}
              >
                Edit BOM line
              </button>
              <button type="button" className="btn" onClick={() => setDetailBom(null)}>
                Close
              </button>
            </div>
          </>
        )}
      </Modal>

      <Modal
        open={editModal.open}
        title={editModal.line ? "Edit BOM requirement" : "Add project BOM requirement"}
        onClose={() => setEditModal({ open: false, line: null })}
      >
        <form onSubmit={handleSaveBom}>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="b-project">Project</label>
              <input id="b-project" required value={bProject} onChange={e => setBProject(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="b-panel">Panel / job</label>
              <input id="b-panel" required value={bPanel} onChange={e => setBPanel(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="b-name">Item description</label>
              <input id="b-name" required value={bName} onChange={e => setBName(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="b-make">Make</label>
              <input id="b-make" value={bMake} onChange={e => setBMake(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="b-model">Required Item Code</label>
              <input id="b-model" value={bModel} onChange={e => setBModel(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="b-unit">Unit</label>
              <select id="b-unit" value={bUnit} onChange={e => setBUnit(e.target.value)}>
                {["pcs", "m", "set", "lot", "kg"].map(u => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="b-qty">Required quantity</label>
              <input
                id="b-qty"
                type="number"
                min="0.01"
                step="any"
                required
                value={bQty}
                onChange={e => setBQty(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="b-price">BOM unit price (₹, optional)</label>
              <input
                id="b-price"
                type="number"
                min="0"
                step="any"
                value={bPrice}
                onChange={e => setBPrice(e.target.value)}
              />
            </div>
          </div>
          <p className="subtle">
            Unknown or missing models will be flagged for review; blank prices remain unpriced.
          </p>
          <div className="form-error" role="alert">
            {bError}
          </div>
          <div className="form-actions">
            <button type="button" className="btn secondary" onClick={() => setEditModal({ open: false, line: null })}>
              Cancel
            </button>
            <button type="submit" className="btn">
              Save
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={reuseModal.open}
        title={reuseModal.title}
        onClose={() => setReuseModal({ open: false, title: "", allocs: [] })}
      >
        <p>Reserve the matched quantity for Stores, Engineering and Management verification.</p>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Item</th>
                <th>Source</th>
                <th>Project / panel</th>
                <th>Qty</th>
                <th>Purchase avoidance</th>
              </tr>
            </thead>
            <tbody>
              {reuseModal.allocs.map((a, idx) => (
                <tr key={idx}>
                  <td>{a.item.name}</td>
                  <td>{a.item.store}</td>
                  <td>
                    {a.bom.project} · {a.bom.panel}
                  </td>
                  <td>
                    {num(a.qty)} {a.item.unit}
                  </td>
                  <td>{money(a.saving)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="callout">
          Confirm actual availability and condition in Stores, then verify specifications in Engineering before
          Management approval. Quotation stock is simulated; purchase avoidance uses BOM cost where supplied.
        </div>
        <div className="form-actions">
          <button
            type="button"
            className="btn secondary"
            onClick={() => setReuseModal({ open: false, title: "", allocs: [] })}
          >
            Cancel
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              const count = createReuseRequests(
                reuseModal.allocs.map(a => ({ bom: a.bom, item: a.item, qty: a.qty }))
              );
              setReuseModal({ open: false, title: "", allocs: [] });
              if (count > 0) {
                showToast("Reuse requests created. Complete Stores review first.");
                router.push("/approvals-transfers");
              }
            }}
          >
            Create {reuseModal.allocs.length} request{reuseModal.allocs.length === 1 ? "" : "s"}
          </button>
        </div>
      </Modal>
      <BomUploadDrawer
        open={drawerOpen}
        fileNames={drawerFiles}
        initialRows={drawerRows}
        onClose={() => setDrawerOpen(false)}
        onConfirmed={() => {
          setBatchResults(null);
          setBatchOpen(false);
        }}
      />
    </>
  );
}

export default function BomMatchingPage() {
  return (
    <Suspense fallback={<div className="panel-body">Loading BOM Matching…</div>}>
      <BomMatchingContent />
    </Suspense>
  );
}
