"use client";

import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/Icons";
import { useInventory } from "@/context/InventoryContext";
import { num } from "@/lib/format";

export function ProposalSummaryPanel() {
  const router = useRouter();
  const { state } = useInventory();
  const p = state.bom.filter(b => b.project === "NXA-26-400");
  if (!p.length) return null;

  const missing = p.filter(b => !b.model || b.unitPrice == null).length;
  const bySection = Object.entries(
    p.reduce<Record<string, number>>((acc, b) => {
      acc[b.panel] = (acc[b.panel] || 0) + 1;
      return acc;
    }, {})
  );

  return (
    <section
      className="panel proposal-summary clickable-panel"
      onClick={() => router.push("/bom-matching?project=NXA-26-400")}
      role="link"
      tabIndex={0}
      onKeyDown={e => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          router.push("/bom-matching?project=NXA-26-400");
        }
      }}
    >
      <div className="panel-head">
        <div>
          <h2>Project NXA-26-400 · Proposal items</h2>
          <p>Material demand only · source and Focus/SAP references retained</p>
        </div>
        <Link
          href="/bom-matching?project=NXA-26-400"
          className="btn"
          onClick={e => e.stopPropagation()}
        >
          <Icon name="file" /> View proposal items
        </Link>
      </div>
      <div className="panel-body">
        <div className="summary-strip">
          <div className="summary-tile-link">
            <small>Material requirement lines</small>
            <strong>{num(p.length)}</strong>
          </div>
          <div className="summary-tile-link">
            <small>Need model / price review</small>
            <strong>{num(missing)}</strong>
          </div>
          <div className="summary-tile-link">
            <small>Sections</small>
            <strong>{num(bySection.length)}</strong>
          </div>
        </div>
        <div className="proposal-groups">
          {bySection.map(([k, v]) => (
            <Link
              className="pill gray"
              key={k}
              href={`/bom-matching?project=NXA-26-400&panel=${encodeURIComponent(k)}`}
              style={{ textDecoration: "none" }}
              onClick={e => e.stopPropagation()}
            >
              {k} · {num(v)}
            </Link>
          ))}
        </div>
        <p className="subtle">
          Imported as project requirements, not as stock. SAP/Focus codes require verified item mapping; unavailable
          prices stay blank. Two service-charge lines are excluded from material inventory.
        </p>
      </div>
    </section>
  );
}
