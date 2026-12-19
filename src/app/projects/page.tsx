"use client";

import React, { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BomUploadDrawer } from "@/components/BomUploadDrawer";
import { Icon } from "@/components/Icons";
import { MetricCard } from "@/components/MetricCard";
import { Modal } from "@/components/Modal";
import { useInventory } from "@/context/InventoryContext";
import { exportCsv } from "@/lib/csv";
import { compact, money, norm, num, todayISO } from "@/lib/format";
import { fileRef, parseBatchBOM, readCSVSheets, readXlsx } from "@/lib/xlsxParser";
import type { ParsedBOMRecord, ProjectRecord } from "@/types/inventory";

export default function ProjectsPage() {
  const router = useRouter();
  const {
    state,
    currentUser,
    createProject,
    updateProjectStatus,
    addProjectItem,
    deleteBomLine,
    sendBomToPurchase,
    showToast
  } = useInventory();

  const [selectedCode, setSelectedCode] = useState<string>(state.projects[0]?.code || "NXA-26-206");
  const [itemQuery, setItemQuery] = useState("");
  const [viewMode, setViewMode] = useState<"table" | "cards">("table");

  // Create Project Modal
  const [projModalOpen, setProjModalOpen] = useState(false);
  const [pCode, setPCode] = useState("");
  const [pName, setPName] = useState("");
  const [pClient, setPClient] = useState("");
  const [pOwner, setPOwner] = useState(currentUser?.name || "");
  const [pStart, setPStart] = useState(todayISO());
  const [pTarget, setPTarget] = useState(todayISO());
  const [pStatus, setPStatus] = useState<ProjectRecord["status"]>("Active");
  const [pNotes, setPNotes] = useState("");
  const [pError, setPError] = useState("");

  // Add Item to Project Modal
  const [addItemOpen, setAddItemOpen] = useState(false);
  const [pickMasterId, setPickMasterId] = useState("");
  const [iPanel, setIPanel] = useState("Control Panel");
  const [iName, setIName] = useState("");
  const [iModel, setIModel] = useState("");
  const [iMake, setIMake] = useState("");
  const [iUnit, setIUnit] = useState("pcs");
  const [iQty, setIQty] = useState("1");
  const [iPrice, setIPrice] = useState("");
  const [iDeduct, setIDeduct] = useState(true);
  const [iError, setIError] = useState("");

  // Project BOM Upload Side Drawer
  const bomFileInputRef = useRef<HTMLInputElement | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerRows, setDrawerRows] = useState<ParsedBOMRecord[]>([]);
  const [drawerFiles, setDrawerFiles] = useState<string[]>([]);

  const selectedProject =
    state.projects.find(p => p.code === selectedCode) || state.projects[0] || null;

  const projectLines = useMemo(() => {
    if (!selectedProject) return [];
    return state.bom.filter(
      b =>
        b.project.toLowerCase() === selectedProject.code.toLowerCase() &&
        (!itemQuery ||
          [b.name, b.description, b.model, b.make, b.panel].some(v =>
            String(v || "").toLowerCase().includes(itemQuery.toLowerCase())
          ))
    );
  }, [state.bom, selectedProject, itemQuery]);

  const totalKnownBomVal = useMemo(
    () => state.bom.reduce((n, b) => n + (b.lineValue ?? 0), 0),
    [state.bom]
  );

  const selectedStats = useMemo(() => {
    if (!selectedProject) return { total: 0, inStock: 0, outStock: 0, value: 0 };
    const lines = state.bom.filter(b => b.project.toLowerCase() === selectedProject.code.toLowerCase());
    let inStock = 0;
    let outStock = 0;
    for (const l of lines) {
      const avail = l.model
        ? state.items
            .filter(i => norm(i.model) === norm(l.model) && i.unit === l.unit)
            .reduce((s, i) => s + Math.max(0, i.qty), 0)
        : 0;
      if (avail >= l.qty) inStock++;
      else outStock++;
    }
    return {
      total: lines.length,
      inStock,
      outStock,
      value: lines.reduce((n, l) => n + (l.lineValue ?? 0), 0)
    };
  }, [state.bom, state.items, selectedProject]);

  const handleCreateProject = (e: React.FormEvent) => {
    e.preventDefault();
    setPError("");
    try {
      const created = createProject({
        code: pCode,
        name: pName,
        client: pClient,
        owner: pOwner || currentUser?.name || "Project Lead",
        startDate: pStart,
        targetDate: pTarget,
        status: pStatus,
        notes: pNotes
      });
      setSelectedCode(created.code);
      setProjModalOpen(false);
      setPCode("");
      setPName("");
      setPClient("");
      setPNotes("");
      showToast(`Project ${created.code} created.`);
    } catch (err: any) {
      setPError(err?.message || "Unable to create project.");
    }
  };

  const handlePickMaster = (id: string) => {
    setPickMasterId(id);
    if (!id) return;
    const found = state.items.find(x => x.id === id);
    if (!found) return;
    setIName(found.name);
    setIModel(found.model);
    setIMake(found.make || "");
    setIUnit(found.unit);
    setIPrice(String(found.price));
  };

  const projectPendingPurchaseCount = useMemo(() => {
    if (!selectedProject) return 0;
    return state.purchaseRequests.filter(
      pr =>
        pr.project.toLowerCase() === selectedProject.code.toLowerCase() &&
        pr.status === "Pending Purchase"
    ).length;
  }, [state.purchaseRequests, selectedProject]);

  const purchaseByBomId = useMemo(() => {
    const map = new Map<string, (typeof state.purchaseRequests)[number]>();
    for (const pr of state.purchaseRequests) {
      map.set(pr.bomId, pr);
    }
    return map;
  }, [state.purchaseRequests]);

  const handleSendToPurchase = (bomId: string) => {
    try {
      const { request, created } = sendBomToPurchase(bomId);
      showToast(
        created
          ? `Sent "${request.name}" to Purchase team.`
          : `Opening existing Purchase request ${request.id}.`
      );
      router.push(
        `/purchase-requests?project=${encodeURIComponent(request.project)}&focus=${encodeURIComponent(request.id)}`
      );
    } catch (err: any) {
      showToast(err?.message || "Unable to send item to Purchase team.");
    }
  };

  const handleAddItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProject) return;
    setIError("");
    try {
      const qVal = Number(iQty);
      const up = iPrice === "" ? null : Number(iPrice);
      const res = addProjectItem(
        {
          project: selectedProject.code,
          panel: iPanel.trim() || "General",
          group: iPanel.trim() || "General",
          name: iName.trim(),
          description: iName.trim(),
          model: iModel.trim(),
          make: iMake.trim(),
          qty: qVal,
          unit: iUnit,
          unitPrice: up,
          lineValue: up == null ? null : qVal * up,
          source: `Project ${selectedProject.code} · Manual entry`
        },
        iDeduct
      );
      setAddItemOpen(false);
      setPickMasterId("");
      setIName("");
      setIModel("");
      setIMake("");
      setIQty("1");
      setIPrice("");
      if (res.purchaseRequestId && res.shortfallQty > 0) {
        showToast(
          `Added item to ${selectedProject.code}. Not available in store — redirected to Purchase team.`
        );
        router.push(
          `/purchase-requests?project=${encodeURIComponent(selectedProject.code)}&focus=${encodeURIComponent(res.purchaseRequestId)}`
        );
        return;
      }
      showToast(
        res.deducted > 0
          ? `Added item to ${selectedProject.code} and reduced ${num(res.deducted)} ${iUnit} from Item Master.`
          : `Added item to ${selectedProject.code}.`
      );
    } catch (err: any) {
      setIError(err?.message || "Unable to add project item.");
    }
  };

  const handleProjectBomUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (!files.length || !selectedProject) return;
    try {
      const parsedRows: ParsedBOMRecord[] = [];
      const names: string[] = [];
      for (const f of files) {
        if (f.size > 20 * 1024 * 1024) throw Error(`File "${f.name}" exceeds 20 MB.`);
        const sheets = /\.csv$/i.test(f.name)
          ? readCSVSheets(await f.text(), "CSV item list")
          : /\.xlsx$/i.test(f.name)
            ? await readXlsx(f)
            : null;
        if (!sheets) throw Error("Only .xlsx and .csv files are supported.");
        const ref = selectedProject.code || fileRef(f.name, "bom");
        const preview = parseBatchBOM(sheets, f, ref);
        parsedRows.push(
          ...(preview.records as ParsedBOMRecord[]).map(r => ({
            ...r,
            project: selectedProject.code
          }))
        );
        names.push(f.name);
      }
      setDrawerRows(parsedRows);
      setDrawerFiles(names);
      setDrawerOpen(true);
    } catch (err: any) {
      showToast(err?.message || "Could not read BOM file.");
    } finally {
      e.target.value = "";
    }
  };

  const pickedItemMaster = state.items.find(x => x.id === pickMasterId);
  const masterAvailableForModel = iModel
    ? state.items
        .filter(i => norm(i.model) === norm(iModel) && i.unit === iUnit)
        .reduce((s, i) => s + Math.max(0, i.qty), 0)
    : 0;

  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Projects & project BOMs</h1>
          <p>
            Create engineering projects, assign items from Item Master, and upload project BOM workbooks with live
            store availability check.
          </p>
        </div>
        <div className="actions">
          <button
            type="button"
            className="btn"
            onClick={() => {
              setPError("");
              setPOwner(currentUser?.name || "");
              setProjModalOpen(true);
            }}
          >
            <Icon name="plus" /> Create project
          </button>
        </div>
      </div>

      <div className="metric-grid">
        <MetricCard
          label="Total projects"
          value={num(state.projects.length)}
          caption="Active & planning projects"
          icon="folder"
        />
        <MetricCard
          label="Active projects"
          value={num(state.projects.filter(p => p.status === "Active").length)}
          caption="Currently in execution"
          icon="check"
          color="green"
        />
        <MetricCard
          label="Total BOM items"
          value={num(state.bom.length)}
          caption="Material lines across projects"
          icon="file"
          color="blue"
        />
        <MetricCard
          label="Known BOM value"
          value={compact(totalKnownBomVal)}
          caption="Priced project materials"
          icon="wallet"
          color="orange"
        />
      </div>

      <div className="kpi-section-head">
        <h2>Select a project to manage items & BOMs</h2>
        <span>Click any project card below</span>
      </div>
      <div className="projects-grid">
        {state.projects.map(p => {
          const lines = state.bom.filter(b => b.project.toLowerCase() === p.code.toLowerCase());
          const val = lines.reduce((n, l) => n + (l.lineValue ?? 0), 0);
          const isSelected = selectedProject?.id === p.id;
          return (
            <article
              key={p.id}
              className={`project-card${isSelected ? " active" : ""}`}
              onClick={() => setSelectedCode(p.code)}
              role="button"
              tabIndex={0}
              onKeyDown={e => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setSelectedCode(p.code);
                }
              }}
            >
              <div className="item-card-top">
                <span className="mono">{p.code}</span>
                <span
                  className={`pill ${
                    p.status === "Active"
                      ? "green"
                      : p.status === "Planning"
                        ? "blue"
                        : p.status === "In Procurement"
                          ? "orange"
                          : "gray"
                  }`}
                >
                  {p.status}
                </span>
              </div>
              <h3>{p.name}</h3>
              <div className="project-card-meta">
                Client: {p.client} · Owner: {p.owner}
              </div>
              <div className="item-card-stats">
                <div>
                  <small>Items</small>
                  <strong>{num(lines.length)}</strong>
                </div>
                <div>
                  <small>Known value</small>
                  <strong>{val > 0 ? compact(val) : "—"}</strong>
                </div>
                <div>
                  <small>Target date</small>
                  <strong>{p.targetDate}</strong>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      {selectedProject && (
        <section className="panel table-panel">
          <div className="panel-head">
            <div>
              <h2>
                {selectedProject.code} · {selectedProject.name}
              </h2>
              <p>
                Client: {selectedProject.client} · Owner: {selectedProject.owner} · {selectedProject.startDate} to{" "}
                {selectedProject.targetDate}
              </p>
            </div>
            <div className="actions">
              <select
                aria-label="Project status"
                value={selectedProject.status}
                onChange={e =>
                  updateProjectStatus(selectedProject.id, e.target.value as ProjectRecord["status"])
                }
              >
                {["Planning", "Active", "In Procurement", "Completed"].map(st => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
              <input
                ref={bomFileInputRef}
                type="file"
                multiple
                accept=".xlsx,.csv"
                style={{ display: "none" }}
                onChange={handleProjectBomUpload}
              />
              <button
                type="button"
                className="btn secondary small"
                onClick={() => bomFileInputRef.current?.click()}
              >
                <Icon name="upload" /> Upload BOM in project
              </button>
              <button
                type="button"
                className="btn small"
                onClick={() => {
                  setIError("");
                  setAddItemOpen(true);
                }}
              >
                <Icon name="plus" /> Add item to project
              </button>
            </div>
          </div>

          <div className="panel-body" style={{ paddingBottom: 0 }}>
            <div className="summary-strip">
              <div>
                <small>Project items</small>
                <strong>{num(selectedStats.total)}</strong>
              </div>
              <div>
                <small>Available in Item Store</small>
                <strong>{num(selectedStats.inStock)}</strong>
              </div>
              <div>
                <small>Shortfall / Out of store</small>
                <strong>{num(selectedStats.outStock)}</strong>
              </div>
              <div>
                <small>Known project value</small>
                <strong>{selectedStats.value > 0 ? compact(selectedStats.value) : "—"}</strong>
              </div>
            </div>
          </div>

          <div className="table-toolbar">
            <label className="search">
              <Icon name="search" />
              <input
                placeholder="Search project items, Item Code, panel..."
                value={itemQuery}
                onChange={e => setItemQuery(e.target.value)}
              />
            </label>
            <Link
              href={`/bom-matching?project=${encodeURIComponent(selectedProject.code)}`}
              className="btn secondary small"
            >
              <Icon name="search" /> Open in BOM Matching
            </Link>
            <Link
              href={`/purchase-requests?project=${encodeURIComponent(selectedProject.code)}`}
              className="btn secondary small"
            >
              <Icon name="cart" /> Purchase Requests
              {projectPendingPurchaseCount > 0 ? ` (${projectPendingPurchaseCount})` : ""}
            </Link>
            <button
              type="button"
              className="btn secondary small"
              onClick={() => {
                exportCsv(
                  `Project_${selectedProject.code}_Items.csv`,
                  ["Project", "Panel", "Item", "Item Code", "Make", "Qty", "Unit", "Unit Price", "Line Value"],
                  projectLines.map(l => [
                    l.project,
                    l.panel,
                    l.name,
                    l.model,
                    l.make,
                    l.qty,
                    l.unit,
                    l.unitPrice,
                    l.lineValue
                  ])
                );
                showToast("Project items CSV exported.");
              }}
            >
              <Icon name="download" /> Export CSV
            </button>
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
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Panel / Section</th>
                    <th>Item / Description</th>
                    <th>Item Code</th>
                    <th>Make</th>
                    <th>In Item Store</th>
                    <th>Required Qty</th>
                    <th>Unit Price</th>
                    <th>Line Value</th>
                    <th>Store Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {projectLines.length ? (
                    projectLines.map(l => {
                      const inStore = l.model
                        ? state.items
                            .filter(i => norm(i.model) === norm(l.model) && i.unit === l.unit)
                            .reduce((s, i) => s + Math.max(0, i.qty), 0)
                        : 0;
                      const stLabel =
                        !l.model
                          ? "Code missing"
                          : inStore >= l.qty
                            ? "Available"
                            : inStore > 0
                              ? "Partial Stock"
                              : "Not Available";
                      const stColor =
                        stLabel === "Available" ? "green" : stLabel === "Partial Stock" ? "orange" : "red";
                      const pr = purchaseByBomId.get(l.id);

                      return (
                        <tr key={l.id}>
                          <td>{l.panel}</td>
                          <td>
                            <div className="item-name">{l.name}</div>
                            <div className="item-code">{l.source}</div>
                          </td>
                          <td className="mono">{l.model || "—"}</td>
                          <td>{l.make || "—"}</td>
                          <td>
                            {num(inStore)} {l.unit}
                          </td>
                          <td>
                            <strong>
                              {num(l.qty)} {l.unit}
                            </strong>
                          </td>
                          <td>{money(l.unitPrice)}</td>
                          <td>{money(l.lineValue)}</td>
                          <td>
                            <span className={`pill ${stColor}`}>{stLabel}</span>
                            {pr?.status === "Purchased" && (
                              <div className="item-code" style={{ marginTop: 4 }}>
                                Purchased: {money(pr.purchaseAmount ?? null)} ({pr.purchaseDate})
                              </div>
                            )}
                            {pr?.status === "Pending Purchase" && (
                              <div className="item-code" style={{ marginTop: 4 }}>
                                Sent to Purchase
                              </div>
                            )}
                          </td>
                          <td>
                            <div className="actions" style={{ justifyContent: "flex-start" }}>
                              {stLabel !== "Available" &&
                                (pr ? (
                                  <Link
                                    href={`/purchase-requests?project=${encodeURIComponent(pr.project)}&focus=${encodeURIComponent(pr.id)}`}
                                    className={`btn small${pr.status === "Purchased" ? " secondary" : ""}`}
                                  >
                                    <Icon name="cart" /> {pr.status === "Purchased" ? "View Purchase" : "Open Purchase"}
                                  </Link>
                                ) : (
                                  <button
                                    type="button"
                                    className="btn small"
                                    onClick={() => handleSendToPurchase(l.id)}
                                  >
                                    <Icon name="cart" /> Send to Purchase
                                  </button>
                                ))}
                              <button
                                type="button"
                                className="btn-icon-danger"
                                onClick={() => {
                                  try {
                                    deleteBomLine(l.id);
                                    showToast("Project item removed.");
                                  } catch (err: any) {
                                    showToast(err?.message || "Cannot delete item.");
                                  }
                                }}
                              >
                                <Icon name="trash" /> Delete
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={10} className="empty">
                        No items in this project yet. Add an item or upload a BOM workbook.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          ) : projectLines.length ? (
            <div className="cards-grid">
              {projectLines.map(l => {
                const inStore = l.model
                  ? state.items
                      .filter(i => norm(i.model) === norm(l.model) && i.unit === l.unit)
                      .reduce((s, i) => s + Math.max(0, i.qty), 0)
                  : 0;
                const stLabel =
                  !l.model
                    ? "Code missing"
                    : inStore >= l.qty
                      ? "Available"
                      : inStore > 0
                        ? "Partial Stock"
                        : "Not Available";
                const stColor =
                  stLabel === "Available" ? "green" : stLabel === "Partial Stock" ? "orange" : "red";
                const pr = purchaseByBomId.get(l.id);

                return (
                  <article className="bom-item-card" key={l.id}>
                    <div className="item-card-top">
                      <span className={`pill ${stColor}`}>{stLabel}</span>
                      <button
                        type="button"
                        className="btn-icon-danger"
                        onClick={() => {
                          try {
                            deleteBomLine(l.id);
                            showToast("Project item removed.");
                          } catch (err: any) {
                            showToast(err?.message || "Cannot delete item.");
                          }
                        }}
                      >
                        <Icon name="trash" /> Delete
                      </button>
                    </div>
                    <h4>{l.name}</h4>
                    <div className="bom-item-sub">
                      {l.panel}
                      {l.make ? ` · ${l.make}` : ""}
                    </div>
                    <div className="bom-code-row">
                      <span className="bom-code-chip">{l.model || "No Item Code"}</span>
                      {pr?.status === "Purchased" && (
                        <span className="pill green">
                          Purchased {money(pr.purchaseAmount ?? null)} · {pr.purchaseDate}
                        </span>
                      )}
                      {pr?.status === "Pending Purchase" && (
                        <span className="pill orange">Pending Purchase</span>
                      )}
                    </div>
                    <div className="item-card-stats">
                      <div>
                        <small>Required</small>
                        <strong>
                          {num(l.qty)} {l.unit}
                        </strong>
                      </div>
                      <div>
                        <small>In Item Store</small>
                        <strong>
                          {num(inStore)} {l.unit}
                        </strong>
                      </div>
                      <div>
                        <small>Line Value</small>
                        <strong>{money(l.lineValue)}</strong>
                      </div>
                    </div>
                    {stLabel !== "Available" && (
                      <div className="bom-match-bar">
                        <span>{pr ? pr.status : "Unavailable in store"}</span>
                        {pr ? (
                          <Link
                            href={`/purchase-requests?project=${encodeURIComponent(pr.project)}&focus=${encodeURIComponent(pr.id)}`}
                            className={`btn small${pr.status === "Purchased" ? " secondary" : ""}`}
                          >
                            <Icon name="cart" /> {pr.status === "Purchased" ? "View Purchase" : "Open Purchase"}
                          </Link>
                        ) : (
                          <button
                            type="button"
                            className="btn small"
                            onClick={() => handleSendToPurchase(l.id)}
                          >
                            <Icon name="cart" /> Send to Purchase
                          </button>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="empty">No items in this project yet.</div>
          )}

          <div className="panel-foot">
            <span>
              {projectLines.length} item(s) in {selectedProject.code}
            </span>
          </div>
        </section>
      )}

      {/* Create Project Modal */}
      <Modal open={projModalOpen} title="Create new project" onClose={() => setProjModalOpen(false)}>
        <form onSubmit={handleCreateProject}>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="p-code">Project code *</label>
              <input
                id="p-code"
                required
                placeholder="e.g. NXA-26-850"
                value={pCode}
                onChange={e => setPCode(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="p-status">Status</label>
              <select
                id="p-status"
                value={pStatus}
                onChange={e => setPStatus(e.target.value as ProjectRecord["status"])}
              >
                {["Planning", "Active", "In Procurement", "Completed"].map(st => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
            <div className="field full">
              <label htmlFor="p-name">Project name *</label>
              <input
                id="p-name"
                required
                placeholder="e.g. Boiler Control & MCC Package"
                value={pName}
                onChange={e => setPName(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="p-client">Client / Customer</label>
              <input
                id="p-client"
                placeholder="Client name"
                value={pClient}
                onChange={e => setPClient(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="p-owner">Project owner</label>
              <input id="p-owner" value={pOwner} onChange={e => setPOwner(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="p-start">Start date</label>
              <input id="p-start" type="date" value={pStart} onChange={e => setPStart(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="p-target">Target date</label>
              <input id="p-target" type="date" value={pTarget} onChange={e => setPTarget(e.target.value)} />
            </div>
            <div className="field full">
              <label htmlFor="p-notes">Notes</label>
              <textarea id="p-notes" value={pNotes} onChange={e => setPNotes(e.target.value)} />
            </div>
          </div>
          <div className="form-error" role="alert">
            {pError}
          </div>
          <div className="form-actions">
            <button type="button" className="btn secondary" onClick={() => setProjModalOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn">
              <Icon name="check" /> Create project
            </button>
          </div>
        </form>
      </Modal>

      {/* Add Item to Project Modal */}
      <Modal
        open={addItemOpen}
        title={selectedProject ? `Add item to ${selectedProject.code}` : "Add project item"}
        onClose={() => setAddItemOpen(false)}
      >
        <form onSubmit={handleAddItem}>
          <div className="form-grid">
            <div className="field full">
              <label htmlFor="pi-pick">Pick from Item Master (optional — auto-fills details)</label>
              <select
                id="pi-pick"
                value={pickMasterId}
                onChange={e => handlePickMaster(e.target.value)}
              >
                <option value="">-- Enter custom item or pick from Item Master --</option>
                {state.items.map(i => (
                  <option key={i.id} value={i.id}>
                    {i.name} · {i.model} · {i.store} ({num(i.qty)} {i.unit} available)
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="pi-panel">Panel / Section</label>
              <input id="pi-panel" required value={iPanel} onChange={e => setIPanel(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="pi-model">Item Code / Model</label>
              <input id="pi-model" value={iModel} onChange={e => setIModel(e.target.value)} />
            </div>
            <div className="field full">
              <label htmlFor="pi-name">Item description *</label>
              <input id="pi-name" required value={iName} onChange={e => setIName(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="pi-make">Make</label>
              <input id="pi-make" value={iMake} onChange={e => setIMake(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="pi-unit">Unit</label>
              <select id="pi-unit" value={iUnit} onChange={e => setIUnit(e.target.value)}>
                {["pcs", "m", "set", "lot", "kg"].map(u => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="pi-qty">Required quantity *</label>
              <input
                id="pi-qty"
                type="number"
                min="0.01"
                step="any"
                required
                value={iQty}
                onChange={e => setIQty(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="pi-price">Unit price (₹, optional)</label>
              <input
                id="pi-price"
                type="number"
                min="0"
                step="any"
                value={iPrice}
                onChange={e => setIPrice(e.target.value)}
              />
            </div>
          </div>

          {(pickedItemMaster || iModel) && (
            <div className="details" style={{ marginTop: 12 }}>
              <strong>Item Master availability:</strong> {num(masterAvailableForModel)} {iUnit} currently in store
              for code <span className="mono">{iModel || "—"}</span>.
            </div>
          )}

          <label className="check-line">
            <input type="checkbox" checked={iDeduct} onChange={e => setIDeduct(e.target.checked)} />
            <span>
              Deduct matched available quantity from Item Master on save (records movement in Stores history).
            </span>
          </label>

          <div className="form-error" role="alert">
            {iError}
          </div>
          <div className="form-actions">
            <button type="button" className="btn secondary" onClick={() => setAddItemOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn">
              <Icon name="check" /> Add to project
            </button>
          </div>
        </form>
      </Modal>

      {/* Project BOM Upload Side Drawer */}
      <BomUploadDrawer
        open={drawerOpen}
        fileNames={drawerFiles}
        initialRows={drawerRows}
        targetProjectCode={selectedProject?.code}
        onClose={() => setDrawerOpen(false)}
      />
    </>
  );
}
