"use client";

import React, { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Icon } from "@/components/Icons";
import { MetricCard } from "@/components/MetricCard";
import { Modal } from "@/components/Modal";
import { useInventory } from "@/context/InventoryContext";
import { exportCsv } from "@/lib/csv";
import { compact, money, num, todayISO } from "@/lib/format";
import type { PurchaseRequest } from "@/types/inventory";

function PurchaseRequestsContent() {
  const searchParams = useSearchParams();
  const {
    state,
    currentRole,
    loginAsDemoRole,
    recordPurchaseDetails,
    showToast
  } = useInventory();

  const [tab, setTab] = useState<"Pending Purchase" | "Purchased" | "All">("Pending Purchase");
  const [projectFilter, setProjectFilter] = useState("All projects");
  const [query, setQuery] = useState("");

  const [target, setTarget] = useState<PurchaseRequest | null>(null);
  const [purchaseDate, setPurchaseDate] = useState(todayISO());
  const [purchaseAmount, setPurchaseAmount] = useState("");
  const [vendor, setVendor] = useState("");
  const [poReference, setPoReference] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const project = searchParams.get("project");
    const status = searchParams.get("status");
    const focusId = searchParams.get("focus");
    if (project) setProjectFilter(project);
    if (status === "Pending Purchase" || status === "Purchased" || status === "All") {
      setTab(status);
    }
    if (focusId) {
      const found = state.purchaseRequests.find(pr => pr.id === focusId);
      if (found) {
        setTab(found.status);
        setPurchaseDate(found.purchaseDate || todayISO());
        setPurchaseAmount(
          found.purchaseAmount != null
            ? String(found.purchaseAmount)
            : found.estimatedAmount != null
              ? String(found.estimatedAmount)
              : ""
        );
        setVendor(found.vendor || "");
        setPoReference(found.poReference || "");
        setNotes(found.notes || "");
        setError("");
        setTarget(found);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const projects = useMemo(
    () => [...new Set(state.purchaseRequests.map(pr => pr.project))],
    [state.purchaseRequests]
  );

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return state.purchaseRequests.filter(pr => {
      if (tab !== "All" && pr.status !== tab) return false;
      if (projectFilter !== "All projects" && pr.project !== projectFilter) return false;
      if (
        q &&
        ![pr.id, pr.name, pr.model, pr.make, pr.project, pr.panel, pr.vendor || "", pr.poReference || ""].some(v =>
          String(v).toLowerCase().includes(q)
        )
      ) {
        return false;
      }
      return true;
    });
  }, [state.purchaseRequests, tab, projectFilter, query]);

  const stats = useMemo(() => {
    const all = state.purchaseRequests;
    const pending = all.filter(pr => pr.status === "Pending Purchase");
    const purchased = all.filter(pr => pr.status === "Purchased");
    const totalPurchasedAmt = purchased.reduce((n, pr) => n + (pr.purchaseAmount || 0), 0);
    return {
      total: all.length,
      pending: pending.length,
      purchased: purchased.length,
      totalPurchasedAmt
    };
  }, [state.purchaseRequests]);

  const openPurchaseModal = (pr: PurchaseRequest) => {
    setError("");
    setPurchaseDate(pr.purchaseDate || todayISO());
    setPurchaseAmount(
      pr.purchaseAmount != null
        ? String(pr.purchaseAmount)
        : pr.estimatedAmount != null
          ? String(pr.estimatedAmount)
          : ""
    );
    setVendor(pr.vendor || "");
    setPoReference(pr.poReference || "");
    setNotes(pr.notes || "");
    setTarget(pr);
  };

  const handleSavePurchase = (e: React.FormEvent) => {
    e.preventDefault();
    if (!target) return;
    setError("");
    try {
      const amount = Number(purchaseAmount);
      recordPurchaseDetails(target.id, {
        purchaseDate,
        purchaseAmount: amount,
        vendor,
        poReference,
        notes
      });
      setTarget(null);
      showToast(`Purchase recorded for ${target.name}: ${money(amount)} on ${purchaseDate}.`);
    } catch (err: any) {
      setError(err?.message || "Unable to save purchase details.");
    }
  };

  const isPurchaseRole = currentRole?.key === "purchase";

  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Purchase Requests</h1>
          <p>
            Unavailable BOM items redirected from projects. Purchase team records the purchase date and total amount
            spent for each item.
          </p>
        </div>
        <div className="actions">
          <Link href="/projects" className="btn secondary">
            <Icon name="folder" /> Back to Projects
          </Link>
        </div>
      </div>

      {!isPurchaseRole && (
        <div className="data-note" style={{ justifyContent: "space-between", alignItems: "center", gap: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <Icon name="info" />
            <span>
              You are currently signed in as <strong>{currentRole?.name || "Guest"}</strong>. Switch to{" "}
              <strong>Purchase</strong> to manage these requests as the Purchase team.
            </span>
          </div>
          <button
            type="button"
            className="btn small"
            onClick={() => {
              try {
                loginAsDemoRole("purchase");
                showToast("Switched to Purchase role.");
              } catch (err: any) {
                showToast(err?.message || "Unable to switch role.");
              }
            }}
          >
            Switch to Purchase
          </button>
        </div>
      )}

      <div className="metric-grid">
        <MetricCard
          label="Total Purchase Items"
          value={num(stats.total)}
          caption="Redirected from project BOMs"
          icon="cart"
          color="blue"
        />
        <MetricCard
          label="Pending Purchase"
          value={num(stats.pending)}
          caption="Awaiting purchase date & amount"
          icon="clock"
          color="orange"
        />
        <MetricCard
          label="Purchased"
          value={num(stats.purchased)}
          caption="Purchase details recorded"
          icon="check"
          color="green"
        />
        <MetricCard
          label="Total Purchased Amount"
          value={compact(stats.totalPurchasedAmt)}
          caption="Recorded procurement spend"
          icon="wallet"
        />
      </div>

      <section className="panel table-panel">
        <div className="panel-head">
          <div>
            <h2>Unavailable BOM items queue</h2>
            <p>Click &ldquo;Add purchase&rdquo; to enter the purchase date and amount paid for an item.</p>
          </div>
          <button
            type="button"
            className="btn secondary small"
            onClick={() => {
              exportCsv(
                "InventorySync_Purchase_Requests.csv",
                [
                  "Request ID",
                  "Requested Date",
                  "Project",
                  "Panel",
                  "Item",
                  "Item Code",
                  "Make",
                  "Reason",
                  "Required Qty",
                  "Available Qty",
                  "Shortfall Qty",
                  "Unit",
                  "Est. Amount INR",
                  "Status",
                  "Purchase Date",
                  "Purchase Amount INR",
                  "Vendor",
                  "PO / Invoice Ref",
                  "Notes",
                  "Updated By"
                ],
                visible.map(pr => [
                  pr.id,
                  pr.requestedDate,
                  pr.project,
                  pr.panel,
                  pr.name,
                  pr.model,
                  pr.make,
                  pr.reason,
                  pr.requiredQty,
                  pr.availableQty,
                  pr.shortfallQty,
                  pr.unit,
                  pr.estimatedAmount ?? "",
                  pr.status,
                  pr.purchaseDate || "",
                  pr.purchaseAmount ?? "",
                  pr.vendor || "",
                  pr.poReference || "",
                  pr.notes || "",
                  pr.updatedBy || ""
                ])
              );
              showToast("Purchase requests CSV exported.");
            }}
          >
            <Icon name="download" /> Export CSV
          </button>
        </div>

        <div className="tabs" style={{ margin: "0 20px" }}>
          {(["Pending Purchase", "Purchased", "All"] as const).map(t => (
            <button
              key={t}
              type="button"
              className={`tab${tab === t ? " active" : ""}`}
              onClick={() => setTab(t)}
            >
              {t}
            </button>
          ))}
        </div>

        <div className="table-toolbar">
          <label className="search">
            <Icon name="search" />
            <input
              placeholder="Search item, code, project, vendor, PO..."
              value={query}
              onChange={e => setQuery(e.target.value)}
            />
          </label>
          <select
            aria-label="Filter by project"
            value={projectFilter}
            onChange={e => setProjectFilter(e.target.value)}
          >
            <option value="All projects">All projects</option>
            {projects.map(code => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </select>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Request</th>
                <th>Project / Panel</th>
                <th>Item / Code</th>
                <th>Reason</th>
                <th>Shortfall Qty</th>
                <th>Est. Amount</th>
                <th>Purchase Date</th>
                <th>Purchase Amount</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {visible.length ? (
                visible.map(pr => (
                  <tr key={pr.id}>
                    <td>
                      <strong className="mono">{pr.id}</strong>
                      <div className="item-code">{pr.requestedDate}</div>
                    </td>
                    <td>
                      <strong>{pr.project}</strong>
                      <div className="item-code">{pr.panel}</div>
                    </td>
                    <td>
                      <div className="item-name">{pr.name}</div>
                      <div className="item-code">
                        {pr.model ? <span className="mono">{pr.model}</span> : "No Item Code"}
                        {pr.make ? ` · ${pr.make}` : ""}
                      </div>
                      {(pr.vendor || pr.poReference) && (
                        <div className="item-code">
                          {[pr.vendor, pr.poReference].filter(Boolean).join(" · ")}
                        </div>
                      )}
                    </td>
                    <td>
                      <span className={`pill ${pr.reason === "Partial Stock" ? "orange" : "red"}`}>
                        {pr.reason}
                      </span>
                    </td>
                    <td>
                      <strong>
                        {num(pr.shortfallQty)} {pr.unit}
                      </strong>
                      <div className="item-code">
                        Avail {num(pr.availableQty)} / Req {num(pr.requiredQty)}
                      </div>
                    </td>
                    <td>{money(pr.estimatedAmount)}</td>
                    <td>{pr.purchaseDate || "—"}</td>
                    <td>{pr.purchaseAmount != null ? <strong>{money(pr.purchaseAmount)}</strong> : "—"}</td>
                    <td>
                      <span className={`pill ${pr.status === "Purchased" ? "green" : "orange"}`}>
                        {pr.status}
                      </span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className={`btn small${pr.status === "Purchased" ? " secondary" : ""}`}
                        onClick={() => openPurchaseModal(pr)}
                      >
                        <Icon name={pr.status === "Purchased" ? "edit" : "cart"} />
                        {pr.status === "Purchased" ? "Edit" : "Add purchase"}
                      </button>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={10} className="empty">
                    No purchase requests in this view. Add a BOM or click &ldquo;Send to Purchase&rdquo; on an
                    unavailable item in Projects.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="panel-foot">
          <span>
            Showing {visible.length} of {state.purchaseRequests.length} purchase request(s)
          </span>
        </div>
      </section>

      <Modal
        open={!!target}
        title={target ? `${target.status === "Purchased" ? "Update" : "Add"} purchase details · ${target.id}` : ""}
        onClose={() => setTarget(null)}
      >
        {target && (
          <form onSubmit={handleSavePurchase}>
            <div className="details" style={{ marginBottom: 14 }}>
              <strong>{target.name}</strong>
              <p>
                Project: {target.project} · {target.panel}
                <br />
                Item Code: <span className="mono">{target.model || "Missing"}</span> · Shortfall:{" "}
                <strong>
                  {num(target.shortfallQty)} {target.unit}
                </strong>
                {target.estimatedAmount != null && (
                  <>
                    {" "}
                    · Est. Amount: <strong>{money(target.estimatedAmount)}</strong>
                  </>
                )}
              </p>
            </div>

            <div className="form-grid">
              <div className="field">
                <label htmlFor="pr-date">Purchase date *</label>
                <input
                  id="pr-date"
                  type="date"
                  required
                  value={purchaseDate}
                  onChange={e => setPurchaseDate(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="pr-amount">Purchase amount (₹) *</label>
                <input
                  id="pr-amount"
                  type="number"
                  min="0.01"
                  step="any"
                  required
                  placeholder="Enter total amount purchased"
                  value={purchaseAmount}
                  onChange={e => setPurchaseAmount(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="pr-vendor">Vendor / Supplier (optional)</label>
                <input
                  id="pr-vendor"
                  placeholder="e.g. Siemens Authorized Distributor"
                  value={vendor}
                  onChange={e => setVendor(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="pr-po">PO / Invoice reference (optional)</label>
                <input
                  id="pr-po"
                  placeholder="e.g. PO-2026-0142"
                  value={poReference}
                  onChange={e => setPoReference(e.target.value)}
                />
              </div>
              <div className="field full">
                <label htmlFor="pr-notes">Notes (optional)</label>
                <textarea
                  id="pr-notes"
                  placeholder="Delivery ETA, quote remarks, or invoice notes"
                  value={notes}
                  onChange={e => setNotes(e.target.value)}
                />
              </div>
            </div>

            <div className="form-error" role="alert">
              {error}
            </div>
            <div className="form-actions">
              <button type="button" className="btn secondary" onClick={() => setTarget(null)}>
                Cancel
              </button>
              <button type="submit" className="btn">
                <Icon name="check" /> Save purchase details
              </button>
            </div>
          </form>
        )}
      </Modal>
    </>
  );
}

export default function PurchaseRequestsPage() {
  return (
    <Suspense fallback={<div className="panel empty">Loading purchase requests…</div>}>
      <PurchaseRequestsContent />
    </Suspense>
  );
}
