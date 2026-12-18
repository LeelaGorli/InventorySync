"use client";

import React, { useMemo, useState } from "react";
import { Icon } from "@/components/Icons";
import { MetricCard } from "@/components/MetricCard";
import { useInventory } from "@/context/InventoryContext";
import { exportCsv } from "@/lib/csv";
import { compact, computeMatching, computeTotals, money, num } from "@/lib/format";

export default function ReportsPage() {
  const { state, forecastHorizon, showToast } = useInventory();
  const [reportTab, setReportTab] = useState<"purchase" | "rejections" | "valuation">("purchase");

  const t = useMemo(() => computeTotals(state, forecastHorizon), [state, forecastHorizon]);
  const matches = useMemo(() => computeMatching(state), [state]);

  const reportData = useMemo(() => {
    if (reportTab === "rejections") {
      const posted = state.items
        .filter(i => i.rejected > 0)
        .map(i => [i.name, i.model, i.store, `${i.rejected} ${i.unit}`, "Posted stock rejection", money(i.rejected * i.price)]);
      const incoming = state.intakes
        .filter(x => x.status !== "Pending inspection" && x.rejected > 0)
        .map(x => [x.name, x.model, x.store, `${num(x.rejected)} ${x.unit}`, `Incoming material excluded · ${x.reference}`, "Not posted"]);
      return {
        headers: ["Material", "Item Code", "Store", "Rejected qty", "Disposition", "Rejection value"],
        rows: [...posted, ...incoming],
        empty: "No rejected stock recorded."
      };
    }
    if (reportTab === "valuation") {
      return {
        headers: ["Material", "Item Code", "Store", "Source", "On hand", "Unit price", "Stock value"],
        rows: state.items.map(i => [
          i.name,
          i.model,
          i.store,
          i.sourceType,
          `${num(i.qty)} ${i.unit}`,
          money(i.price),
          money(i.qty * i.price)
        ]),
        empty: "No inventory records."
      };
    }
    return {
      headers: [
        "Project / panel",
        "Description",
        "Item Code",
        "Required",
        "Projected reuse coverage",
        "Forecast purchase gap",
        "Known forecast cost"
      ],
      rows: matches
        .filter(x => x.purchase > 0)
        .map(x => [
          `${x.b.project} · ${x.b.panel}`,
          x.b.name,
          x.b.model || "—",
          `${num(x.b.qty)} ${x.b.unit}`,
          String(num(x.received + x.booked + x.avail)),
          String(num(x.purchase)),
          money(x.b.unitPrice == null ? null : x.purchase * x.b.unitPrice)
        ]),
      empty: "No remaining purchase requirements."
    };
  }, [reportTab, state.items, state.intakes, matches]);

  const handleExport = () => {
    const names = {
      purchase: "Purchase_Requirements",
      rejections: "Rejected_Stock",
      valuation: "Inventory_Valuation"
    };
    exportCsv(`InventorySync_${names[reportTab]}.csv`, reportData.headers, reportData.rows);
    showToast("CSV exported.");
  };

  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Reports</h1>
          <p>Inventory valuation, rejected materials and remaining procurement requirements.</p>
        </div>
        <div className="actions">
          <button type="button" className="btn secondary" onClick={handleExport}>
            <Icon name="download" /> Export report
          </button>
        </div>
      </div>

      <div className="data-note">
        <Icon name="info" />
        <div>
          Physical stock value and quotation demo value use source prices. Avoided purchase cost uses the BOM purchase
          price for completed transfers; unpriced items are excluded. Incoming rejected goods are held separately until
          their accounting disposition is approved.
        </div>
      </div>

      <div className="metric-grid">
        <MetricCard
          label="Avoided purchase cost"
          value={compact(t.savings)}
          caption="Completed transfers only"
          icon="wallet"
        />
        <MetricCard
          label="Posted rejection value"
          value={compact(t.rejected)}
          caption="Quantity × stock price"
          icon="alert"
          color="red"
        />
        <MetricCard
          label="Physical stock value"
          value={compact(t.actual)}
          caption="Excludes assumed quotation stock"
          icon="box"
          color="blue"
        />
        <MetricCard
          label="Completed transfers"
          value={num(state.requests.filter(x => x.status === "Transferred").length)}
          caption="Approved material reuse"
          icon="transfer"
        />
      </div>

      <section className="panel table-panel">
        <div className="tabs">
          {(
            [
              ["purchase", "Purchase requirements"],
              ["rejections", "Rejected stock"],
              ["valuation", "Inventory valuation"]
            ] as const
          ).map(([v, label]) => (
            <button
              key={v}
              type="button"
              className={`tab${reportTab === v ? " active" : ""}`}
              onClick={() => setReportTab(v)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                {reportData.headers.map(h => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {reportData.rows.length ? (
                reportData.rows.map((row, idx) => (
                  <tr key={idx}>
                    {row.map((cell, cIdx) => (
                      <td key={cIdx}>{cell == null ? "—" : String(cell)}</td>
                    ))}
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={reportData.headers.length} className="empty">
                    {reportData.empty}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
