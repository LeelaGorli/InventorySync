"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/Icons";
import { MetricCard } from "@/components/MetricCard";
import { Modal } from "@/components/Modal";
import { useInventory } from "@/context/InventoryContext";
import { money, num } from "@/lib/format";
import type { TransferRequest } from "@/types/inventory";

export default function ApprovalsTransfersPage() {
  const { state, advanceRequest, rejectRequest, showToast } = useInventory();
  const [tab, setTab] = useState<"Open" | "All" | "Transferred" | "Rejected">("Open");

  const [actionModal, setActionModal] = useState<{
    req: TransferRequest;
    step: "stores" | "tech" | "manager" | "transfer" | "reject";
  } | null>(null);
  const [reviewer, setReviewer] = useState("");
  const [rejectReason, setRejectReason] = useState("Technical or project requirement review");
  const [check1, setCheck1] = useState(false);
  const [check2, setCheck2] = useState(false);
  const [error, setError] = useState("");

  const list = state.requests.filter(r =>
    tab === "All"
      ? true
      : tab === "Open"
        ? ["Stores review", "Technical review", "Management review", "Approved"].includes(r.status)
        : r.status === tab
  );

  const reqColor = (s: string) =>
    s === "Transferred" ? "green" : s === "Rejected" ? "red" : s === "Approved" ? "blue" : "orange";

  const openStepModal = (
    req: TransferRequest,
    step: "stores" | "tech" | "manager" | "transfer" | "reject"
  ) => {
    setError("");
    setCheck1(false);
    setCheck2(false);
    setReviewer(
      step === "stores"
        ? "Stores officer"
        : step === "tech"
          ? "Engineering reviewer"
          : step === "manager"
            ? "Management approver"
            : ""
    );
    setRejectReason("Technical or project requirement review");
    setActionModal({ req, step });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!actionModal) return;
    setError("");
    try {
      const { req, step } = actionModal;
      if (step === "reject") {
        rejectRequest(req.id, rejectReason.trim());
        setActionModal(null);
        showToast("Request rejected. Reserved surplus released.");
        return;
      }
      advanceRequest(req.id, step, reviewer.trim());
      setActionModal(null);
      if (step === "stores") showToast("Stores verification complete. Engineering review required.");
      else if (step === "tech") showToast("Technical review passed. Management sign-off required.");
      else if (step === "manager") showToast("Approved. Execute the material transfer to update stock.");
      else showToast("Transfer completed. Stock and avoided purchase cost updated; movement recorded in Stores history.");
    } catch (err: any) {
      setError(err?.message || "Unable to complete action.");
    }
  };

  const steps = ["Stores review", "Technical review", "Management review", "Approved", "Transferred"] as const;

  const modalItem = actionModal ? state.items.find(x => x.id === actionModal.req.itemId) : undefined;
  const modalBom = actionModal ? state.bom.find(b => b.id === actionModal.req.bomId) : undefined;

  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Approvals & transfers</h1>
          <p>
            Three-stage approval: Stores verification, Engineering specification check, Management sign-off. Transfer
            only after approval.
          </p>
        </div>
        <div className="actions">
          <Link href="/bom-matching" className="btn secondary">
            <Icon name="file" /> Back to BOM
          </Link>
        </div>
      </div>

      <div className="metric-grid">
        <MetricCard
          label="Technical review"
          value={num(state.requests.filter(r => r.status === "Technical review").length)}
          caption="Awaiting engineering check"
          icon="clipboard"
          color="orange"
        />
        <MetricCard
          label="Management review"
          value={num(state.requests.filter(r => r.status === "Management review").length)}
          caption="Awaiting sign-off"
          icon="clock"
          color="blue"
        />
        <MetricCard
          label="Ready to transfer"
          value={num(state.requests.filter(r => r.status === "Approved").length)}
          caption="Approved requests"
          icon="transfer"
        />
        <MetricCard
          label="Stores review"
          value={num(state.requests.filter(r => r.status === "Stores review").length)}
          caption="Awaiting stock verification"
          icon="box"
        />
      </div>

      <div className="panel" style={{ marginBottom: 16 }}>
        <div className="tabs">
          {(["Open", "All", "Transferred", "Rejected"] as const).map(a => (
            <button
              key={a}
              type="button"
              className={`tab${tab === a ? " active" : ""}`}
              onClick={() => setTab(a)}
            >
              {a}
            </button>
          ))}
        </div>
      </div>

      {list.length ? (
        list.map(r => {
          const i = state.items.find(x => x.id === r.itemId);
          return (
            <section className="panel request-card" key={r.id}>
              <div className="request-top">
                <div>
                  <h3>{i?.name || r.model}</h3>
                  <p>
                    {r.id} · {r.model}
                  </p>
                </div>
                <span className={`pill ${reqColor(r.status)}`}>{r.status}</span>
              </div>
              <div className="request-detail">
                <div>
                  <small>From</small>
                  <strong>{r.from}</strong>
                  <span className="subtle">{r.sourceType}</span>
                </div>
                <div>
                  <small>To / panel</small>
                  <strong>
                    {r.to} · {r.panel}
                  </strong>
                </div>
                <div>
                  <small>Quantity</small>
                  <strong>
                    {num(r.qty)} {r.unit || "pcs"}
                  </strong>
                </div>
                <div>
                  <small>Purchase avoidance</small>
                  <strong>{money(r.avoidancePrice == null ? null : r.qty * r.avoidancePrice)}</strong>
                </div>
              </div>
              <div className="status-steps">
                {steps.map((s, j) => {
                  const idx = steps.indexOf(r.status as any);
                  const cls = idx > j ? "done" : r.status === s ? "current" : "";
                  return (
                    <span key={s} className={cls}>
                      {idx > j ? "✓ " : ""}
                      {s}
                    </span>
                  );
                })}
              </div>
              {r.storesBy && (
                <div className="subtle">
                  Stores: {r.storesBy}
                  {r.techBy ? ` · Engineering: ${r.techBy}` : ""}
                  {r.managerBy ? ` · Management: ${r.managerBy}` : ""}
                  {r.note ? ` · ${r.note}` : ""}
                </div>
              )}
              <div className="request-bottom">
                <span className="subtle">
                  {r.status === "Transferred"
                    ? "Completed. Ledger and stock updated."
                    : r.status === "Rejected"
                      ? "Request rejected; reservation released."
                      : "Quantity reserved pending workflow completion."}
                </span>
                <div className="actions">
                  {r.status === "Stores review" && (
                    <button
                      type="button"
                      className="btn small"
                      onClick={() => openStepModal(r, "stores")}
                    >
                      Verify stock
                    </button>
                  )}
                  {r.status === "Technical review" && (
                    <button
                      type="button"
                      className="btn small"
                      onClick={() => openStepModal(r, "tech")}
                    >
                      Technical check
                    </button>
                  )}
                  {r.status === "Management review" && (
                    <button
                      type="button"
                      className="btn small"
                      onClick={() => openStepModal(r, "manager")}
                    >
                      Approve request
                    </button>
                  )}
                  {r.status === "Approved" && (
                    <button
                      type="button"
                      className="btn small"
                      onClick={() => openStepModal(r, "transfer")}
                    >
                      <Icon name="transfer" /> Execute transfer
                    </button>
                  )}
                  {["Stores review", "Technical review", "Management review", "Approved"].includes(r.status) && (
                    <button
                      type="button"
                      className="btn secondary small"
                      onClick={() => openStepModal(r, "reject")}
                    >
                      Reject
                    </button>
                  )}
                </div>
              </div>
            </section>
          );
        })
      ) : (
        <div className="panel empty">
          <div style={{ margin: "0 auto 14px" }} className="metric-icon">
            <Icon name="clipboard" />
          </div>
          <h3 style={{ color: "var(--ink)", margin: "0 0 5px" }}>
            No {tab === "Open" ? "open requests" : `${tab.toLowerCase()} requests`}
          </h3>
          <p>Run a BOM match and request reuse to start the approval workflow.</p>
          <Link href="/bom-matching" className="btn">
            Go to BOM matching
          </Link>
        </div>
      )}

      <Modal
        open={!!actionModal}
        title={
          actionModal?.step === "stores"
            ? "Stage 1 · Stores verification"
            : actionModal?.step === "tech"
              ? "Stage 2 · Engineering specification verification"
              : actionModal?.step === "manager"
                ? "Stage 3 · Management approval"
                : actionModal?.step === "transfer"
                  ? "Execute approved transfer"
                  : "Reject reuse request"
        }
        onClose={() => setActionModal(null)}
      >
        {actionModal && (
          <form onSubmit={handleSubmit}>
            {actionModal.step === "stores" && (
              <>
                <div className="details">
                  <strong>{modalItem?.name || actionModal.req.model}</strong>
                  <p>
                    Location: {modalItem?.store} · On hand: {num(modalItem?.qty || 0)} · Reserved for this request:{" "}
                    {num(actionModal.req.qty)} {actionModal.req.unit}
                  </p>
                  <p>Source: {actionModal.req.sourceType}</p>
                </div>
                <label className="check-line">
                  <input type="checkbox" required checked={check1} onChange={e => setCheck1(e.target.checked)} />
                  <span>Verify available and unallocated quantity after minimum stock and active reservations.</span>
                </label>
                <label className="check-line">
                  <input type="checkbox" required checked={check2} onChange={e => setCheck2(e.target.checked)} />
                  <span>Inspect condition; quotation quantities are assumed available for this demonstration only.</span>
                </label>
                <div className="field">
                  <label htmlFor="rev-name">Stores verifier (demo)</label>
                  <input id="rev-name" required value={reviewer} onChange={e => setReviewer(e.target.value)} />
                </div>
              </>
            )}

            {actionModal.step === "tech" && (
              <>
                <div className="details">
                  <strong>Stock specification:</strong> {modalItem?.description || ""}
                  <p>
                    <strong>BOM requirement:</strong> {modalBom?.description || ""}
                  </p>
                  <strong>Source:</strong> {actionModal.req.sourceType}
                </div>
                <label className="check-line">
                  <input type="checkbox" required checked={check1} onChange={e => setCheck1(e.target.checked)} />
                  <span>Item Code and specification match the project BOM.</span>
                </label>
                <label className="check-line">
                  <input type="checkbox" required checked={check2} onChange={e => setCheck2(e.target.checked)} />
                  <span>
                    Required quantity is physically available (or assumed available in demo), unallocated and in good
                    condition.
                  </span>
                </label>
                <div className="field">
                  <label htmlFor="rev-name">Technical reviewer (demo)</label>
                  <input id="rev-name" required value={reviewer} onChange={e => setReviewer(e.target.value)} />
                </div>
              </>
            )}

            {actionModal.step === "manager" && (
              <>
                <p>
                  Approve {num(actionModal.req.qty)} {actionModal.req.unit} for {actionModal.req.to} /{" "}
                  {actionModal.req.panel}. Estimated purchase avoidance:{" "}
                  <strong>
                    {money(
                      actionModal.req.avoidancePrice == null
                        ? null
                        : actionModal.req.qty * actionModal.req.avoidancePrice
                    )}
                  </strong>
                  .
                </p>
                <label className="check-line">
                  <input type="checkbox" required checked={check1} onChange={e => setCheck1(e.target.checked)} />
                  <span>Confirm approved reuse before purchase.</span>
                </label>
                <div className="field">
                  <label htmlFor="rev-name">Approver (demo)</label>
                  <input id="rev-name" required value={reviewer} onChange={e => setReviewer(e.target.value)} />
                </div>
              </>
            )}

            {actionModal.step === "transfer" && (
              <>
                <p>
                  Transfer{" "}
                  <strong>
                    {num(actionModal.req.qty)} {actionModal.req.unit}
                  </strong>{" "}
                  to {actionModal.req.to} / {actionModal.req.panel}. Stock movement value:{" "}
                  <strong>{money(actionModal.req.qty * actionModal.req.unitPrice)}</strong>. Purchase avoidance:{" "}
                  <strong>
                    {money(
                      actionModal.req.avoidancePrice == null
                        ? null
                        : actionModal.req.qty * actionModal.req.avoidancePrice
                    )}
                  </strong>
                  .
                </p>
                <label className="check-line">
                  <input type="checkbox" required checked={check1} onChange={e => setCheck1(e.target.checked)} />
                  <span>Confirm that material was issued to the receiving project (demo).</span>
                </label>
              </>
            )}

            {actionModal.step === "reject" && (
              <div className="field">
                <label htmlFor="rej-reason">Reason</label>
                <input
                  id="rej-reason"
                  required
                  value={rejectReason}
                  onChange={e => setRejectReason(e.target.value)}
                />
              </div>
            )}

            <div className="form-error" role="alert">
              {error}
            </div>
            <div className="form-actions">
              <button type="button" className="btn secondary" onClick={() => setActionModal(null)}>
                Cancel
              </button>
              <button type="submit" className="btn">
                {actionModal.step === "stores"
                  ? "Confirm Stores verification"
                  : actionModal.step === "tech"
                    ? "Pass technical review"
                    : actionModal.step === "manager"
                      ? "Approve transfer"
                      : actionModal.step === "transfer"
                        ? "Complete transfer"
                        : "Reject request"}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </>
  );
}
