"use client";

import React from "react";
import Link from "next/link";
import { Icon } from "@/components/Icons";

export default function ImplementationPlanPage() {
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>From demo to deployment</h1>
          <p>The proposal’s implementation roadmap and business controls.</p>
        </div>
      </div>

      <div className="demo-banner">
        <div>
          <div className="eyebrow">InventorySync</div>
          <h2>Right item. Right quantity. Right time.</h2>
          <p>One platform for standardised stock control and approved cross-project material reuse.</p>
        </div>
        <Link href="/" className="btn">
          Launch demo
        </Link>
      </div>

      <div className="two-col">
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>The problem</h2>
            </div>
          </div>
          <div className="panel-body">
            <p style={{ marginTop: 0 }}>
              Outdated inventory records, duplicate items and idle project materials cause repeat purchasing, higher costs
              and production delays.
            </p>
            <p className="subtle">Impact: Stores, SCM, Projects, Finance and panel production.</p>
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>The solution</h2>
            </div>
          </div>
          <div className="panel-body">
            <p style={{ marginTop: 0 }}>
              Start with a verified physical count once. Stores records receipts and site returns in quarantine, checks
              their condition and item identity, and adds only reusable goods to the available inventory. Identify
              matching project BOMs, verify equivalent specifications with Engineering, and use approved stock before
              buying.
            </p>
          </div>
        </section>
      </div>

      <h2 className="section-heading">Implementation roadmap</h2>
      <div className="roadmap-grid">
        {[
          ["PHASE 1 · 6 WEEKS", "Proof of concept", "Clean the item master and load verified stock."],
          ["PHASE 2 · 4 WEEKS", "Pilot", "Two-project matching and stock alerts."],
          ["PHASE 3 · 6 WEEKS", "Rollout", "Daily inspection, demand-based min/max planning and approved transfers."],
          ["PHASE 4 · 4 WEEKS", "Scale-up", "Expand reusable stock coverage and standardise Stores processes."]
        ].map(([p, h, d]) => (
          <div className="phase" key={p}>
            <div className="eyebrow">{p}</div>
            <h3>{h}</h3>
            <p>{d}</p>
          </div>
        ))}
      </div>

      <div style={{ height: 20 }} />

      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Project team</h2>
            <p>Cost Controllers + OpX_DpT</p>
          </div>
        </div>
        <div className="panel-body">
          <div className="team">
            {[
              ["Revanth Dasireddi", "Lead"],
              ["Sangeetha Prajapat", "SCM"],
              ["Shireesha K", "Lead"],
              ["Sindhuja B", "Team member"]
            ].map(([n, r]) => (
              <div key={n}>
                <strong>{n}</strong>
                <small>{r}</small>
              </div>
            ))}
          </div>
        </div>
      </section>

      <div style={{ height: 20 }} />

      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Pilot decision</h2>
            <p>Management approval requested</p>
          </div>
        </div>
        <div className="panel-body">
          <p>
            Approve the proof of concept, identify two pilot projects, provide verified stock quantities and purchase
            costs, and confirm process owners.
          </p>
          <div className="data-note">
            <Icon name="info" />
            <div>
              This is a browser-based proof of concept using the six current project BOM and quotation workbooks in
              addition to the earlier warehouse snapshot. Quotation stock is assumed available for demo. Approvals and
              movements are simulated and saved on this device. Shared database storage, real users and secure approval
              workflows require production deployment.
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
