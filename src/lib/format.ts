import { dateAfter } from "@/data/seedData";
import type {
  BOMLine,
  BOMMatchAlloc,
  BOMMatchResult,
  ForecastEntry,
  IntakeRecord,
  InventoryItem,
  InventoryState,
  LedgerEvent,
  ParsedBOMRecord,
  PillColor,
  StockPlanResult,
  TransferRequest
} from "@/types/inventory";

export const norm = (s: string | null | undefined): string =>
  String(s ?? "")
    .trim()
    .toUpperCase()
    .replace(/[-\s]+/g, "");

export const money = (n: number | null | undefined): string =>
  n === null || n === undefined || !Number.isFinite(Number(n))
    ? "—"
    : new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
      }).format(n);

export const compact = (n: number | null | undefined): string => {
  if (n === null || n === undefined || !Number.isFinite(Number(n))) return "—";
  return n >= 1e7 ? "₹" + (n / 1e7).toFixed(2) + " Cr" : n >= 1e5 ? "₹" + (n / 1e5).toFixed(2) + " L" : money(n);
};

export const num = (n: number): string => Number(n).toLocaleString("en-IN");

export const uid = (prefix: string): string =>
  prefix + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 5);

export const todayStr = (): string => new Date().toLocaleDateString("en-IN");
export const todayISO = (): string => new Date().toISOString().slice(0, 10);

export function dup(item: InventoryItem, items: InventoryItem[]): boolean {
  return (
    items.filter(
      i =>
        norm(i.model) === norm(item.model) &&
        i.store === item.store &&
        (i.sourceType !== "Quotation stock (demo)" || i.project === item.project)
    ).length > 1
  );
}

export function pendingFor(item: InventoryItem, requests: TransferRequest[]): number {
  return requests
    .filter(
      r =>
        r.itemId === item.id &&
        ["Stores review", "Technical review", "Management review", "Approved"].includes(r.status)
    )
    .reduce((a, r) => a + r.qty, 0);
}

export function freeQty(
  item: InventoryItem,
  items: InventoryItem[],
  requests: TransferRequest[],
  excludeReqId = ""
): number {
  const reserved = requests
    .filter(
      r =>
        r.itemId === item.id &&
        r.id !== excludeReqId &&
        ["Stores review", "Technical review", "Management review", "Approved"].includes(r.status)
    )
    .reduce((a, r) => a + r.qty, 0);

  return ["Good", "Not inspected"].includes(item.condition) && !dup(item, items)
    ? Math.max(0, item.qty - item.allocated - (item.min ?? 0) - reserved)
    : 0;
}

export function itemStatus(i: InventoryItem): [string, PillColor] {
  if (i.min != null && i.qty < i.min) return ["Low stock", "red"];
  if (i.max != null && i.qty > i.max) return ["Excess", "orange"];
  if (i.min == null || i.max == null) return ["Limits unset", "gray"];
  return ["Healthy", "green"];
}

export function itemAgeDays(item: InventoryItem, ledger: LedgerEvent[]): number {
  if (item.sourceType !== "Actual stock") return 0;
  const moves = ledger.filter(l => l.itemId === item.id);
  if (moves.length) {
    const latest = moves[moves.length - 1];
    if (latest.isoDate) {
      return Math.max(0, Math.floor((Date.now() - new Date(latest.isoDate).getTime()) / 86400000));
    }
    return 0;
  }
  if (item.lastMovedIso) {
    return Math.max(0, Math.floor((Date.now() - new Date(item.lastMovedIso).getTime()) / 86400000));
  }
  return item.ageDays ?? 120;
}

export function forecastItemFor(f: ForecastEntry, items: InventoryItem[]): InventoryItem | null {
  const physical = items.filter(i => i.sourceType === "Actual stock");
  const exact = physical.find(
    i => i.id === f.itemId && norm(i.model) === norm(f.model) && i.store === f.store && i.unit === f.unit
  );
  if (exact) return exact;
  const matches = physical.filter(
    i =>
      norm(i.model) === norm(f.model) &&
      i.store === f.store &&
      i.unit === f.unit &&
      (!i.make || !f.make || norm(i.make) === norm(f.make))
  );
  return matches.length === 1 ? matches[0] : null;
}

export function stockPlan(
  i: InventoryItem,
  state: InventoryState,
  horizonDays = 90
): StockPlanResult {
  const cutoff = dateAfter(horizonDays);
  const relevant = state.forecasts
    .filter(f => f.due <= cutoff)
    .filter(f => forecastItemFor(f, state.items)?.id === i.id);
  const demand = relevant.reduce((n, f) => n + f.qty, 0);
  const blocked = dup(i, state.items) || ["Review required", "Damaged"].includes(i.condition);
  const available = blocked ? 0 : Math.max(0, i.qty - i.allocated - pendingFor(i, state.requests));
  const projected = available - demand;
  const defined = i.min != null && i.max != null;
  const planMin = i.min == null ? null : i.min + demand;
  const planMax = i.max == null ? null : i.max + demand;
  const label = blocked
    ? "Condition / code review"
    : !defined
      ? "Set min / max"
      : available < (planMin ?? 0)
        ? "Replenish"
        : available > (planMax ?? 0)
          ? "Excess after demand"
          : "Within planning range";
  return {
    i,
    demand,
    available,
    projected,
    planMin,
    planMax,
    reorder: blocked || !defined ? null : available < (planMin ?? 0) ? Math.max(0, (planMax ?? 0) - available) : 0,
    excess: blocked || !defined ? null : Math.max(0, available - (planMax ?? 0)),
    label,
    projects: [...new Set(relevant.map(f => f.project))]
  };
}

export function computeTotals(state: InventoryState, horizonDays = 90) {
  const actual = state.items.filter(i => i.sourceType === "Actual stock");
  const demo = state.items.filter(i => i.sourceType === "Quotation stock (demo)");

  const ageingItems = actual.filter(i => i.qty > 0 && itemAgeDays(i, state.ledger) > 90);
  const deadItems = actual.filter(
    i => i.qty > 0 && itemAgeDays(i, state.ledger) >= 180 && i.allocated === 0 && pendingFor(i, state.requests) === 0
  );

  const reusablePcs = actual
    .filter(i => i.unit === "pcs")
    .reduce((n, i) => n + freeQty(i, state.items, state.requests), 0);
  const reusableMetres = actual
    .filter(i => i.unit === "m")
    .reduce((n, i) => n + freeQty(i, state.items, state.requests), 0);

  const allocatedOrReservedQty = actual.reduce((n, i) => n + i.allocated + pendingFor(i, state.requests), 0);
  const consumedLedgerQty = state.ledger
    .filter(l => ["Issue", "Transfer"].includes(l.type))
    .reduce((n, l) => n + l.qty, 0);
  const onHandActualQty = actual.reduce((n, i) => n + i.qty, 0);
  const utilDenom = onHandActualQty + consumedLedgerQty;
  const utilisationPct =
    utilDenom > 0 ? Math.min(100, Math.round(((allocatedOrReservedQty + consumedLedgerQty) / utilDenom) * 100)) : 0;

  const pendingProjectValue = actual.reduce(
    (n, i) => n + (i.allocated + pendingFor(i, state.requests)) * i.price,
    0
  );

  const reorderCount = actual.filter(
    i => (i.min != null && i.qty < i.min) || stockPlan(i, state, horizonDays).label === "Replenish"
  ).length;

  return {
    value: state.items.reduce((a, i) => a + i.qty * i.price, 0),
    actual: actual.reduce((a, i) => a + i.qty * i.price, 0),
    demo: demo.reduce((a, i) => a + i.qty * i.price, 0),
    actualQty: actual.reduce((a, i) => a + i.qty, 0),
    demoPieces: demo.filter(i => i.unit === "pcs").reduce((a, i) => a + i.qty, 0),
    demoMetres: demo.filter(i => i.unit === "m").reduce((a, i) => a + i.qty, 0),
    low: state.items.filter(i => itemStatus(i)[0] === "Low stock").length,
    excess: state.items.filter(i => itemStatus(i)[0] === "Excess").length,
    unset: state.items.filter(i => itemStatus(i)[0] === "Limits unset").length,
    conflicts: state.items.filter(i => dup(i, state.items) || ["Review required", "Damaged"].includes(i.condition)).length,
    savings: state.ledger
      .filter(l => l.type === "Transfer" && l.avoidance != null)
      .reduce((a, l) => a + (l.avoidance ?? 0), 0),
    rejected: state.items.reduce((a, i) => a + i.rejected * i.price, 0),
    ageingValue: ageingItems.reduce((a, i) => a + i.qty * i.price, 0),
    ageingCount: ageingItems.length,
    deadStockValue: deadItems.reduce((a, i) => a + i.qty * i.price, 0),
    deadStockCount: deadItems.length,
    reusablePcs,
    reusableMetres,
    utilisationPct,
    pendingProjectValue,
    reorderCount
  };
}

export function computeMatching(state: InventoryState): BOMMatchResult[] {
  const remaining: Record<string, number> = {};
  return state.bom.map(b => {
    const candidates = b.model
      ? state.items
          .filter(
            i =>
              norm(i.model) === norm(b.model) &&
              i.unit === b.unit &&
              !state.requests.some(r => r.bomId === b.id && r.itemId === i.id && r.status === "Rejected") &&
              (!i.make || !b.make || norm(i.make) === norm(b.make))
          )
          .sort((a, c) => Number(a.sourceType !== "Actual stock") - Number(c.sourceType !== "Actual stock"))
      : [];

    const received = state.requests
      .filter(r => r.bomId === b.id && r.status === "Transferred")
      .reduce((a, r) => a + r.qty, 0);
    const booked = state.requests
      .filter(
        r =>
          r.bomId === b.id &&
          ["Stores review", "Technical review", "Management review", "Approved"].includes(r.status)
      )
      .reduce((a, r) => a + r.qty, 0);

    let need = Math.max(0, b.qty - received - booked);
    const allocs: BOMMatchAlloc[] = [];
    for (const i of candidates) {
      if (remaining[i.id] === undefined) remaining[i.id] = freeQty(i, state.items, state.requests);
      const a = Math.min(need, remaining[i.id]);
      if (a > 0) {
        allocs.push({ item: i, qty: a });
        remaining[i.id] -= a;
        need -= a;
      }
    }
    const avail = allocs.reduce((n, a) => n + a.qty, 0);
    return {
      b,
      item: allocs[0]?.item || candidates[0] || null,
      candidates,
      allocs,
      received,
      booked,
      avail,
      purchase: need,
      saving: b.unitPrice == null ? 0 : avail * b.unitPrice
    };
  });
}

export function matchStatus(x: BOMMatchResult): [string, PillColor] {
  if (x.received >= x.b.qty) return ["Fulfilled", "green"];
  if (x.booked) return ["In approval", "blue"];
  if (!x.b.model) return [x.b.proposal ? "Model mapping required" : "Item Code missing", "orange"];
  if (!x.candidates.length) return ["Not in stock", "red"];
  if (x.avail) return [x.purchase ? "Partial match" : "Match found", "green"];
  return ["No eligible surplus", "orange"];
}

export function previewMatchForRecord(
  r: ParsedBOMRecord,
  items: InventoryItem[],
  requests: TransferRequest[]
): {
  candidates: InventoryItem[];
  matchedQty: number;
  gap: number;
  label: string;
  color: PillColor;
  stores: string;
} {
  const candidates = r.model
    ? items
        .filter(
          i =>
            norm(i.model) === norm(r.model) &&
            i.unit === r.unit &&
            (!i.make || !r.make || norm(i.make) === norm(r.make))
        )
        .sort((a, c) => Number(a.sourceType !== "Actual stock") - Number(c.sourceType !== "Actual stock"))
    : [];
  const avail = candidates.reduce((sum, i) => sum + freeQty(i, items, requests), 0);
  const matchedQty = Math.min(r.qty, avail);
  const gap = Math.max(0, r.qty - matchedQty);
  let label = "Not in stock";
  let color: PillColor = "red";
  if (!r.model) {
    label = r.proposal ? "Model mapping required" : "Item Code missing";
    color = "orange";
  } else if (!candidates.length) {
    label = "Not in stock";
    color = "red";
  } else if (matchedQty >= r.qty) {
    label = "Match found";
    color = "green";
  } else if (matchedQty > 0) {
    label = "Partial match";
    color = "blue";
  } else {
    label = "No eligible surplus";
    color = "orange";
  }
  return {
    candidates,
    matchedQty,
    gap,
    label,
    color,
    stores: [...new Set(candidates.map(i => i.store))].join(", ")
  };
}

export function outstandingBOM(b: BOMLine, requests: TransferRequest[]): number {
  return Math.max(
    0,
    b.qty -
      requests
        .filter(
          r =>
            r.bomId === b.id &&
            ["Stores review", "Technical review", "Management review", "Approved", "Transferred"].includes(r.status)
        )
        .reduce((n, r) => n + r.qty, 0)
  );
}

export function incomingMatches(
  i: InventoryItem,
  bom: BOMLine[],
  requests: TransferRequest[]
): { exact: BOMLine[]; similar: BOMLine[] } {
  const exact: BOMLine[] = [];
  const similar: BOMLine[] = [];
  const words = (s: string) => new Set(String(s || "").toLowerCase().match(/[a-z][a-z0-9]{2,}/g) || []);
  const common = new Set([
    "with",
    "for",
    "and",
    "the",
    "input",
    "output",
    "module",
    "system",
    "type",
    "panel",
    "power",
    "unit",
    "material",
    "item"
  ]);
  const terms = [...words(i.name)].filter(w => !common.has(w));
  for (const b of bom.filter(line => outstandingBOM(line, requests) > 0)) {
    if (
      b.model &&
      norm(b.model) === norm(i.model) &&
      b.unit === i.unit &&
      (!i.make || !b.make || norm(i.make) === norm(b.make))
    ) {
      exact.push(b);
      continue;
    }
    const bwords = words(b.name + " " + b.description);
    const overlap = terms.filter(w => bwords.has(w)).length;
    if (b.unit === i.unit && terms.length >= 2 && overlap >= 2 && overlap / terms.length >= 0.6) {
      similar.push(b);
    }
  }
  return { exact, similar };
}

export const QUALITY_TYPES: readonly ["test" | "calibration", string][] = [
  ["test", "Test report"],
  ["calibration", "Calibration certificate"]
];

export function missingQuality(x: IntakeRecord): string[] {
  const req = x.qualityRequirements || { test: false, calibration: false };
  const docs = Array.isArray(x.qualityDocs) ? x.qualityDocs : [];
  return QUALITY_TYPES.filter(([k]) => req[k] && !docs.some(d => d.kind === k)).map(([, label]) => label);
}

export function qualityStatus(x: IntakeRecord): string {
  const missing = missingQuality(x);
  const docs = Array.isArray(x.qualityDocs) ? x.qualityDocs : [];
  if (missing.length) return "Required documents pending";
  if (x.qualityVerified) return "Verified";
  if (docs.length) return "Awaiting verification";
  if (x.qualityRequirements) return "Not required";
  return "Not recorded (legacy)";
}
