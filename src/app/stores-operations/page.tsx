"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Icon, type IconName } from "@/components/Icons";
import { MetricCard } from "@/components/MetricCard";
import { Modal } from "@/components/Modal";
import { useInventory } from "@/context/InventoryContext";
import { exportCsv } from "@/lib/csv";
import {
  incomingMatches,
  missingQuality,
  money,
  norm,
  num,
  outstandingBOM,
  qualityStatus,
  QUALITY_TYPES,
  uid
} from "@/lib/format";
import type { IntakeRecord, InventoryItem, QualityDoc, QualityDocKind } from "@/types/inventory";

const QUALITY_FILE_MAX = 1024 * 1024;
const QUALITY_TOTAL_MAX = 2 * 1024 * 1024;

function readQualityFile(file: File, kind: QualityDocKind): Promise<QualityDoc> {
  return new Promise((resolve, reject) => {
    const ext = file.name.toLowerCase().split(".").pop() || "";
    const types: Record<string, string> = { pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png" };
    const mime = types[ext];
    if (!mime || (file.type && file.type !== mime)) {
      return reject(Error("Upload PDF, JPG or PNG documents only: " + file.name));
    }
    if (!file.size || file.size > QUALITY_FILE_MAX) {
      return reject(Error("Each document must be non-empty and no larger than 1 MB: " + file.name));
    }
    const r = new FileReader();
    r.onerror = () => reject(Error("Could not read " + file.name));
    r.onload = () => {
      const data = String(r.result).split(",")[1];
      if (!data) return reject(Error("Could not read " + file.name));
      resolve({ id: uid("QD"), kind, name: file.name, mime, size: file.size, data: `data:${mime};base64,${data}` });
    };
    r.readAsDataURL(file);
  });
}

function StoresOperationsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const {
    state,
    registerIntake,
    attachIntakeDocs,
    inspectIntake,
    recordOutboundMovement,
    showToast
  } = useInventory();

  const physical = state.items.filter(i => i.sourceType === "Actual stock");
  const movements = state.ledger
    .filter(l => l.sourceType === "Actual stock" || (l.itemId && physical.some(i => i.id === l.itemId)))
    .slice()
    .reverse();

  const pending = state.intakes.filter(x => x.status === "Pending inspection");
  const reviewed = state.intakes.filter(x => x.status !== "Pending inspection");
  const passed = reviewed.filter(x => x.usable > 0);
  const rejectedList = reviewed.filter(x => x.rejected > 0);

  // Movement / Receive Modal
  const [movementModalOpen, setMovementModalOpen] = useState(false);
  const [movType, setMovType] = useState<"Receipt" | "Return" | "Issue" | "Reject">("Return");
  const [movItemId, setMovItemId] = useState("");
  const [movQty, setMovQty] = useState("1");
  const [movProject, setMovProject] = useState("NXA-26-206");
  const [movRef, setMovRef] = useState("");
  const [movActor, setMovActor] = useState("Stores officer");
  const [testReq, setTestReq] = useState("");
  const [calReq, setCalReq] = useState("");
  const [testFiles, setTestFiles] = useState<File[]>([]);
  const [calFiles, setCalFiles] = useState<File[]>([]);
  const [movVerified, setMovVerified] = useState(false);
  const [movError, setMovError] = useState("");

  // Inspect Modal
  const [inspectTarget, setInspectTarget] = useState<IntakeRecord | null>(null);
  const [insUsable, setInsUsable] = useState("0");
  const [insActor, setInsActor] = useState("Stores inspector");
  const [insReason, setInsReason] = useState("");
  const [insVerify, setInsVerify] = useState(false);
  const [insQualVerify, setInsQualVerify] = useState(false);
  const [insError, setInsError] = useState("");

  // Quality Docs Modal
  const [docsTarget, setDocsTarget] = useState<IntakeRecord | null>(null);
  const [attachTestFiles, setAttachTestFiles] = useState<File[]>([]);
  const [attachCalFiles, setAttachCalFiles] = useState<File[]>([]);
  const [docsError, setDocsError] = useState("");

  // Match Candidates Modal
  const [matchTargetItem, setMatchTargetItem] = useState<InventoryItem | null>(null);

  const openMovementModal = (
    defaultType: "Receipt" | "Return" | "Issue" | "Reject" = "Return",
    defaultItemId = "",
    defaultQty = 1,
    isSample = false
  ) => {
    setMovError("");
    setMovType(defaultType);
    setMovItemId(defaultItemId || physical[0]?.id || "");
    setMovQty(String(defaultQty));
    setMovProject(defaultItemId ? "NXA-26-206" : "");
    setMovRef(
      isSample
        ? `${defaultType === "Receipt" ? "GRN-DEMO-" : "RET-DEMO-"}${String(state.intakes.length + 1).padStart(3, "0")}`
        : defaultType === "Issue" || defaultType === "Reject"
          ? "DEMO-MOVEMENT"
          : ""
    );
    setMovActor("Stores officer");
    setTestReq(isSample ? "no" : "");
    setCalReq(isSample ? "no" : "");
    setTestFiles([]);
    setCalFiles([]);
    setMovVerified(false);
    setMovementModalOpen(true);
  };

  useEffect(() => {
    if (searchParams.get("movement") === "1" && physical.length) {
      openMovementModal("Receipt", "", 1, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const handleMovementSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMovError("");
    try {
      const qVal = Number(movQty);
      const isIncoming = movType === "Receipt" || movType === "Return";
      if (isIncoming) {
        if ((testReq !== "yes" && testReq !== "no") || (calReq !== "yes" && calReq !== "no")) {
          throw Error("Confirm whether test report and calibration certificate are required.");
        }
        const docs: QualityDoc[] = [];
        for (const f of testFiles) docs.push(await readQualityFile(f, "test"));
        for (const f of calFiles) docs.push(await readQualityFile(f, "calibration"));
        const totalSize =
          state.intakes.reduce((n, x) => n + (x.qualityDocs || []).reduce((v, d) => v + d.size, 0), 0) +
          docs.reduce((n, d) => n + d.size, 0);
        if (totalSize > QUALITY_TOTAL_MAX) {
          throw Error("Demo file storage limit (2 MB) reached. Use smaller files.");
        }
        registerIntake({
          itemId: movItemId,
          type: movType,
          qty: qVal,
          project: movProject.trim(),
          reference: movRef.trim(),
          receiver: movActor.trim(),
          qualityRequirements: { test: testReq === "yes", calibration: calReq === "yes" },
          qualityDocs: docs
        });
        setMovementModalOpen(false);
        showToast("Incoming goods registered with receipt documents. Usable stock is unchanged until inspection.");
      } else {
        recordOutboundMovement(movItemId, movType, qVal, movProject.trim() || "General", movRef.trim(), movActor.trim());
        setMovementModalOpen(false);
        showToast("InventorySync updated. Verified material movement recorded.");
      }
    } catch (err: any) {
      setMovError(err?.message || "Unable to register movement.");
    }
  };

  const handleInspectSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inspectTarget) return;
    setInsError("");
    try {
      const res = inspectIntake(inspectTarget.id, Number(insUsable), insActor.trim(), insReason.trim(), insQualVerify);
      setInspectTarget(null);
      showToast(
        `${num(res.usable)} ${inspectTarget.unit} added to usable stock; ${num(res.rejected)} excluded.`
      );
    } catch (err: any) {
      setInsError(err?.message || "Inspection failed.");
    }
  };

  const handleAttachDocs = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!docsTarget) return;
    setDocsError("");
    try {
      const docs: QualityDoc[] = [];
      for (const f of attachTestFiles) docs.push(await readQualityFile(f, "test"));
      for (const f of attachCalFiles) docs.push(await readQualityFile(f, "calibration"));
      if (!docs.length) throw Error("Select at least one document.");
      attachIntakeDocs(docsTarget.id, docs);
      setDocsTarget(null);
      setAttachTestFiles([]);
      setAttachCalFiles([]);
      showToast("Documents attached to receipt. Stores verification is still required.");
    } catch (err: any) {
      setDocsError(err?.message || "Unable to attach documents.");
    }
  };

  const downloadDoc = (doc: QualityDoc) => {
    const bytes = Uint8Array.from(atob(doc.data.split(",")[1]), c => c.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: doc.mime }));
    const a = document.createElement("a");
    a.href = url;
    a.download = doc.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    showToast("Document download started.");
  };

  const intakeItemObj = (x: IntakeRecord) =>
    physical.find(
      i => i.id === x.itemId && norm(i.model) === norm(x.model) && i.store === x.store && i.unit === x.unit
    );

  const inspectItem = inspectTarget ? intakeItemObj(inspectTarget) : undefined;
  const inspectMatches = inspectItem ? incomingMatches(inspectItem, state.bom, state.requests) : { exact: [], similar: [] };

  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Stores Operations</h1>
          <p>Receive, inspect, return and issue materials in one workspace.</p>
        </div>
        <div className="actions">
          <button type="button" className="btn" onClick={() => openMovementModal("Return")}>
            <Icon name="plus" /> Register incoming goods
          </button>
          <button type="button" className="btn secondary" onClick={() => openMovementModal("Issue")}>
            <Icon name="transfer" /> Material outward / issue
          </button>
          <button type="button" className="btn secondary" onClick={() => openMovementModal("Receipt")}>
            <Icon name="layers" /> Other movement
          </button>
        </div>
      </div>

      <div className="stores-process panel">
        <div className="panel-head">
          <div>
            <h2>Receive · inspect · issue · record</h2>
            <p>One controlled process for incoming, returned and outward material.</p>
          </div>
        </div>
        <div className="process-grid">
          {(
            [
              ["box", "Receipt / return", "Register GRN or return reference and attach applicable test reports or calibration certificates."],
              ["clipboard", "Stores inspection", "Verify Item Code, condition, test results and certificate validity; release only passed quantities."],
              ["transfer", "Issue / reuse", "Issue verified stock or identify matching BOM requirements and approve reuse."],
              ["wallet", "Reporting", "Track verified material movements, stock valuation and rejected stock."]
            ] as [IconName, string, string][]
          ).map(([ic, h, d]) => (
            <div key={h}>
              <span className="metric-icon">
                <Icon name={ic} />
              </span>
              <strong>{h}</strong>
              <small>{d}</small>
            </div>
          ))}
        </div>
      </div>

      <div className="metric-grid">
        <MetricCard label="Physical stock records" value={num(physical.length)} caption="Based on opening warehouse snapshot" icon="box" />
        <MetricCard label="Recorded movements" value={num(movements.length)} caption="Verified movement entries" icon="transfer" color="blue" />
        <MetricCard
          label="Material receipts / returns"
          value={num(movements.filter(l => ["Receipt", "Return"].includes(l.type)).length)}
          caption="Accepted incoming movements"
          icon="clipboard"
          color="orange"
        />
        <MetricCard
          label="Material outward"
          value={num(movements.filter(l => ["Issue", "Transfer"].includes(l.type)).length)}
          caption="Verified issues and transfers"
          icon="check"
        />
      </div>

      <section className="panel ops-sample">
        <div>
          <h2>Try a receipt or site return</h2>
          <p>
            Register 2 units of the SCALANCE XB005 switch, inspect condition and reusable quantity, identify matching
            project materials, then post only passed units to InventorySync.
          </p>
          <small>Example transaction only; no live inventory is modified.</small>
        </div>
        <div className="actions">
          <button type="button" className="btn" onClick={() => openMovementModal("Receipt", "SS-0023", 2, true)}>
            <Icon name="plus" /> Record sample receipt
          </button>
          <button type="button" className="btn secondary" onClick={() => openMovementModal("Return", "SS-0023", 2, true)}>
            Try sample site return
          </button>
        </div>
      </section>

      <div id="incoming-inspection" className="stores-inspection">
        <div className="metric-grid">
          <MetricCard label="Pending inspection" value={num(pending.length)} caption="Not available for issue" icon="clipboard" color="orange" />
          <MetricCard label="Reviewed intake records" value={num(reviewed.length)} caption="Stores inspection complete" icon="check" color="blue" />
          <MetricCard label="Usable goods accepted" value={num(passed.length)} caption="Records with passed quantity" icon="box" />
          <MetricCard label="Rejected / non-reusable" value={num(rejectedList.length)} caption="Records with excluded quantity" icon="alert" color="red" />
        </div>

        <section className="panel table-panel">
          <div className="panel-head">
            <div>
              <h2>Incoming Goods / Returns · inspection register</h2>
              <p>Register received goods, evaluate conditions and documents, and identify matching project requirements.</p>
            </div>
            <button
              type="button"
              className="btn secondary small"
              onClick={() => {
                exportCsv(
                  "InventorySync_Incoming_Inspection.csv",
                  ["Intake ID", "Date", "Type", "Item", "Item Code", "Store", "Unit", "Source", "Document", "Received", "Reusable", "Non-reusable", "Status", "Receiver", "Inspector", "Inspection notes"],
                  state.intakes.map(x => [x.id, x.date, x.type, x.name, x.model, x.store, x.unit, x.project, x.reference, x.qty, x.usable, x.rejected, x.status, x.receiver, x.inspector || "", x.reason || ""])
                );
                showToast("Inspection register exported.");
              }}
            >
              <Icon name="download" /> Export inspection register
            </button>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Intake / type</th>
                  <th>Item / Item Code</th>
                  <th>Source / document</th>
                  <th>Quality documents</th>
                  <th>Received</th>
                  <th>Reusable</th>
                  <th>Non-reusable</th>
                  <th>Project requirements</th>
                  <th>Result</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {state.intakes.length ? (
                  state.intakes
                    .slice()
                    .reverse()
                    .map(x => {
                      const itemObj = intakeItemObj(x);
                      const m = itemObj ? incomingMatches(itemObj, state.bom, state.requests) : { exact: [], similar: [] };
                      const miss = missingQuality(x);
                      return (
                        <tr key={x.id}>
                          <td>
                            <strong>{x.id}</strong>
                            <div className="item-code">
                              {x.date} · {x.type}
                            </div>
                          </td>
                          <td>
                            <div className="item-name">{x.name}</div>
                            <div className="mono">{x.model}</div>
                            <div className="item-code">{x.store}</div>
                          </td>
                          <td>
                            {x.project}
                            <div className="item-code">{x.reference}</div>
                          </td>
                          <td>
                            <span className={`pill ${miss.length ? "orange" : x.qualityVerified ? "green" : "blue"}`}>
                              {qualityStatus(x)}
                            </span>
                            <div className="item-code">{x.qualityDocs?.length || 0} file(s)</div>
                            <button
                              type="button"
                              className="btn secondary small"
                              onClick={() => {
                                setDocsError("");
                                setAttachTestFiles([]);
                                setAttachCalFiles([]);
                                setDocsTarget(x);
                              }}
                            >
                              {x.status === "Pending inspection" ? "Manage documents" : "View documents"}
                            </button>
                          </td>
                          <td>
                            {num(x.qty)} {x.unit}
                          </td>
                          <td>{x.status === "Pending inspection" ? "—" : `${num(x.usable)} ${x.unit}`}</td>
                          <td>{x.status === "Pending inspection" ? "—" : `${num(x.rejected)} ${x.unit}`}</td>
                          <td>
                            {m.exact.length} exact · {m.similar.length} possible
                          </td>
                          <td>
                            <span
                              className={`pill ${
                                x.status === "Reusable" ? "green" : x.status === "Not reusable" ? "red" : "orange"
                              }`}
                            >
                              {x.status}
                            </span>
                            {x.reason && <div className="item-code">{x.reason}</div>}
                          </td>
                          <td>
                            {x.status === "Pending inspection" ? (
                              <button
                                type="button"
                                className="btn small"
                                onClick={() => {
                                  setInsError("");
                                  setInsUsable(String(x.qty));
                                  setInsActor("Stores inspector");
                                  setInsReason("");
                                  setInsVerify(false);
                                  setInsQualVerify(false);
                                  setInspectTarget(x);
                                }}
                              >
                                Evaluate condition
                              </button>
                            ) : x.usable > 0 && itemObj ? (
                              <button
                                type="button"
                                className="btn secondary small"
                                onClick={() => setMatchTargetItem(itemObj)}
                              >
                                Check project reuse
                              </button>
                            ) : (
                              "Excluded from stock"
                            )}
                          </td>
                        </tr>
                      );
                    })
                ) : (
                  <tr>
                    <td colSpan={10} className="empty">
                      No incoming goods registered. Try the sample site return or record a real demo entry.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        <div className="data-note">
          <Icon name="info" />
          <div>
            Non-reusable goods are not added to usable inventory or BOM availability. All entries here are browser-local
            simulations.
          </div>
        </div>
      </div>

      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Verified material movement history</h2>
            <p>All quantities are local to this demo. This history displays verified physical movements.</p>
          </div>
          <button
            type="button"
            className="btn secondary small"
            onClick={() => {
              exportCsv(
                "InventorySync_Movement_History.csv",
                ["Date", "Type", "Item Code", "From", "To", "Quantity", "Unit", "Stock movement value INR", "Purchase avoidance INR", "Notes"],
                state.ledger.map(l => [l.date, l.type, l.model, l.from, l.to, l.qty, l.unit, l.value, l.avoidance ?? "", l.note])
              );
              showToast("Movement history exported.");
            }}
          >
            <Icon name="download" /> Export movement history
          </button>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Movement ID</th>
                <th>Date</th>
                <th>Type</th>
                <th>Material / reference</th>
                <th>Stock change</th>
                <th>From / to</th>
                <th>Movement value</th>
              </tr>
            </thead>
            <tbody>
              {movements.length ? (
                movements.map(l => (
                  <tr key={l.ref}>
                    <td>{l.ref}</td>
                    <td>{l.date}</td>
                    <td>
                      <span
                        className={`pill ${
                          ["Receipt", "Return"].includes(l.type)
                            ? "green"
                            : ["Issue", "Reject", "Transfer"].includes(l.type)
                              ? "orange"
                              : "blue"
                        }`}
                      >
                        {l.type}
                      </span>
                    </td>
                    <td>
                      <div className="mono">{l.model}</div>
                      <div className="item-code">{l.note}</div>
                    </td>
                    <td>
                      {l.delta > 0 ? "+" : ""}
                      {num(l.delta)} {l.unit}
                    </td>
                    <td>
                      {l.from || "—"} / {l.to || "—"}
                    </td>
                    <td>{money(l.value)}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={7} className="empty">
                    No physical movements recorded. Start with the sample receipt.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Register Movement / Incoming Goods Modal */}
      <Modal
        open={movementModalOpen}
        title={movType === "Issue" || movType === "Reject" ? "Record Stores movement" : "Register incoming goods for inspection"}
        onClose={() => setMovementModalOpen(false)}
      >
        <form onSubmit={handleMovementSubmit}>
          <p className="inline-note">
            Incoming receipts and returns enter the Stores inspection queue. Verified outbound issues and rejects update
            stock directly.
          </p>
          <div className="form-grid">
            <div className="field full">
              <label htmlFor="m-item">Physical item / Item Code</label>
              <select id="m-item" value={movItemId} onChange={e => setMovItemId(e.target.value)}>
                {physical.map(i => (
                  <option key={i.id} value={i.id}>
                    {i.name} · {i.model} · {i.store} ({i.unit})
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="m-type">Movement type</label>
              <select id="m-type" value={movType} onChange={e => setMovType(e.target.value as any)}>
                {["Receipt", "Return", "Issue", "Reject"].map(t => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="m-qty">Quantity (in item unit)</label>
              <input id="m-qty" type="number" min="0.01" step="any" required value={movQty} onChange={e => setMovQty(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="m-proj">Project site / supplier / source</label>
              <input id="m-proj" required value={movProject} onChange={e => setMovProject(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="m-ref">GRN / issue / return reference</label>
              <input id="m-ref" required value={movRef} onChange={e => setMovRef(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="m-actor">Stores receiver / verifier (demo)</label>
              <input id="m-actor" required value={movActor} onChange={e => setMovActor(e.target.value)} />
            </div>

            {(movType === "Receipt" || movType === "Return") && (
              <div className="field full quality-fields">
                <h3>Receipt quality documents</h3>
                <p className="subtle">
                  Select whether these documents are required for this material. Upload PDF, JPG or PNG files (max 1 MB
                  each).
                </p>
                <div className="form-grid">
                  <div className="field">
                    <label htmlFor="t-req">Test report requirement</label>
                    <select id="t-req" required value={testReq} onChange={e => setTestReq(e.target.value)}>
                      <option value="">Select applicability</option>
                      <option value="yes">Required</option>
                      <option value="no">Not required</option>
                    </select>
                    <label htmlFor="t-files">Upload test report(s)</label>
                    <input
                      id="t-files"
                      type="file"
                      multiple
                      accept=".pdf,.jpg,.jpeg,.png"
                      onChange={e => setTestFiles(Array.from(e.target.files || []))}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="c-req">Calibration certificate requirement</label>
                    <select id="c-req" required value={calReq} onChange={e => setCalReq(e.target.value)}>
                      <option value="">Select applicability</option>
                      <option value="yes">Required</option>
                      <option value="no">Not required</option>
                    </select>
                    <label htmlFor="c-files">Upload calibration certificate(s)</label>
                    <input
                      id="c-files"
                      type="file"
                      multiple
                      accept=".pdf,.jpg,.jpeg,.png"
                      onChange={e => setCalFiles(Array.from(e.target.files || []))}
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          <label className="check-line">
            <input type="checkbox" required checked={movVerified} onChange={e => setMovVerified(e.target.checked)} />
            <span>Confirm the physical receipt or outbound movement and supporting record (simulation).</span>
          </label>
          <div className="form-error" role="alert">
            {movError}
          </div>
          <div className="form-actions">
            <button type="button" className="btn secondary" onClick={() => setMovementModalOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn">
              Register
            </button>
          </div>
        </form>
      </Modal>

      {/* Evaluate Inspection Modal */}
      <Modal
        open={!!inspectTarget}
        title={inspectTarget ? `Stores inspection · ${inspectTarget.id}` : ""}
        onClose={() => setInspectTarget(null)}
      >
        {inspectTarget && inspectItem && (
          <form onSubmit={handleInspectSubmit}>
            <div className="details">
              <strong>{inspectItem.name}</strong>
              <p>
                Item code: {inspectItem.model} · {inspectItem.store}
                <br />
                Received:{" "}
                <strong>
                  {num(inspectTarget.qty)} {inspectTarget.unit}
                </strong>{" "}
                · {inspectTarget.project} · {inspectTarget.reference}
              </p>
              <p>
                Current on-hand record: {num(inspectItem.qty)} {inspectItem.unit}
              </p>
            </div>

            <div className="intake-match">
              <strong>
                Open project requirements · {inspectMatches.exact.length} exact / {inspectMatches.similar.length}{" "}
                possible similar
              </strong>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Project / section</th>
                      <th>Required item</th>
                      <th>Outstanding</th>
                      <th>Match type</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      ...inspectMatches.exact.map(b => ({ b, label: "Exact item code match", color: "green" })),
                      ...inspectMatches.similar.map(b => ({
                        b,
                        label: "Possible similar description · Engineering review",
                        color: "orange"
                      }))
                    ]
                      .slice(0, 6)
                      .map(({ b, label, color }) => (
                        <tr key={b.id}>
                          <td>
                            {b.project} · {b.panel}
                          </td>
                          <td>
                            {b.name}
                            <div className="item-code">{b.model || "Code mapping required"}</div>
                          </td>
                          <td>
                            {num(outstandingBOM(b, state.requests))} {b.unit}
                          </td>
                          <td>
                            <span className={`pill ${color}`}>{label}</span>
                          </td>
                        </tr>
                      ))}
                    {inspectMatches.exact.length === 0 && inspectMatches.similar.length === 0 && (
                      <tr>
                        <td colSpan={4} className="empty">
                          No matching open requirement identified.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="form-grid">
              <div className="field">
                <label htmlFor="ins-usable">Reusable / passed quantity</label>
                <input
                  id="ins-usable"
                  type="number"
                  min="0"
                  max={inspectTarget.qty}
                  step="any"
                  required
                  value={insUsable}
                  onChange={e => setInsUsable(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="ins-actor">Stores evaluator (demo)</label>
                <input id="ins-actor" required value={insActor} onChange={e => setInsActor(e.target.value)} />
              </div>
              <div className="field full">
                <label htmlFor="ins-reason">Condition, test result and disposition of failed quantity</label>
                <textarea
                  id="ins-reason"
                  required
                  placeholder="e.g. Visual & functional check passed; reject damaged units to separate hold area."
                  value={insReason}
                  onChange={e => setInsReason(e.target.value)}
                />
              </div>
            </div>

            <label className="check-line">
              <input type="checkbox" required checked={insVerify} onChange={e => setInsVerify(e.target.checked)} />
              <span>
                Stores checked Item Code, quantity, physical / functional condition, specification and supporting record.
              </span>
            </label>
            {(inspectTarget.qualityDocs?.length || 0) > 0 && (
              <label className="check-line">
                <input type="checkbox" checked={insQualVerify} onChange={e => setInsQualVerify(e.target.checked)} />
                <span>I checked the attached reports / certificates against Item Code and validity.</span>
              </label>
            )}
            <div className="form-error" role="alert">
              {insError}
            </div>
            <div className="form-actions">
              <button type="button" className="btn secondary" onClick={() => setInspectTarget(null)}>
                Cancel
              </button>
              <button type="submit" className="btn">
                Approve inspection result
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Quality Documents Modal */}
      <Modal
        open={!!docsTarget}
        title={docsTarget ? `Receipt documents · ${docsTarget.id}` : ""}
        onClose={() => setDocsTarget(null)}
      >
        {docsTarget && (
          <div>
            <div className="details">
              <strong>Test reports & calibration certificates</strong>
              <p>{qualityStatus(docsTarget)}</p>
              {QUALITY_TYPES.map(([k, label]) => (
                <div key={k}>
                  <strong>{label}:</strong> {docsTarget.qualityRequirements?.[k] ? "Required" : "Not required"} ·{" "}
                  {(docsTarget.qualityDocs || []).filter(d => d.kind === k).length} attached
                </div>
              ))}
              {(docsTarget.qualityDocs || []).map(d => (
                <div className="quality-doc-row" key={d.id}>
                  <span>
                    {d.name} · {Math.ceil(d.size / 1024)} KB
                  </span>
                  <button type="button" className="btn secondary small" onClick={() => downloadDoc(d)}>
                    <Icon name="download" /> Download
                  </button>
                </div>
              ))}
            </div>
            {docsTarget.status === "Pending inspection" && (
              <form onSubmit={handleAttachDocs}>
                <div className="quality-fields">
                  <h3>Attach additional documents</h3>
                  <div className="form-grid">
                    <div className="field">
                      <label htmlFor="att-t">Upload test report(s)</label>
                      <input
                        id="att-t"
                        type="file"
                        multiple
                        accept=".pdf,.jpg,.jpeg,.png"
                        onChange={e => setAttachTestFiles(Array.from(e.target.files || []))}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="att-c">Upload calibration certificate(s)</label>
                      <input
                        id="att-c"
                        type="file"
                        multiple
                        accept=".pdf,.jpg,.jpeg,.png"
                        onChange={e => setAttachCalFiles(Array.from(e.target.files || []))}
                      />
                    </div>
                  </div>
                </div>
                <div className="form-error" role="alert">
                  {docsError}
                </div>
                <div className="form-actions">
                  <button type="button" className="btn secondary" onClick={() => setDocsTarget(null)}>
                    Close
                  </button>
                  <button type="submit" className="btn">
                    Attach documents
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </Modal>

      {/* Match Candidates Modal */}
      <Modal
        open={!!matchTargetItem}
        title="Project reuse candidates"
        onClose={() => setMatchTargetItem(null)}
      >
        {matchTargetItem && (
          <>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Project / section</th>
                    <th>Required item</th>
                    <th>Outstanding</th>
                    <th>Match type</th>
                  </tr>
                </thead>
                <tbody>
                  {incomingMatches(matchTargetItem, state.bom, state.requests).exact.map(b => (
                    <tr key={b.id}>
                      <td>
                        {b.project} · {b.panel}
                      </td>
                      <td>{b.name}</td>
                      <td>
                        {num(outstandingBOM(b, state.requests))} {b.unit}
                      </td>
                      <td>
                        <span className="pill green">Exact item code match</span>
                      </td>
                    </tr>
                  ))}
                  {incomingMatches(matchTargetItem, state.bom, state.requests).similar.map(b => (
                    <tr key={b.id}>
                      <td>
                        {b.project} · {b.panel}
                      </td>
                      <td>{b.name}</td>
                      <td>
                        {num(outstandingBOM(b, state.requests))} {b.unit}
                      </td>
                      <td>
                        <span className="pill orange">Possible similar</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="form-actions">
              <button
                type="button"
                className="btn"
                onClick={() => {
                  const model = matchTargetItem.model;
                  setMatchTargetItem(null);
                  router.push(`/bom-matching?query=${encodeURIComponent(model)}`);
                }}
              >
                Review live BOM matching
              </button>
              <button type="button" className="btn secondary" onClick={() => setMatchTargetItem(null)}>
                Close
              </button>
            </div>
          </>
        )}
      </Modal>
    </>
  );
}

export default function StoresOperationsPage() {
  return (
    <Suspense fallback={<div className="panel-body">Loading Stores Operations…</div>}>
      <StoresOperationsContent />
    </Suspense>
  );
}
