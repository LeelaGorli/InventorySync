"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Icon, type IconName } from "@/components/Icons";
import { ItemFormModal } from "@/components/ItemFormModal";
import { MetricCard } from "@/components/MetricCard";
import { Modal } from "@/components/Modal";
import { ProposalSummaryPanel } from "@/components/ProposalSummaryPanel";
import { useInventory } from "@/context/InventoryContext";
import { dateAfter, SOURCE_REFRESH, STORES } from "@/data/seedData";
import { exportCsv } from "@/lib/csv";
import {
  compact,
  computeMatching,
  computeTotals,
  forecastItemFor,
  itemStatus,
  matchStatus,
  money,
  num,
  stockPlan
} from "@/lib/format";
import type { ForecastEntry, InventoryItem } from "@/types/inventory";

export default function OverviewPage() {
  const router = useRouter();
  const {
    state,
    forecastHorizon,
    setForecastHorizon,
    createReuseRequests,
    saveEstimate,
    deleteEstimate,
    setPlanLimits,
    showToast
  } = useInventory();

  const [forecastOpen, setForecastOpen] = useState(false);
  const [purchaseOpen, setPurchaseOpen] = useState(false);
  const [forecastFilter, setForecastFilter] = useState("With estimated demand");
  const [editItem, setEditItem] = useState<InventoryItem | null>(null);
  const [estimateModal, setEstimateModal] = useState<{ open: boolean; existing: ForecastEntry | null; defaultItemId?: string }>({
    open: false,
    existing: null
  });
  const [estProject, setEstProject] = useState("");
  const [estItemId, setEstItemId] = useState("");
  const [estQty, setEstQty] = useState("1");
  const [estDue, setEstDue] = useState(dateAfter(30));
  const [estNote, setEstNote] = useState("");
  const [estError, setEstError] = useState("");

  const [limitsModalItem, setLimitsModalItem] = useState<InventoryItem | null>(null);
  const [limMin, setLimMin] = useState("");
  const [limMax, setLimMax] = useState("");
  const [limError, setLimError] = useState("");

  const t = computeTotals(state, forecastHorizon);
  const m = computeMatching(state);
  const eligible = m.filter(x => x.avail > 0);
  const matched = m.filter(x => x.avail + x.booked + x.received > 0);
  const priced = state.bom.reduce((n, b) => n + (b.lineValue || 0), 0);
  const potential = eligible.reduce((n, x) => n + x.saving, 0);
  const pendingVal = m.reduce((n, x) => n + (x.b.unitPrice == null ? 0 : x.booked * x.b.unitPrice), 0);
  const forecastVal = m.reduce((n, x) => n + (x.b.unitPrice == null ? 0 : x.purchase * x.b.unitPrice), 0);
  const coverage = priced ? Math.min(100, (100 * (potential + pendingVal + t.savings)) / priced) : 0;
  const projects = [...new Set(state.bom.map(b => b.project))];
  const pendingCount = state.requests.filter(r =>
    ["Stores review", "Technical review", "Management review", "Approved"].includes(r.status)
  ).length;

  const physicalItems = state.items.filter(i => i.sourceType === "Actual stock");
  const plans = physicalItems.map(i => stockPlan(i, state, forecastHorizon));
  const cutoff = dateAfter(forecastHorizon);
  const mappedForecasts = state.forecasts.filter(f => f.due <= cutoff && !!forecastItemFor(f, state.items));
  const replenishCount = plans.filter(p => p.label === "Replenish").length;
  const excessAfterDemandCount = plans.filter(p => p.label === "Excess after demand").length;

  const lowList = state.items.filter(i => itemStatus(i)[0] === "Low stock");
  const excessList = state.items.filter(i => itemStatus(i)[0] === "Excess");
  const lowValue = lowList.reduce((n, i) => n + Math.max(0, (i.min ?? 0) - i.qty) * i.price, 0);
  const excessValue = excessList.reduce((n, i) => n + Math.max(0, i.qty - (i.max ?? 0)) * i.price, 0);

  const purchaseRows = m
    .filter(x => x.received < x.b.qty)
    .map(x => ({
      ...x,
      outstanding: Math.max(0, x.b.qty - x.received),
      hold: x.avail + x.booked,
      ready: x.avail + x.booked === 0
    }));

  const openNewEstimate = (existing: ForecastEntry | null = null, defaultItem = "") => {
    setEstError("");
    setEstProject(existing?.project || "");
    setEstItemId(existing?.itemId || defaultItem || physicalItems[0]?.id || "");
    setEstQty(String(existing?.qty ?? 1));
    setEstDue(existing?.due || dateAfter(30));
    setEstNote(existing?.note || "");
    setEstimateModal({ open: true, existing, defaultItemId: defaultItem });
  };

  const handleSaveEstimate = (e: React.FormEvent) => {
    e.preventDefault();
    setEstError("");
    try {
      const i = physicalItems.find(x => x.id === estItemId);
      const qVal = Number(estQty);
      if (
        !i ||
        !estProject.trim() ||
        !/^\d{4}-\d{2}-\d{2}$/.test(estDue) ||
        !Number.isFinite(qVal) ||
        qVal <= 0 ||
        (i.unit === "pcs" && !Number.isInteger(qVal))
      ) {
        throw Error("Enter a valid item, project, quantity and expected date.");
      }
      saveEstimate(
        {
          itemId: i.id,
          model: i.model,
          store: i.store,
          unit: i.unit,
          name: i.name,
          make: i.make || "",
          project: estProject.trim(),
          qty: qVal,
          due: estDue,
          note: estNote.trim(),
          demo: false
        },
        estimateModal.existing?.id
      );
      setEstimateModal({ open: false, existing: null });
      showToast("Estimated demand updated. Stock plan recalculated.");
    } catch (err: any) {
      setEstError(err?.message || "Unable to save estimate.");
    }
  };

  const handleSaveLimits = (e: React.FormEvent) => {
    e.preventDefault();
    if (!limitsModalItem) return;
    setLimError("");
    try {
      setPlanLimits(
        limitsModalItem.id,
        limMin === "" ? null : Number(limMin),
        limMax === "" ? null : Number(limMax)
      );
      setLimitsModalItem(null);
      showToast("Baseline limits updated; future stock planning recalculated.");
    } catch (err: any) {
      setLimError(err?.message || "Unable to update limits.");
    }
  };

  const filteredPlanRows = plans.filter(
    p =>
      forecastFilter === "All physical items" ||
      (forecastFilter === "With estimated demand" && p.demand > 0) ||
      (forecastFilter === "Need replenishment" && p.label === "Replenish") ||
      (forecastFilter === "Excess after demand" && p.label === "Excess after demand") ||
      (forecastFilter === "Missing limits" && p.label === "Set min / max")
  );

  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Inventory command centre</h1>
          <p>InventorySync / Smart Inventory / 17 December 2026</p>
        </div>
        <div className="actions">
          <Link href="/excel-import" className="btn secondary">
            <Icon name="file" /> Import workbook
          </Link>
          <Link href="/bom-matching" className="btn">
            <Icon name="search" /> Run BOM matching
          </Link>
        </div>
      </div>

      <section className="hero">
        <div className="hero-main">
          <p className="hero-eyebrow">Smart Inventory</p>
          <h2>
            Reuse first.
            <br />
            Purchase next.
          </h2>
          <p>
            Live Stores updates, smart BOM matching and approved material reuse, with clear purchase planning and
            inventory reporting.
          </p>
          <div className="actions">
            <button
              type="button"
              className="btn"
              onClick={() => {
                showToast("Select a matched line and request reuse, then complete the three approval stages.");
                router.push("/bom-matching?status=Reusable");
              }}
            >
              <Icon name="clipboard" /> Start BOM demo
            </button>
            {/* <Link href="/implementation-plan" className="btn secondary">
              Implementation roadmap
            </Link> */}
          </div>
        </div>
        <div
          className="hero-result clickable-panel"
          role="link"
          tabIndex={0}
          onClick={() => router.push("/bom-matching?status=Reusable")}
          onKeyDown={e => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              router.push("/bom-matching?status=Reusable");
            }
          }}
        >
          <span className="hero-label">Potential purchase avoidance</span>
          <strong>{money(potential + pendingVal + t.savings)}</strong>
          <span>Based on matched BOM prices, including completed and pending reuse.</span>
          <div className="hero-sep" />
          <div className="hero-bottom">
            <div
              onClick={e => {
                e.stopPropagation();
                router.push("/projects");
              }}
              style={{ cursor: "pointer" }}
            >
              <small>Project BOMs</small>
              <b>{projects.length}</b>
            </div>
            <div
              onClick={e => {
                e.stopPropagation();
                router.push("/bom-matching?status=Reusable");
              }}
              style={{ cursor: "pointer" }}
            >
              <small>Matched lines</small>
              <b>{matched.length}</b>
            </div>
            <div
              onClick={e => {
                e.stopPropagation();
                router.push("/approvals-transfers");
              }}
              style={{ cursor: "pointer" }}
            >
              <small>Completed transfers</small>
              <b>{state.requests.filter(r => r.status === "Transferred").length}</b>
            </div>
          </div>
        </div>
      </section>

      <div className="metric-grid">
        <MetricCard
          label="Physical stock value"
          value={compact(t.actual)}
          caption={`${physicalItems.length} records · earlier warehouse snapshot`}
          icon="wallet"
          onClick={() => router.push("/stock-control")}
        />
        <MetricCard
          label="Quotation demo stock"
          value={compact(t.demo)}
          caption={`${num(t.demoPieces)} pcs + ${num(t.demoMetres)} m cable`}
          icon="box"
          color="orange"
          onClick={() => router.push("/item-master?store=Quotation+demo+stock")}
        />
        <MetricCard
          label="Known BOM requirement value"
          value={compact(priced)}
          caption={`${num(state.bom.length)} lines · ${projects.length} projects · known prices only`}
          icon="file"
          color="blue"
          onClick={() => router.push("/bom-matching")}
        />
        <MetricCard
          label="Realised avoidance (demo)"
          value={compact(t.savings)}
          caption="Completed approved transfers only"
          icon="check"
          onClick={() => router.push("/reports")}
        />
      </div>

      <ProposalSummaryPanel />

      <section
        className="panel proposal-summary clickable-panel"
        id="future-stock-card"
        onClick={() => setForecastOpen(v => !v)}
      >
        <div className="panel-head">
          <div>
            <h2>Stores condition checks & future stock planning</h2>
            <p>
              Reuse verified incoming goods before additional purchasing; adjust planning levels for estimated project
              demand.
            </p>
          </div>
          <div className="actions" onClick={e => e.stopPropagation()}>
            <Link href="/stores-operations" className="btn secondary">
              <Icon name="clipboard" /> Stores operations
            </Link>
            <button type="button" className="btn" onClick={() => setForecastOpen(v => !v)}>
              <Icon name="chart" /> {forecastOpen ? "Hide future stock plan" : "Future stock plan"}
            </button>
          </div>
        </div>
        <div className="panel-body">
          <div className="summary-strip">
            <div
              className="summary-tile-link"
              onClick={e => {
                e.stopPropagation();
                router.push("/stores-operations#incoming-inspection");
              }}
            >
              <small>Incoming records awaiting inspection</small>
              <strong>{num(state.intakes.filter(x => x.status === "Pending inspection").length)}</strong>
            </div>
            <div
              className="summary-tile-link"
              onClick={e => {
                e.stopPropagation();
                setForecastOpen(true);
              }}
            >
              <small>Estimated projects ({forecastHorizon} days)</small>
              <strong>{num(new Set(mappedForecasts.map(f => f.project)).size)}</strong>
            </div>
            <div
              className="summary-tile-link"
              onClick={e => {
                e.stopPropagation();
                router.push("/stock-control?filter=Reorder");
              }}
            >
              <small>Physical items to replenish (planning)</small>
              <strong>{num(replenishCount)}</strong>
            </div>
          </div>
          <p className="subtle">
            Estimated demands and stock limits in this demo are editable assumptions, not verified future orders or
            purchase recommendations.
          </p>
        </div>
      </section>

      {forecastOpen && (
        <section className="dashboard-detail" id="future-stock-section">
          <div className="dashboard-detail-heading">
            <div>
              <h2>Future project stock planning</h2>
              <p>Compare baseline minimum / maximum stock, estimated project requirements and projected inventory.</p>
            </div>
            <div className="actions">
              <button
                type="button"
                className="btn secondary"
                onClick={() => {
                  exportCsv(
                    "InventorySync_Future_Stock_Plan.csv",
                    [
                      "Item",
                      "Item Code",
                      "Store",
                      "Unit",
                      "On hand",
                      "Base min",
                      "Base max",
                      "Available",
                      "Estimated demand",
                      "Projected balance",
                      "Planning min",
                      "Planning max",
                      "Suggested replenish",
                      "Surplus",
                      "Status",
                      "Estimated projects",
                      "Horizon days"
                    ],
                    plans.map(p => [
                      p.i.name,
                      p.i.model,
                      p.i.store,
                      p.i.unit,
                      p.i.qty,
                      p.i.min,
                      p.i.max,
                      p.available,
                      p.demand,
                      p.projected,
                      p.planMin,
                      p.planMax,
                      p.reorder,
                      p.excess,
                      p.label,
                      p.projects.join("; "),
                      forecastHorizon
                    ])
                  );
                  showToast("CSV exported.");
                }}
              >
                <Icon name="download" /> Export stock plan
              </button>
              <button type="button" className="btn" onClick={() => openNewEstimate()}>
                <Icon name="plus" /> Add estimated demand
              </button>
            </div>
          </div>

          <div className="metric-grid">
            <MetricCard
              label="Estimated projects"
              value={num(new Set(mappedForecasts.map(f => f.project)).size)}
              caption="Within selected horizon"
              icon="file"
              color="blue"
            />
            <MetricCard
              label="Future material lines"
              value={num(mappedForecasts.length)}
              caption="Mapped estimated demand"
              icon="box"
            />
            <MetricCard
              label="Items to replenish"
              value={num(replenishCount)}
              caption="Below suggested minimum"
              icon="alert"
              color="red"
            />
            <MetricCard
              label="Items with excess"
              value={num(excessAfterDemandCount)}
              caption="Above suggested maximum"
              icon="layers"
              color="orange"
            />
          </div>

          <section className="panel">
            <div className="panel-head">
              <div>
                <h2>Minimum / maximum & demand plan</h2>
                <p>
                  Available stock = physical on hand − allocations − active reservations; pending inspections and
                  blocked items excluded.
                </p>
              </div>
            </div>
            <div className="table-toolbar">
              <label>
                Planning horizon{" "}
                <select value={forecastHorizon} onChange={e => setForecastHorizon(Number(e.target.value))}>
                  {[30, 60, 90, 180, 365].map(n => (
                    <option key={n} value={n}>
                      {n} days
                    </option>
                  ))}
                </select>
              </label>
              <label>
                View{" "}
                <select value={forecastFilter} onChange={e => setForecastFilter(e.target.value)}>
                  {[
                    "With estimated demand",
                    "All physical items",
                    "Need replenishment",
                    "Excess after demand",
                    "Missing limits"
                  ].map(o => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Item / Item Code</th>
                    <th>On hand</th>
                    <th>Base min / max</th>
                    <th>Available before estimates</th>
                    <th>Estimated demand</th>
                    <th>Projected balance</th>
                    <th>Planning min / max</th>
                    <th>Suggested replenish</th>
                    <th>Surplus vs planning max</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredPlanRows.length ? (
                    filteredPlanRows.map(p => {
                      const c =
                        p.label === "Replenish"
                          ? "red"
                          : p.label === "Excess after demand" || p.label === "Condition / code review"
                            ? "orange"
                            : p.label === "Within planning range"
                              ? "green"
                              : "gray";
                      const fmt = (v: number | null) => (v == null ? "—" : `${num(v)} ${p.i.unit}`);
                      return (
                        <tr key={p.i.id}>
                          <td>
                            <div className="item-name">{p.i.name}</div>
                            <div className="mono">{p.i.model}</div>
                            <div className="item-code">{p.i.store}</div>
                          </td>
                          <td>{fmt(p.i.qty)}</td>
                          <td>
                            {fmt(p.i.min)} / {fmt(p.i.max)}
                          </td>
                          <td>{fmt(p.available)}</td>
                          <td>
                            {fmt(p.demand)}
                            {p.projects.length > 0 && <div className="item-code">{p.projects.join(", ")}</div>}
                          </td>
                          <td>{fmt(p.projected)}</td>
                          <td>
                            {fmt(p.planMin)} / {fmt(p.planMax)}
                          </td>
                          <td>{fmt(p.reorder)}</td>
                          <td>{fmt(p.excess)}</td>
                          <td>
                            <span className={`pill ${c}`}>{p.label}</span>
                          </td>
                          <td>
                            <div className="actions" style={{ justifyContent: "flex-start" }}>
                              <button
                                type="button"
                                className="btn secondary small"
                                onClick={() => {
                                  setLimError("");
                                  setLimMin(p.i.min == null ? "" : String(p.i.min));
                                  setLimMax(p.i.max == null ? "" : String(p.i.max));
                                  setLimitsModalItem(p.i);
                                }}
                              >
                                Set limits
                              </button>
                              <button
                                type="button"
                                className="text-button"
                                onClick={() => openNewEstimate(null, p.i.id)}
                              >
                                Add estimate
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={11} className="empty">
                        No rows in this view.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className="panel">
            <div className="panel-head">
              <div>
                <h2>Estimated future project demands</h2>
                <p>Add or change project, item, required date and estimated quantity.</p>
              </div>
              <button type="button" className="btn small" onClick={() => openNewEstimate()}>
                <Icon name="plus" /> Add estimated demand
              </button>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Estimated project</th>
                    <th>Physical item / Item Code</th>
                    <th>Expected date</th>
                    <th>Estimated quantity</th>
                    <th>Horizon / mapping</th>
                    <th>Notes</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {state.forecasts.length ? (
                    state.forecasts
                      .slice()
                      .sort((a, b) => a.due.localeCompare(b.due))
                      .map(f => (
                        <tr key={f.id}>
                          <td>
                            {f.project}
                            {f.demo && <div className="item-code">Illustrative estimate</div>}
                          </td>
                          <td>
                            {f.name}
                            <div className="mono">{f.model}</div>
                            <div className="item-code">{f.store}</div>
                          </td>
                          <td>{f.due}</td>
                          <td>
                            {num(f.qty)} {f.unit}
                          </td>
                          <td>
                            {forecastItemFor(f, state.items) ? (
                              f.due <= cutoff ? (
                                <span className="pill green">In horizon</span>
                              ) : (
                                <span className="pill gray">Outside horizon</span>
                              )
                            ) : (
                              <span className="pill orange">Item mapping required</span>
                            )}
                          </td>
                          <td>{f.note}</td>
                          <td>
                            <div className="actions" style={{ justifyContent: "flex-start" }}>
                              <button
                                type="button"
                                className="btn secondary small"
                                onClick={() => openNewEstimate(f)}
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                className="text-button"
                                onClick={() => {
                                  deleteEstimate(f.id);
                                  showToast("Estimate removed.");
                                }}
                              >
                                Remove
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                  ) : (
                    <tr>
                      <td colSpan={7} className="empty">
                        No estimates yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </section>
      )}

      {/* Stock health & material alerts */}
      <section className="exception-section">
        <div className="exception-heading">
          <div>
            <h2>Stock health & material alerts</h2>
            <p>Live comparison of on-hand quantities against configured stock limits.</p>
          </div>
          <Link href="/stock-control" className="btn secondary">
            <Icon name="layers" /> Manage stock limits
          </Link>
        </div>
        <div className="exception-grid">
          {[
            { list: lowList, isLow: true, value: lowValue },
            { list: excessList, isLow: false, value: excessValue }
          ].map(({ list, isLow, value }) => {
            const label = isLow ? "Low stock" : "Excess stock";
            const color = isLow ? "red" : "orange";
            return (
              <section key={label} className={`panel exception-card ${color}`}>
                <div className="exception-header">
                  <div>
                    <span className={`pill ${color}`}>{label}</span>
                    <div className="exception-count">
                      {num(list.length)} <span>items</span>
                    </div>
                    <div className="exception-sub">{isLow ? "Below minimum stock" : "Above maximum stock"}</div>
                  </div>
                  <span className={`metric-icon ${color}`}>
                    <Icon name={isLow ? "alert" : "layers"} />
                  </span>
                </div>
                <div className="exception-value">
                  <span>{isLow ? "Shortfall value to minimum" : "Excess inventory value"}</span>
                  <strong>{money(value)}</strong>
                </div>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Material / Item Code</th>
                        <th>On hand</th>
                        <th>{isLow ? "Min" : "Max"}</th>
                        <th>{isLow ? "Shortfall" : "Excess"}</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {list.length ? (
                        list.map(i => {
                          const gap = isLow ? (i.min ?? 0) - i.qty : i.qty - (i.max ?? 0);
                          return (
                            <tr key={i.id}>
                              <td>
                                <div className="item-name">{i.name}</div>
                                <div className="item-code">
                                  {i.model} · {i.store}
                                </div>
                              </td>
                              <td>
                                {num(i.qty)} {i.unit}
                              </td>
                              <td>
                                {num(isLow ? i.min ?? 0 : i.max ?? 0)} {i.unit}
                              </td>
                              <td>
                                <strong className={`exception-number ${color}`}>
                                  {num(gap)} {i.unit}
                                </strong>
                              </td>
                              <td>
                                <button type="button" className="text-button" onClick={() => setEditItem(i)}>
                                  Update
                                </button>
                              </td>
                            </tr>
                          );
                        })
                      ) : (
                        <tr>
                          <td colSpan={5} className="empty">
                            {isLow ? "No items below configured minimum." : "No items above configured maximum."}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
                <div className="exception-footer">
                  <Link
                    href={`/stock-control?filter=${encodeURIComponent(isLow ? "Low stock" : "Excess")}`}
                    className="btn secondary small"
                  >
                    View {label.toLowerCase()} list
                  </Link>
                </div>
              </section>
            );
          })}
        </div>
        <div className="exception-note">
          <Icon name="info" />
          <div>
            Min/max levels marked <strong>Illustrative limits</strong> are example values for demonstration, not
            company-approved stock policies. {num(t.unset)} item(s) have no complete min/max settings and are not
            classified as healthy.
          </div>
        </div>
      </section>

      <section className="panel workflow-panel">
        <div className="panel-head">
          <div>
            <h2>Inventory control cycle</h2>
            <p>From coded stock to the remaining purchase quantity.</p>
          </div>
        </div>
        <div className="flow-grid five">
          {(
            [
              ["/item-master", "box", "Standardise", "Unique InventorySync ID and Item Code"],
              ["/stock-control", "layers", "Control stock", "Available stock, min/max & alerts"],
              ["/bom-matching", "file", "Match BOM", "Find reusable surplus by Item Code"],
              ["/approvals-transfers", "clipboard", "Approve & transfer", "Stores, engineering & management"]
            ] as [string, IconName, string, string][]
          ).map(([href, ic, h, d]) => (
            <Link key={href} href={href} className="flow-step">
              <span className="metric-icon">
                <Icon name={ic} />
              </span>
              <strong>{h}</strong>
              <small>{d}</small>
            </Link>
          ))}
          <button type="button" className="flow-step" onClick={() => setPurchaseOpen(true)}>
            <span className="metric-icon">
              <Icon name="wallet" />
            </span>
            <strong>Purchase gap</strong>
            <small>Buy only unmet requirements</small>
          </button>
        </div>
      </section>

      <section className="panel demo-matches">
        <div className="panel-head">
          <div>
            <h2>Live project reuse opportunities</h2>
            <p>Matches calculated from the uploaded BOMs and available stock records.</p>
          </div>
          <Link href="/bom-matching" className="text-button">
            All BOM lines
          </Link>
        </div>
        <div className="match-grid">
          {matched.length ? (
            matched.slice(0, 4).map(x => (
              <article className="match-card" key={x.b.id}>
                <div className="match-top">
                  <span className="pill green">{matchStatus(x)[0]}</span>
                  <span className="mono">{x.b.model}</span>
                </div>
                <h3>{x.b.name}</h3>
                <p>
                  {x.b.project} · {x.b.panel}
                </p>
                <div className="match-values">
                  <div>
                    <small>Requirement</small>
                    <strong>
                      {num(x.b.qty)} {x.b.unit}
                    </strong>
                  </div>
                  <div>
                    <small>Reusable / reserved / issued</small>
                    <strong>
                      {num(x.avail + x.booked + x.received)} {x.b.unit}
                    </strong>
                  </div>
                  <div>
                    <small>Potential BOM cost avoided</small>
                    <strong>{money(x.b.unitPrice == null ? null : (x.avail + x.booked + x.received) * x.b.unitPrice)}</strong>
                  </div>
                </div>
                {x.avail > 0 ? (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      const count = createReuseRequests(x.allocs.map(a => ({ bom: x.b, item: a.item, qty: a.qty })));
                      if (count > 0) {
                        showToast("Reuse request created. Complete Stores review first.");
                        router.push("/approvals-transfers");
                      }
                    }}
                  >
                    <Icon name="transfer" /> Request reuse
                  </button>
                ) : (
                  <Link href="/approvals-transfers" className="btn secondary">
                    Review approvals
                  </Link>
                )}
              </article>
            ))
          ) : (
            <div className="empty">
              <h3>No currently available reuse matches</h3>
              <p>Import more stock or inspect the purchase requirements.</p>
            </div>
          )}
        </div>
      </section>

      <div className="two-col">
        <section
          className="panel clickable-panel"
          id="purchase-plan-card"
          onClick={() => setPurchaseOpen(v => !v)}
        >
          <div className="panel-head">
            <div>
              <h2>Purchase planning</h2>
              <p>Known BOM values · as provided</p>
            </div>
            <button
              type="button"
              className="btn secondary small"
              onClick={e => {
                e.stopPropagation();
                setPurchaseOpen(v => !v);
              }}
            >
              <Icon name="wallet" /> {purchaseOpen ? "Hide plan" : "Purchase plan"}
            </button>
          </div>
          <div className="panel-body">
            <div className="purchase-total">{money(priced)}</div>
            <div className="cost-bar">
              <span style={{ width: `${coverage}%` }} />
            </div>
            <div className="cost-legend">
              <div>
                <span className="legend-square reusable" />
                Reuse coverage <strong>{money(potential + pendingVal + t.savings)}</strong>
              </div>
              <div>
                <span className="legend-square purchase" />
                Forecast purchase gap <strong>{money(forecastVal)}</strong>
              </div>
            </div>
            <p className="subtle">
              Forecast only; purchase release remains on hold while reuse requests await decisions.
            </p>
          </div>
        </section>

        <section
          className="panel clickable-panel"
          onClick={() => router.push("/stock-control")}
        >
          <div className="panel-head">
            <div>
              <h2>Inventory by location</h2>
              <p>Actual snapshot and assumed stock are separate</p>
            </div>
            <Link
              href="/stock-control"
              className="text-button"
              onClick={e => e.stopPropagation()}
            >
              Stock control
            </Link>
          </div>
          <div className="panel-body">
            {STORES.map((loc, j) => {
              const v = state.items.filter(i => i.store === loc).reduce((n, i) => n + i.qty * i.price, 0);
              return (
                <div
                  key={loc}
                  style={{ cursor: "pointer" }}
                  onClick={e => {
                    e.stopPropagation();
                    router.push(`/item-master?store=${encodeURIComponent(loc)}`);
                  }}
                >
                  <div className="progress-row">
                    <span>{loc}</span>
                    <strong>{money(v)}</strong>
                  </div>
                  <div className="bar">
                    <span
                      style={{
                        background: ["#007e89", "#60a9bd", "#c58a37"][j],
                        width: `${t.value ? (100 * v) / t.value : 0}%`
                      }}
                    />
                  </div>
                </div>
              );
            })}
            <div className="progress-row">
              <strong>Total demo inventory value</strong>
              <strong>{money(t.value)}</strong>
            </div>
          </div>
        </section>
      </div>

      {purchaseOpen && (
        <section className="dashboard-detail" id="purchase-plan-section">
          <div className="dashboard-detail-heading">
            <div>
              <h2>Purchase planning</h2>
              <p>Reuse first, purchase only the unmet material requirements.</p>
            </div>
            <button
              type="button"
              className="btn"
              onClick={() => {
                exportCsv(
                  "InventorySync_Purchase_Plan.csv",
                  [
                    "Project",
                    "Panel",
                    "Description",
                    "Item Code",
                    "Source code",
                    "Focus / SAP code",
                    "Unit",
                    "Required",
                    "Transferred",
                    "Potential or pending reuse",
                    "Forecast shortage",
                    "Unit cost INR",
                    "Forecast shortage INR",
                    "Decision"
                  ],
                  purchaseRows.map(x => [
                    x.b.project,
                    x.b.panel,
                    x.b.description,
                    x.b.model,
                    x.b.sourceCode || "",
                    x.b.focusSapCode || "",
                    x.b.unit,
                    x.b.qty,
                    x.received,
                    x.hold,
                    x.purchase,
                    x.b.unitPrice,
                    x.b.unitPrice == null ? null : x.b.unitPrice * x.purchase,
                    x.hold ? "Hold for reuse" : !x.b.model || x.b.unitPrice == null ? "Data review" : "Purchase review"
                  ])
                );
                showToast("CSV exported.");
              }}
            >
              <Icon name="download" /> Export purchase plan
            </button>
          </div>

          <div className="panel">
            <div className="panel-head">
              <div>
                <h2>Projected shortage by project</h2>
                <p>Quantities are recalculated after every transfer, rejection or stock change.</p>
              </div>
              <Link href="/bom-matching" className="text-button">
                Review BOM matches
              </Link>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Project / panel</th>
                    <th>Material / Item Code</th>
                    <th>BOM qty</th>
                    <th>Transferred</th>
                    <th>Potential / pending reuse</th>
                    <th>Forecast shortage</th>
                    <th>Known shortage value</th>
                    <th>Decision</th>
                  </tr>
                </thead>
                <tbody>
                  {purchaseRows.map(x => (
                    <tr key={x.b.id}>
                      <td>
                        {x.b.project}
                        <div className="item-code">{x.b.panel}</div>
                      </td>
                      <td>
                        <div className="item-name">{x.b.name}</div>
                        <div className="mono">{x.b.model || "Item Code not supplied"}</div>
                      </td>
                      <td>
                        {num(x.b.qty)} {x.b.unit}
                      </td>
                      <td>{num(x.received)}</td>
                      <td>{num(x.hold)}</td>
                      <td>{num(x.purchase)}</td>
                      <td>{money(x.b.unitPrice == null ? null : x.purchase * x.b.unitPrice)}</td>
                      <td>
                        {x.hold ? (
                          <span className="pill orange">Hold for reuse</span>
                        ) : !x.b.model || x.b.unitPrice == null ? (
                          <span className="pill orange">Data review</span>
                        ) : (
                          <span className="pill green">Purchase review</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      <div className="two-col">
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Action required</h2>
              <p>Inventory checks and approval queue</p>
            </div>
          </div>
          <div className="panel-body">
            {(
              [
                {
                  name: "Stock limits not configured",
                  sub: "Configure min/max and reorder levels",
                  count: t.unset,
                  color: "blue",
                  icon: "layers" as IconName,
                  href: "/stock-control?filter=Limits+unset"
                },
                {
                  name: "Specifications / condition",
                  sub: "Conflicts or damaged material",
                  count: t.conflicts,
                  color: "orange",
                  icon: "alert" as IconName,
                  href: "/stock-control?filter=Review+required"
                },
                {
                  name: "Low stock",
                  sub: "Below configured minimum",
                  count: t.low,
                  color: "red",
                  icon: "alert" as IconName,
                  href: "/stock-control?filter=Low+stock"
                },
                {
                  name: "Excess stock",
                  sub: "Above configured maximum",
                  count: t.excess,
                  color: "orange",
                  icon: "layers" as IconName,
                  href: "/stock-control?filter=Excess"
                },
                {
                  name: "Pending transfers",
                  sub: "Awaiting review or execution",
                  count: pendingCount,
                  color: "green",
                  icon: "transfer" as IconName,
                  href: "/approvals-transfers"
                }
              ] as const
            ).map(a => (
              <div className="alert-row" key={a.name}>
                <span className={`metric-icon ${a.color}`}>
                  <Icon name={a.icon} />
                </span>
                <div>
                  <strong>{a.name}</strong>
                  <small>{a.sub}</small>
                </div>
                <Link href={a.href} className={`pill ${a.color}`} style={{ textDecoration: "none" }}>
                  {a.count}
                </Link>
              </div>
            ))}
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Data sources</h2>
              <p>Current uploaded files</p>
            </div>
            <Link href="/excel-import" className="text-button">
              Source details
            </Link>
          </div>
          <div className="panel-body">
            <div className="source-list">
              {SOURCE_REFRESH.map(f => (
                <div key={f.file}>
                  <span className={`metric-icon ${f.type === "Project BOM" ? "blue" : "orange"}`}>
                    <Icon name="file" />
                  </span>
                  <div>
                    <strong>{f.reference}</strong>
                    <small>
                      {f.type} · {num(f.records)} lines
                    </small>
                  </div>
                  <span>{compact(f.knownValue)}</span>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>

      <div className="data-note">
        <Icon name="info" />
        <div>
          Demonstration only. Six uploaded Excel workbooks have been loaded; physical stock comes from the earlier{" "}
          <strong>Srock sheet(2).xlsx</strong> snapshot. SAQT quotation quantities are assumed available for the demo,
          not verified warehouse stock. Changes are stored in this browser only.
        </div>
      </div>

      <ItemFormModal
        open={!!editItem}
        item={editItem}
        stockOnly
        onClose={() => setEditItem(null)}
      />

      <Modal
        open={estimateModal.open}
        title={estimateModal.existing ? "Edit future project estimate" : "Add future project estimate"}
        onClose={() => setEstimateModal({ open: false, existing: null })}
      >
        <form onSubmit={handleSaveEstimate}>
          <p className="inline-note">
            Use a planning estimate only. It does not create a project BOM, reserve material or change actual stock
            quantity.
          </p>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="est-project">Estimated project / pipeline reference</label>
              <input id="est-project" required value={estProject} onChange={e => setEstProject(e.target.value)} />
            </div>
            <div className="field full">
              <label htmlFor="est-item">Physical item / Item Code</label>
              <select id="est-item" value={estItemId} onChange={e => setEstItemId(e.target.value)}>
                {physicalItems.map(i => (
                  <option key={i.id} value={i.id}>
                    {i.name} · {i.model} · {i.store} ({i.unit})
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="est-qty">Estimated required quantity</label>
              <input
                id="est-qty"
                type="number"
                min="0.01"
                step="any"
                required
                value={estQty}
                onChange={e => setEstQty(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="est-due">Expected requirement date</label>
              <input id="est-due" type="date" required value={estDue} onChange={e => setEstDue(e.target.value)} />
            </div>
            <div className="field full">
              <label htmlFor="est-note">Notes / assumption</label>
              <input id="est-note" value={estNote} onChange={e => setEstNote(e.target.value)} />
            </div>
          </div>
          <div className="form-error" role="alert">
            {estError}
          </div>
          <div className="form-actions">
            <button
              type="button"
              className="btn secondary"
              onClick={() => setEstimateModal({ open: false, existing: null })}
            >
              Cancel
            </button>
            <button type="submit" className="btn">
              Save estimate
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={!!limitsModalItem}
        title="Set stock policy limits"
        onClose={() => setLimitsModalItem(null)}
      >
        {limitsModalItem && (
          <form onSubmit={handleSaveLimits}>
            <div className="details">
              <strong>{limitsModalItem.name}</strong>
              <p>
                Item Code: {limitsModalItem.model} · {limitsModalItem.store} · On hand: {num(limitsModalItem.qty)}{" "}
                {limitsModalItem.unit}
              </p>
            </div>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="lim-min">Minimum stock level</label>
                <input
                  id="lim-min"
                  type="number"
                  min="0"
                  step="any"
                  value={limMin}
                  onChange={e => setLimMin(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="lim-max">Maximum stock level</label>
                <input
                  id="lim-max"
                  type="number"
                  min="0"
                  step="any"
                  value={limMax}
                  onChange={e => setLimMax(e.target.value)}
                />
              </div>
            </div>
            <div className="form-error" role="alert">
              {limError}
            </div>
            <div className="form-actions">
              <button type="button" className="btn secondary" onClick={() => setLimitsModalItem(null)}>
                Cancel
              </button>
              <button type="submit" className="btn">
                Save limits
              </button>
            </div>
          </form>
        )}
      </Modal>
    </>
  );
}
