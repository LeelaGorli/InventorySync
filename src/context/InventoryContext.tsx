"use client";

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { SEED_NON_MOVING_ITEMS } from "@/data/deadStockData";
import {
  ALL_PERMISSIONS,
  demoForecasts,
  PROPOSAL_BOM,
  SEED_BOM,
  SEED_ITEMS,
  SEED_PROJECTS,
  SEED_ROLES,
  SEED_USERS
} from "@/data/seedData";
import {
  dup,
  freeQty,
  missingQuality,
  norm,
  pendingFor,
  todayISO,
  todayStr,
  uid
} from "@/lib/format";
import type {
  BOMLine,
  DemoRoleKey,
  DemoUser,
  ForecastEntry,
  IntakeRecord,
  InventoryItem,
  InventoryState,
  LedgerEvent,
  NonMovingStockItem,
  ParsedBOMRecord,
  ParsedWorkbookPreview,
  ProjectRecord,
  PurchaseRequest,
  QualityDoc,
  RoleDefinition,
  TransferRequest
} from "@/types/inventory";

const STORAGE_KEY = "stocksync-management-20261217-v1";
const BRAND_KEY = STORAGE_KEY + "-logo";

const STATIC_USER_NAME_MAP: Record<string, string> = {
  "USR-STORES": "Stores",
  "USR-SALES": "Sales",
  "USR-PURCHASE": "Purchase",
  "USR-ACCOUNTANT": "Accountant"
};

function createPurchaseRequestFromBom(
  line: BOMLine,
  availableQty: number,
  requestedBy: string
): PurchaseRequest | null {
  const safeAvail = Math.max(0, availableQty);
  const hasModel = Boolean(line.model && line.model.trim());
  if (hasModel && safeAvail >= line.qty) return null;

  const shortfallQty = Math.round((hasModel ? Math.max(0, line.qty - safeAvail) : line.qty) * 1e8) / 1e8;
  if (shortfallQty <= 0) return null;

  const reason: PurchaseRequest["reason"] = !hasModel
    ? "Code missing"
    : safeAvail > 0
      ? "Partial Stock"
      : "Not Available";

  return {
    id: uid("PR"),
    bomId: line.id,
    project: line.project,
    panel: line.panel,
    name: line.name,
    model: line.model || "",
    make: line.make || "",
    unit: line.unit,
    requiredQty: line.qty,
    availableQty: safeAvail,
    shortfallQty,
    estimatedUnitPrice: line.unitPrice,
    estimatedAmount: line.unitPrice == null ? null : Math.round(shortfallQty * line.unitPrice * 100) / 100,
    reason,
    status: "Pending Purchase",
    requestedDate: todayISO(),
    requestedBy
  };
}

function createInitialState(): InventoryState {
  return {
    items: JSON.parse(JSON.stringify(SEED_ITEMS)),
    bom: [...JSON.parse(JSON.stringify(SEED_BOM)), ...JSON.parse(JSON.stringify(PROPOSAL_BOM))],
    projects: JSON.parse(JSON.stringify(SEED_PROJECTS)),
    roles: JSON.parse(JSON.stringify(SEED_ROLES)),
    users: JSON.parse(JSON.stringify(SEED_USERS)),
    currentUserId: SEED_USERS[0].id,
    proposalDataVersion: 1,
    intakes: [],
    forecasts: demoForecasts(),
    requests: [],
    purchaseRequests: [],
    nonMovingItems: JSON.parse(JSON.stringify(SEED_NON_MOVING_ITEMS)),
    ledger: [],
    exampleStockLimitsVersion: 1
  };
}

function loadStateFromStorage(): InventoryState {
  if (typeof window === "undefined") return createInitialState();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createInitialState();
    const parsed = JSON.parse(raw) as Partial<InventoryState>;
    if (
      !Array.isArray(parsed.items) ||
      !Array.isArray(parsed.bom) ||
      !Array.isArray(parsed.requests) ||
      !Array.isArray(parsed.ledger)
    ) {
      return createInitialState();
    }
    const base = createInitialState();
    const items = parsed.items.map(item => {
      const seeded = SEED_ITEMS.find(s => s.id === item.id);
      return {
        ...item,
        ageDays: item.sourceType === "Actual stock" && item.ageDays == null ? seeded?.ageDays ?? 120 : item.ageDays,
        addedDate: item.addedDate || "2026-12-17",
        supportingDocs: Array.isArray(item.supportingDocs) ? item.supportingDocs : []
      };
    });

    const roles = (Array.isArray(parsed.roles) && parsed.roles.length ? parsed.roles : base.roles).map(role => {
      const mergedPermissions = [...new Set([...(role.permissions || []), ...ALL_PERMISSIONS])];
      if (role.isStaticDemo) {
        return {
          ...role,
          description: "Full access to all InventorySync features.",
          permissions: mergedPermissions
        };
      }
      return {
        ...role,
        permissions: mergedPermissions
      };
    });

    const users = (Array.isArray(parsed.users) && parsed.users.length ? parsed.users : base.users).map(user => {
      const normalizedName = STATIC_USER_NAME_MAP[user.id];
      if (normalizedName && user.name !== normalizedName) {
        return { ...user, name: normalizedName };
      }
      return user;
    });

    return {
      ...base,
      ...parsed,
      items,
      intakes: Array.isArray(parsed.intakes) ? parsed.intakes : [],
      forecasts: Array.isArray(parsed.forecasts) ? parsed.forecasts : demoForecasts(),
      purchaseRequests: Array.isArray(parsed.purchaseRequests) ? parsed.purchaseRequests : [],
      nonMovingItems:
        Array.isArray(parsed.nonMovingItems) && parsed.nonMovingItems.length > 0
          ? parsed.nonMovingItems
          : base.nonMovingItems,
      projects: Array.isArray(parsed.projects) && parsed.projects.length ? parsed.projects : base.projects,
      roles,
      users,
      currentUserId: parsed.currentUserId !== undefined ? parsed.currentUserId : base.currentUserId
    };
  } catch {
    return createInitialState();
  }
}

interface InventoryContextValue {
  state: InventoryState;
  hydrated: boolean;
  currentUser: DemoUser | null;
  currentRole: RoleDefinition | null;
  forecastHorizon: number;
  setForecastHorizon: (days: number) => void;
  brandLogo: string;
  saveBrandLogo: (dataUrl: string) => void;
  clearBrandLogo: () => void;
  toastMessage: string;
  showToast: (msg: string) => void;
  setStateAndSave: (updater: (prev: InventoryState) => InventoryState) => void;
  resetDemo: () => void;
  // Auth & Users / Roles
  loginWithCredentials: (identifier: string, password: string) => DemoUser;
  loginAsDemoRole: (roleKey: DemoRoleKey) => DemoUser;
  logout: () => void;
  createRole: (payload: Omit<RoleDefinition, "id">) => RoleDefinition;
  deleteRole: (roleId: string) => void;
  createUser: (payload: Omit<DemoUser, "id">) => DemoUser;
  toggleUserActive: (userId: string) => void;
  // Projects
  createProject: (payload: Omit<ProjectRecord, "id">) => ProjectRecord;
  updateProjectStatus: (projectId: string, status: ProjectRecord["status"]) => void;
  addProjectItem: (
    payload: Omit<BOMLine, "id">,
    deductFromMaster: boolean
  ) => { deducted: number; shortfallQty: number; purchaseRequestId: string | null };
  deleteBomLine: (bomId: string) => void;
  sendBomToPurchase: (bomId: string) => { request: PurchaseRequest; created: boolean };
  recordPurchaseDetails: (
    reqId: string,
    payload: {
      purchaseDate: string;
      purchaseAmount: number;
      vendor?: string;
      poReference?: string;
      notes?: string;
    }
  ) => PurchaseRequest;
  // Items & Stock
  upsertItem: (payload: Omit<InventoryItem, "id">, existingId?: string, stockOnly?: boolean) => void;
  applyDemoLimits: () => number;
  recordOutboundMovement: (itemId: string, type: "Issue" | "Reject", qty: number, project: string, note: string, verifier: string) => void;
  registerIntake: (payload: {
    itemId: string;
    type: "Receipt" | "Return";
    qty: number;
    project: string;
    reference: string;
    receiver: string;
    qualityRequirements: { test: boolean; calibration: boolean };
    qualityDocs: QualityDoc[];
  }) => void;
  attachIntakeDocs: (intakeId: string, docs: QualityDoc[]) => void;
  inspectIntake: (intakeId: string, usable: number, inspector: string, reason: string, documentsVerified: boolean) => IntakeRecord;
  saveBomLine: (payload: Omit<BOMLine, "id">, existingId?: string) => void;
  commitBomBatchRecords: (records: ParsedBOMRecord[], replaceIds: Set<string>) => void;
  confirmBomWithStockDeduction: (
    records: ParsedBOMRecord[],
    sourceLabel: string,
    targetProjectCode?: string
  ) => {
    importedCount: number;
    deductedUnits: number;
    updatedItemCount: number;
    purchaseRequestCount: number;
    purchaseProject: string;
  };
  createReuseRequests: (allocs: { bom: BOMLine; item: InventoryItem; qty: number }[]) => number;
  advanceRequest: (reqId: string, step: "stores" | "tech" | "manager" | "transfer", reviewer: string) => void;
  rejectRequest: (reqId: string, reason: string) => void;
  saveEstimate: (payload: Omit<ForecastEntry, "id">, existingId?: string) => void;
  deleteEstimate: (estimateId: string) => void;
  setPlanLimits: (itemId: string, min: number | null, max: number | null) => void;
  commitMasterItems: (records: Omit<InventoryItem, "id">[]) => number;
  commitWorkbookImport: (preview: ParsedWorkbookPreview, replaceBomIds?: Set<string>) => void;
  importNonMovingItems: (records: Omit<NonMovingStockItem, "id">[], replaceExisting?: boolean) => number;
  deleteNonMovingItem: (id: string) => void;
  clearNonMovingItems: () => void;
}

const InventoryContext = createContext<InventoryContextValue | null>(null);

export function InventoryProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<InventoryState>(() => createInitialState());
  const [hydrated, setHydrated] = useState(false);
  const [forecastHorizon, setForecastHorizon] = useState<number>(90);
  const [brandLogo, setBrandLogo] = useState<string>("");
  const [toastMessage, setToastMessage] = useState<string>("");
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setState(loadStateFromStorage());
    try {
      const savedLogo = window.localStorage.getItem(BRAND_KEY) || "";
      if (/^data:image\/(?:png|jpeg|webp);base64,[a-zA-Z0-9+/=]+$/.test(savedLogo)) {
        setBrandLogo(savedLogo);
      }
    } catch {}
    setHydrated(true);
  }, []);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastMessage(""), 3600);
  }, []);

  const persist = useCallback((next: InventoryState) => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      throw Error("Browser storage limit reached. Try clearing old demo data or using smaller files.");
    }
  }, []);

  const setStateAndSave = useCallback(
    (updater: (prev: InventoryState) => InventoryState) => {
      setState(prev => {
        const next = updater(prev);
        persist(next);
        return next;
      });
    },
    [persist]
  );

  const saveBrandLogo = useCallback((dataUrl: string) => {
    try {
      window.localStorage.setItem(BRAND_KEY, dataUrl);
      setBrandLogo(dataUrl);
    } catch {
      throw Error("Not enough browser storage to save this logo.");
    }
  }, []);

  const clearBrandLogo = useCallback(() => {
    try {
      window.localStorage.removeItem(BRAND_KEY);
      setBrandLogo("");
    } catch {}
  }, []);

  const resetDemo = useCallback(() => {
    const fresh = createInitialState();
    setState(fresh);
    setForecastHorizon(90);
    persist(fresh);
    showToast("Demo reset to imported source data.");
  }, [persist, showToast]);

  const currentUser = state.users.find(u => u.id === state.currentUserId) || null;
  const currentRole = currentUser ? state.roles.find(r => r.key === currentUser.roleKey) || null : null;

  const loginWithCredentials = useCallback(
    (identifier: string, password: string) => {
      const idNorm = identifier.trim().toLowerCase();
      const found = state.users.find(
        u => (u.email.toLowerCase() === idNorm || u.name.toLowerCase() === idNorm) && u.password === password
      );
      if (!found) throw Error("Invalid email/username or password.");
      if (!found.active) throw Error("This user account is inactive.");
      setStateAndSave(prev => ({ ...prev, currentUserId: found.id }));
      return found;
    },
    [state.users, setStateAndSave]
  );

  const loginAsDemoRole = useCallback(
    (roleKey: DemoRoleKey) => {
      const found = state.users.find(u => u.roleKey === roleKey && u.active);
      if (!found) throw Error(`No active user found for role ${roleKey}.`);
      setStateAndSave(prev => ({ ...prev, currentUserId: found.id }));
      return found;
    },
    [state.users, setStateAndSave]
  );

  const logout = useCallback(() => {
    setStateAndSave(prev => ({ ...prev, currentUserId: null }));
  }, [setStateAndSave]);

  const createRole = useCallback(
    (payload: Omit<RoleDefinition, "id">) => {
      const cleanKey = payload.key.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "");
      if (!cleanKey || !payload.name.trim()) throw Error("Role name and role key are required.");
      let created!: RoleDefinition;
      setStateAndSave(prev => {
        if (prev.roles.some(r => r.key === cleanKey)) {
          throw Error(`Role key "${cleanKey}" already exists.`);
        }
        created = {
          ...payload,
          id: uid("ROLE"),
          key: cleanKey,
          name: payload.name.trim(),
          description: payload.description.trim(),
          isStaticDemo: false
        };
        return { ...prev, roles: [...prev.roles, created] };
      });
      return created;
    },
    [setStateAndSave]
  );

  const deleteRole = useCallback(
    (roleId: string) => {
      setStateAndSave(prev => {
        const target = prev.roles.find(r => r.id === roleId);
        if (!target) return prev;
        if (target.isStaticDemo) throw Error("Static demo roles cannot be deleted.");
        if (prev.users.some(u => u.roleKey === target.key)) {
          throw Error("Reassign users from this role before deleting it.");
        }
        return { ...prev, roles: prev.roles.filter(r => r.id !== roleId) };
      });
    },
    [setStateAndSave]
  );

  const createUser = useCallback(
    (payload: Omit<DemoUser, "id">) => {
      if (!payload.name.trim() || !payload.email.trim() || !payload.password.trim()) {
        throw Error("Name, email/username, and password are required.");
      }
      let created!: DemoUser;
      setStateAndSave(prev => {
        if (prev.users.some(u => u.email.toLowerCase() === payload.email.trim().toLowerCase())) {
          throw Error("A user with this email already exists.");
        }
        created = {
          ...payload,
          id: uid("USR"),
          name: payload.name.trim(),
          email: payload.email.trim().toLowerCase(),
          department: payload.department.trim() || "Operations",
          isStaticDemo: false
        };
        return { ...prev, users: [...prev.users, created] };
      });
      return created;
    },
    [setStateAndSave]
  );

  const toggleUserActive = useCallback(
    (userId: string) => {
      setStateAndSave(prev => ({
        ...prev,
        users: prev.users.map(u => (u.id === userId ? { ...u, active: !u.active } : u))
      }));
    },
    [setStateAndSave]
  );

  const createProject = useCallback(
    (payload: Omit<ProjectRecord, "id">) => {
      const code = payload.code.trim().toUpperCase();
      if (!code || !payload.name.trim()) throw Error("Project code and project name are required.");
      let created!: ProjectRecord;
      setStateAndSave(prev => {
        if (prev.projects.some(p => p.code.toLowerCase() === code.toLowerCase())) {
          throw Error(`Project code ${code} already exists.`);
        }
        created = {
          ...payload,
          id: uid("PRJ"),
          code,
          name: payload.name.trim(),
          client: payload.client.trim() || "Internal",
          owner: payload.owner.trim() || "Project Lead"
        };
        return { ...prev, projects: [created, ...prev.projects] };
      });
      return created;
    },
    [setStateAndSave]
  );

  const updateProjectStatus = useCallback(
    (projectId: string, status: ProjectRecord["status"]) => {
      setStateAndSave(prev => ({
        ...prev,
        projects: prev.projects.map(p => (p.id === projectId ? { ...p, status } : p))
      }));
    },
    [setStateAndSave]
  );

  const postMovementOnItem = useCallback(
    (
      prev: InventoryState,
      itemId: string,
      rec: Omit<LedgerEvent, "ref" | "itemId" | "delta" | "sourceType">,
      delta: number
    ) => {
      const target = prev.items.find(x => x.id === itemId);
      if (!target) throw Error("Item not found.");
      const isoDate = rec.isoDate || todayISO();
      const event: LedgerEvent = {
        ...rec,
        isoDate,
        itemId,
        delta,
        sourceType: target.sourceType,
        ref: uid("MV")
      };
      const items = prev.items.map(x =>
        x.id === itemId ? { ...x, lastMovedIso: isoDate, ageDays: 0 } : x
      );
      return {
        nextState: { ...prev, items, ledger: [...prev.ledger, event] },
        event
      };
    },
    []
  );

  const addProjectItem = useCallback(
    (payload: Omit<BOMLine, "id">, deductFromMaster: boolean) => {
      if (!payload.project || !payload.name || payload.qty <= 0) {
        throw Error("Project, item name and positive quantity are required.");
      }

      const matchedNow = payload.model
        ? state.items.filter(
            i =>
              norm(i.model) === norm(payload.model) &&
              i.unit === payload.unit &&
              i.qty > 0 &&
              (!i.make || !payload.make || norm(i.make) === norm(payload.make))
          )
        : [];
      const availableNow = matchedNow.reduce((sum, i) => sum + Math.max(0, i.qty), 0);
      const deductedEstimate = deductFromMaster && payload.model ? Math.min(availableNow, payload.qty) : 0;
      const hasModel = Boolean(payload.model && payload.model.trim());
      const shortfallNow = hasModel ? Math.max(0, Math.round((payload.qty - availableNow) * 1e8) / 1e8) : payload.qty;
      const newLineId = uid("B");
      const newPrId = shortfallNow > 0 ? uid("PR") : null;

      setStateAndSave(prev => {
        const newLine: BOMLine = { ...payload, id: newLineId };
        let working: InventoryState = { ...prev, bom: [...prev.bom, newLine] };

        const matchedCandidates = payload.model
          ? working.items
              .filter(
                i =>
                  norm(i.model) === norm(payload.model) &&
                  i.unit === payload.unit &&
                  i.qty > 0 &&
                  (!i.make || !payload.make || norm(i.make) === norm(payload.make))
              )
              .sort((a, b) => Number(a.sourceType !== "Actual stock") - Number(b.sourceType !== "Actual stock"))
          : [];

        const availableBefore = matchedCandidates.reduce((sum, i) => sum + Math.max(0, i.qty), 0);

        if (deductFromMaster && payload.model) {
          let remainingNeed = payload.qty;
          for (const candidate of matchedCandidates) {
            if (remainingNeed <= 0) break;
            const take = Math.min(candidate.qty, remainingNeed);
            if (take > 0) {
              working = {
                ...working,
                items: working.items.map(x => (x.id === candidate.id ? { ...x, qty: x.qty - take } : x))
              };
              working = postMovementOnItem(
                working,
                candidate.id,
                {
                  date: todayStr(),
                  isoDate: todayISO(),
                  type: "Issue",
                  model: candidate.model,
                  from: candidate.store,
                  to: `${payload.project} / ${payload.panel}`,
                  qty: take,
                  unit: candidate.unit,
                  value: take * candidate.price,
                  note: `Project item allocation · ${payload.project}`
                },
                -take
              ).nextState;
              remainingNeed -= take;
            }
          }
        }

        const pr = createPurchaseRequestFromBom(
          newLine,
          availableBefore,
          currentUser?.name || "Project Team"
        );
        if (pr) {
          working = {
            ...working,
            purchaseRequests: [{ ...pr, id: newPrId || pr.id }, ...working.purchaseRequests]
          };
        }

        return working;
      });
      return { deducted: deductedEstimate, shortfallQty: shortfallNow, purchaseRequestId: newPrId };
    },
    [currentUser?.name, postMovementOnItem, setStateAndSave, state.items]
  );

  const deleteBomLine = useCallback(
    (bomId: string) => {
      setStateAndSave(prev => {
        if (prev.requests.some(r => r.bomId === bomId && r.status !== "Rejected")) {
          throw Error("Cannot delete a BOM line with active or completed transfer requests.");
        }
        return {
          ...prev,
          bom: prev.bom.filter(b => b.id !== bomId),
          purchaseRequests: prev.purchaseRequests.filter(
            pr => !(pr.bomId === bomId && pr.status === "Pending Purchase")
          )
        };
      });
    },
    [setStateAndSave]
  );

  const sendBomToPurchase = useCallback(
    (bomId: string) => {
      const line = state.bom.find(b => b.id === bomId);
      if (!line) throw Error("BOM item not found.");

      const existing = state.purchaseRequests.find(pr => pr.bomId === bomId);
      if (existing) {
        return { request: existing, created: false };
      }

      const availableQty = line.model
        ? state.items
            .filter(
              i =>
                norm(i.model) === norm(line.model) &&
                i.unit === line.unit &&
                i.qty > 0 &&
                (!i.make || !line.make || norm(i.make) === norm(line.make))
            )
            .reduce((sum, i) => sum + Math.max(0, i.qty), 0)
        : 0;

      const pr = createPurchaseRequestFromBom(
        line,
        availableQty,
        currentUser?.name || "Project Team"
      );
      if (!pr) {
        throw Error("This item is already available in stock.");
      }

      setStateAndSave(prev => {
        if (prev.purchaseRequests.some(x => x.bomId === bomId)) return prev;
        return {
          ...prev,
          purchaseRequests: [pr, ...prev.purchaseRequests]
        };
      });
      return { request: pr, created: true };
    },
    [currentUser?.name, setStateAndSave, state.bom, state.items, state.purchaseRequests]
  );

  const recordPurchaseDetails = useCallback(
    (
      reqId: string,
      payload: {
        purchaseDate: string;
        purchaseAmount: number;
        vendor?: string;
        poReference?: string;
        notes?: string;
      }
    ) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(payload.purchaseDate)) {
        throw Error("Please select a valid purchase date.");
      }
      if (!Number.isFinite(payload.purchaseAmount) || payload.purchaseAmount <= 0) {
        throw Error("Enter a valid positive purchase amount.");
      }
      let updated!: PurchaseRequest;
      setStateAndSave(prev => {
        const target = prev.purchaseRequests.find(pr => pr.id === reqId);
        if (!target) throw Error("Purchase request not found.");
        updated = {
          ...target,
          purchaseDate: payload.purchaseDate,
          purchaseAmount: Math.round(payload.purchaseAmount * 100) / 100,
          vendor: payload.vendor?.trim() || undefined,
          poReference: payload.poReference?.trim() || undefined,
          notes: payload.notes?.trim() || undefined,
          status: "Purchased",
          updatedBy: currentUser?.name || "Purchase"
        };
        return {
          ...prev,
          purchaseRequests: prev.purchaseRequests.map(pr => (pr.id === reqId ? updated : pr))
        };
      });
      return updated;
    },
    [currentUser?.name, setStateAndSave]
  );

  const confirmBomWithStockDeduction = useCallback(
    (records: ParsedBOMRecord[], sourceLabel: string, targetProjectCode?: string) => {
      if (!records.length) throw Error("No BOM rows remaining to confirm.");

      // Pre-calculate summary deterministically from current state snapshot
      const simQty = new Map<string, number>();
      state.items.forEach(i => simQty.set(i.id, i.qty));
      let simDeducted = 0;
      let simPurchaseCount = 0;
      let purchaseProject = targetProjectCode?.trim() || "";
      const simTouched = new Set<string>();

      for (const r of records) {
        const project = (targetProjectCode || r.project).trim();
        const candidates =
          r.model && r.qty > 0
            ? state.items
                .filter(
                  i =>
                    norm(i.model) === norm(r.model) &&
                    i.unit === r.unit &&
                    (simQty.get(i.id) || 0) > 0 &&
                    (!i.make || !r.make || norm(i.make) === norm(r.make))
                )
                .sort((a, b) => Number(a.sourceType !== "Actual stock") - Number(b.sourceType !== "Actual stock"))
            : [];
        const availBefore = candidates.reduce((s, i) => s + Math.max(0, simQty.get(i.id) || 0), 0);
        let need = r.qty;
        for (const cand of candidates) {
          if (need <= 0) break;
          const avail = simQty.get(cand.id) || 0;
          const take = Math.min(avail, need);
          if (take > 0) {
            simQty.set(cand.id, avail - take);
            simDeducted += take;
            need -= take;
            simTouched.add(cand.id);
          }
        }
        const hasModel = Boolean(r.model && r.model.trim());
        if (!hasModel || availBefore < r.qty) {
          simPurchaseCount++;
          if (!purchaseProject) purchaseProject = project;
        }
      }

      setStateAndSave(prev => {
        let working: InventoryState = { ...prev };

        // Auto-register any new project codes found in this BOM into Projects
        const projectCodes = new Set(
          records.map(r => (targetProjectCode || r.project).trim()).filter(Boolean)
        );
        const existingCodes = new Set(working.projects.map(p => p.code.toLowerCase()));
        const newProjects: ProjectRecord[] = [];
        for (const code of projectCodes) {
          if (!existingCodes.has(code.toLowerCase())) {
            newProjects.push({
              id: uid("PRJ"),
              code,
              name: `${code} · Imported BOM Project`,
              client: "Uploaded via BOM",
              owner: currentUser?.name || "Project Owner",
              startDate: todayISO(),
              targetDate: todayISO(),
              status: "Active",
              notes: `Auto-created from ${sourceLabel}`
            });
          }
        }
        if (newProjects.length) {
          working = { ...working, projects: [...newProjects, ...working.projects] };
        }

        const newBomLines: BOMLine[] = [];
        const newPurchaseRequests: PurchaseRequest[] = [];

        for (const r of records) {
          const project = (targetProjectCode || r.project).trim();
          const line: BOMLine = { ...r, project, id: uid("B") };
          newBomLines.push(line);

          const candidates =
            r.model && r.qty > 0
              ? working.items
                  .filter(
                    i =>
                      norm(i.model) === norm(r.model) &&
                      i.unit === r.unit &&
                      i.qty > 0 &&
                      (!i.make || !r.make || norm(i.make) === norm(r.make))
                  )
                  .sort((a, b) => Number(a.sourceType !== "Actual stock") - Number(b.sourceType !== "Actual stock"))
              : [];

          const availableBefore = candidates.reduce((sum, i) => sum + Math.max(0, i.qty), 0);

          if (r.model && r.qty > 0) {
            let need = r.qty;
            for (const cand of candidates) {
              if (need <= 0) break;
              const take = Math.min(cand.qty, need);
              if (take > 0) {
                working = {
                  ...working,
                  items: working.items.map(x => (x.id === cand.id ? { ...x, qty: x.qty - take } : x))
                };
                working = postMovementOnItem(
                  working,
                  cand.id,
                  {
                    date: todayStr(),
                    isoDate: todayISO(),
                    type: "Issue",
                    model: cand.model,
                    from: cand.store,
                    to: `${project} / ${r.panel}`,
                    qty: take,
                    unit: cand.unit,
                    value: take * cand.price,
                    note: `BOM confirmed (${sourceLabel})`
                  },
                  -take
                ).nextState;
                need -= take;
              }
            }
          }

          const pr = createPurchaseRequestFromBom(
            line,
            availableBefore,
            currentUser?.name || "Project Team"
          );
          if (pr) {
            newPurchaseRequests.push(pr);
          }
        }

        return {
          ...working,
          bom: [...working.bom, ...newBomLines],
          purchaseRequests: [...newPurchaseRequests, ...working.purchaseRequests]
        };
      });

      return {
        importedCount: records.length,
        deductedUnits: simDeducted,
        updatedItemCount: simTouched.size,
        purchaseRequestCount: simPurchaseCount,
        purchaseProject
      };
    },
    [currentUser?.name, postMovementOnItem, setStateAndSave, state.items]
  );

  const upsertItem = useCallback(
    (payload: Omit<InventoryItem, "id">, existingId?: string, stockOnly = false) => {
      setStateAndSave(prev => {
        const existing = existingId ? prev.items.find(x => x.id === existingId) : undefined;
        if (payload.min != null && payload.max != null && payload.min > payload.max) {
          throw Error("Maximum must be greater than or equal to minimum.");
        }
        if (payload.unit === "pcs" && (!Number.isInteger(payload.qty) || !Number.isInteger(payload.allocated))) {
          throw Error("Piece quantities must be whole numbers.");
        }
        if (payload.allocated > payload.qty) {
          throw Error("Allocated stock cannot exceed on-hand quantity.");
        }
        if (
          !stockOnly &&
          (!existing || norm(payload.model) !== norm(existing.model)) &&
          prev.items.some(x => x.id !== existing?.id && x.store === payload.store && norm(x.model) === norm(payload.model))
        ) {
          throw Error("This Item Code already exists in the selected store. Review the existing entry.");
        }
        if (!payload.name || !payload.model || !payload.project) {
          throw Error("Required text fields cannot be blank.");
        }

        if (existing) {
          const pend = pendingFor(existing, prev.requests);
          if (
            pend > 0 &&
            (payload.qty - payload.allocated - (payload.min ?? 0) < pend ||
              !["Good", "Not inspected"].includes(payload.condition) ||
              norm(payload.model) !== norm(existing.model) ||
              payload.unit !== existing.unit)
          ) {
            throw Error("Resolve pending transfers before changing reserved stock, model or unit.");
          }
          if ((payload.store === "Quotation demo stock") !== (existing.sourceType === "Quotation stock (demo)")) {
            throw Error("Use Excel import to change physical versus assumed stock classification.");
          }
          if (
            prev.intakes.some(x => x.itemId === existing.id && x.status === "Pending inspection") &&
            (payload.model !== existing.model || payload.store !== existing.store || payload.unit !== existing.unit)
          ) {
            throw Error("Resolve incoming inspection before changing item identity or location.");
          }
          if (
            (prev.ledger.some(x => x.itemId === existing.id) || payload.qty !== existing.qty) &&
            (payload.model !== existing.model || payload.store !== existing.store || payload.unit !== existing.unit)
          ) {
            throw Error("Existing stock movement records must retain their original identity, unit and location.");
          }

          let working = { ...prev };
          const delta = payload.qty - existing.qty;
          if (delta) {
            working = postMovementOnItem(
              working,
              existing.id,
              {
                date: todayStr(),
                isoDate: todayISO(),
                type: "Adjustment",
                model: payload.model,
                from: payload.store,
                to: payload.project,
                qty: Math.abs(delta),
                unit: payload.unit,
                value: Math.abs(delta) * payload.price,
                note: delta > 0 ? "Stock adjustment +" + delta : "Stock adjustment " + delta
              },
              delta
            ).nextState;
          }

          const demoLimits = payload.min !== existing.min || payload.max !== existing.max ? false : existing.demoLimits;
          const updated: InventoryItem = {
            ...existing,
            ...payload,
            demoLimits,
            sourceType: existing.sourceType,
            addedDate: payload.addedDate || existing.addedDate || todayISO(),
            supportingDocs: payload.supportingDocs ?? existing.supportingDocs ?? []
          };
          return {
            ...working,
            items: working.items.map(x => (x.id === existing.id ? updated : x))
          };
        }

        const nextId =
          "SS-" +
          String(Math.max(0, ...prev.items.map(x => Number(x.id.split("-")[1]) || 0)) + 1).padStart(4, "0");
        const created: InventoryItem = {
          ...payload,
          id: nextId,
          sourceType: payload.store === "Quotation demo stock" ? "Quotation stock (demo)" : "Actual stock",
          ageDays: 0,
          addedDate: payload.addedDate || todayISO(),
          supportingDocs: payload.supportingDocs || []
        };
        return { ...prev, items: [...prev.items, created] };
      });
    },
    [postMovementOnItem, setStateAndSave]
  );

  const applyDemoLimits = useCallback(() => {
    let applied = 0;
    setStateAndSave(prev => {
      const targets = prev.items.filter(i => i.sourceType === "Actual stock" && i.min == null && i.max == null).slice(0, 3);
      applied = targets.length;
      const updates = new Map<string, { min: number; max: number }>();
      targets.forEach((i, n) => {
        const qVal = i.qty;
        const min = n === 0 ? qVal + 1 : n === 1 ? Math.max(0, Math.floor(qVal / 4)) : Math.max(0, Math.floor(qVal / 3));
        const max = n === 0 ? qVal + 5 : n === 1 ? Math.max(min, qVal - 1) : qVal + 5;
        updates.set(i.id, { min, max });
      });
      return {
        ...prev,
        items: prev.items.map(i => {
          const u = updates.get(i.id);
          return u ? { ...i, min: u.min, max: u.max, demoLimits: true } : i;
        })
      };
    });
    return applied;
  }, [setStateAndSave]);

  const recordOutboundMovement = useCallback(
    (itemId: string, type: "Issue" | "Reject", qty: number, project: string, note: string, verifier: string) => {
      setStateAndSave(prev => {
        const i = prev.items.find(x => x.id === itemId);
        if (!i || i.sourceType !== "Actual stock") throw Error("Select an existing physical item.");
        if (!Number.isFinite(qty) || qty <= 0 || (i.unit === "pcs" && !Number.isInteger(qty))) {
          throw Error("Enter a positive quantity in the item unit.");
        }
        const pend = pendingFor(i, prev.requests);
        if (qty > i.qty - pend - i.allocated - (pend > 0 ? i.min ?? 0 : 0)) {
          throw Error("Insufficient unallocated stock after active transfer reservations.");
        }
        if (type === "Issue" && (dup(i, prev.items) || i.condition !== "Good")) {
          throw Error("Verify model and material condition under Stock Control before issue.");
        }
        const updatedItems = prev.items.map(x =>
          x.id === i.id ? { ...x, qty: x.qty - qty, rejected: type === "Reject" ? x.rejected + qty : x.rejected } : x
        );
        return postMovementOnItem(
          { ...prev, items: updatedItems },
          i.id,
          {
            date: todayStr(),
            isoDate: todayISO(),
            type,
            model: i.model,
            from: i.store,
            to: project,
            qty,
            unit: i.unit,
            value: qty * i.price,
            note: note + " · Stores: " + verifier
          },
          -qty
        ).nextState;
      });
    },
    [postMovementOnItem, setStateAndSave]
  );

  const registerIntake = useCallback(
    (payload: {
      itemId: string;
      type: "Receipt" | "Return";
      qty: number;
      project: string;
      reference: string;
      receiver: string;
      qualityRequirements: { test: boolean; calibration: boolean };
      qualityDocs: QualityDoc[];
    }) => {
      setStateAndSave(prev => {
        const i = prev.items.find(x => x.id === payload.itemId);
        if (!i || i.sourceType !== "Actual stock") throw Error("Choose a physical stock item.");
        if (!Number.isFinite(payload.qty) || payload.qty <= 0 || (i.unit === "pcs" && !Number.isInteger(payload.qty))) {
          throw Error("Enter a valid positive incoming quantity.");
        }
        if (!payload.project || !payload.reference || !payload.receiver) {
          throw Error("Enter vendor name, receipt reference and receiver.");
        }
        if (
          prev.intakes.some(
            x =>
              x.itemId === i.id &&
              x.type === payload.type &&
              x.reference.toLowerCase() === payload.reference.toLowerCase()
          )
        ) {
          throw Error("This incoming material reference is already registered.");
        }
        const record: IntakeRecord = {
          id: uid("IN"),
          itemId: i.id,
          model: i.model,
          store: i.store,
          unit: i.unit,
          name: i.name,
          make: i.make || "",
          type: payload.type,
          qty: payload.qty,
          project: payload.project,
          reference: payload.reference,
          receiver: payload.receiver,
          date: todayStr(),
          status: "Pending inspection",
          usable: 0,
          rejected: 0,
          qualityRequirements: payload.qualityRequirements,
          qualityDocs: payload.qualityDocs,
          qualityVerified: false
        };
        return { ...prev, intakes: [...prev.intakes, record] };
      });
    },
    [setStateAndSave]
  );

  const attachIntakeDocs = useCallback(
    (intakeId: string, docs: QualityDoc[]) => {
      setStateAndSave(prev => ({
        ...prev,
        intakes: prev.intakes.map(x =>
          x.id === intakeId ? { ...x, qualityDocs: [...(x.qualityDocs || []), ...docs] } : x
        )
      }));
    },
    [setStateAndSave]
  );

  const inspectIntake = useCallback(
    (intakeId: string, usable: number, inspector: string, reason: string, documentsVerified: boolean) => {
      let updatedRecord!: IntakeRecord;
      setStateAndSave(prev => {
        const record = prev.intakes.find(x => x.id === intakeId);
        if (!record || record.status !== "Pending inspection") throw Error("This intake has already been reviewed.");
        const i = prev.items.find(
          x =>
            x.sourceType === "Actual stock" &&
            x.id === record.itemId &&
            norm(x.model) === norm(record.model) &&
            x.store === record.store &&
            x.unit === record.unit
        );
        if (!i) throw Error("The stock item identity has changed. Resolve the mapping first.");
        if (!Number.isFinite(usable) || usable < 0 || usable > record.qty || (i.unit === "pcs" && !Number.isInteger(usable))) {
          throw Error("Reusable quantity must be between zero and the received quantity.");
        }
        if (!inspector || !reason) throw Error("Enter Stores evaluator and inspection observations / disposition.");
        const missing = missingQuality(record);
        if (usable > 0 && missing.length) throw Error("Required receipt documents are missing: " + missing.join(", "));
        if (usable > 0 && (record.qualityDocs?.length || 0) > 0 && !documentsVerified) {
          throw Error("Verify the attached test reports / calibration certificates before approving usable stock.");
        }
        if (usable > 0 && (dup(i, prev.items) || ["Review required", "Damaged"].includes(i.condition))) {
          throw Error("Resolve the existing item-code conflict or condition under Stock Control before accepting usable material.");
        }

        const rejected = Math.round((record.qty - usable) * 1e8) / 1e8;
        let working = { ...prev };
        let movementRef: string | undefined;

        if (usable > 0) {
          working = {
            ...working,
            items: working.items.map(x =>
              x.id === i.id ? { ...x, qty: x.qty + usable, condition: x.qty === 0 ? "Good" : x.condition } : x
            )
          };
          const res = postMovementOnItem(
            working,
            i.id,
            {
              date: todayStr(),
              isoDate: todayISO(),
              type: record.type,
              model: i.model,
              from: record.project,
              to: i.store,
              qty: usable,
              unit: i.unit,
              value: usable * i.price,
              note: record.reference + " · " + record.id + " · Stores accepted: " + inspector + " · " + reason
            },
            usable
          );
          working = res.nextState;
          movementRef = res.event.ref;
        }

        updatedRecord = {
          ...record,
          usable,
          rejected,
          inspector,
          reason,
          movementRef,
          qualityVerified: (record.qualityDocs?.length || 0) > 0 && documentsVerified && missing.length === 0,
          reviewDate: todayStr(),
          status: usable === 0 ? "Not reusable" : rejected > 0 ? "Partially reusable" : "Reusable"
        };

        return {
          ...working,
          intakes: working.intakes.map(x => (x.id === intakeId ? updatedRecord : x))
        };
      });
      return updatedRecord;
    },
    [postMovementOnItem, setStateAndSave]
  );

  const saveBomLine = useCallback(
    (payload: Omit<BOMLine, "id">, existingId?: string) => {
      setStateAndSave(prev => {
        if (!payload.project || !payload.panel || !payload.name || payload.qty <= 0 || (payload.unit === "pcs" && !Number.isInteger(payload.qty))) {
          throw Error("Enter valid project, panel, description and quantity.");
        }
        if (existingId) {
          return {
            ...prev,
            bom: prev.bom.map(b => (b.id === existingId ? { ...b, ...payload } : b))
          };
        }
        return {
          ...prev,
          bom: [...prev.bom, { id: uid("B"), ...payload }]
        };
      });
    },
    [setStateAndSave]
  );

  const commitBomBatchRecords = useCallback(
    (records: ParsedBOMRecord[], replaceIds: Set<string>) => {
      setStateAndSave(prev => ({
        ...prev,
        bom: [...prev.bom.filter(r => !replaceIds.has(r.id)), ...records.map(r => ({ ...r, id: uid("B") }))]
      }));
    },
    [setStateAndSave]
  );

  const createReuseRequests = useCallback(
    (allocs: { bom: BOMLine; item: InventoryItem; qty: number }[]) => {
      let createdCount = 0;
      setStateAndSave(prev => {
        const newReqs: TransferRequest[] = [];
        const tempReqs = [...prev.requests];
        for (const { bom, item, qty: requested } of allocs) {
          const currentItem = prev.items.find(x => x.id === item.id);
          if (!currentItem) continue;
          const available = freeQty(currentItem, prev.items, tempReqs);
          const qty = Math.min(requested, available);
          if (qty <= 0) continue;
          const req: TransferRequest = {
            id: uid("TR"),
            bomId: bom.id,
            itemId: currentItem.id,
            model: currentItem.model,
            from: currentItem.project + " / " + currentItem.store,
            to: bom.project,
            panel: bom.panel,
            qty,
            unit: currentItem.unit,
            unitPrice: currentItem.price,
            avoidancePrice: bom.unitPrice,
            sourceType: currentItem.sourceType,
            status: "Stores review",
            date: todayStr()
          };
          newReqs.push(req);
          tempReqs.push(req);
        }
        createdCount = newReqs.length;
        return { ...prev, requests: [...prev.requests, ...newReqs] };
      });
      return createdCount;
    },
    [setStateAndSave]
  );

  const advanceRequest = useCallback(
    (reqId: string, step: "stores" | "tech" | "manager" | "transfer", reviewer: string) => {
      setStateAndSave(prev => {
        const r = prev.requests.find(x => x.id === reqId);
        if (!r) throw Error("Request not found.");
        const i = prev.items.find(x => x.id === r.itemId);
        if (!i) throw Error("Source item not found.");

        if (step === "stores") {
          if (r.status !== "Stores review" || freeQty(i, prev.items, prev.requests, r.id) < r.qty) {
            throw Error("Insufficient eligible stock. Review inventory.");
          }
          return {
            ...prev,
            items: prev.items.map(x => (x.id === i.id ? { ...x, condition: "Good" } : x)),
            requests: prev.requests.map(x =>
              x.id === r.id ? { ...x, storesBy: reviewer, status: "Technical review" } : x
            )
          };
        }

        if (step === "tech") {
          if (
            r.status !== "Technical review" ||
            !r.storesBy ||
            dup(i, prev.items) ||
            i.condition !== "Good" ||
            freeQty(i, prev.items, prev.requests, r.id) < r.qty
          ) {
            throw Error("Item is no longer eligible or surplus is insufficient. Review stock.");
          }
          return {
            ...prev,
            requests: prev.requests.map(x =>
              x.id === r.id ? { ...x, techBy: reviewer, status: "Management review" } : x
            )
          };
        }

        if (step === "manager") {
          if (r.status !== "Management review" || !r.techBy) {
            throw Error("Complete Engineering review first.");
          }
          return {
            ...prev,
            requests: prev.requests.map(x =>
              x.id === r.id ? { ...x, managerBy: reviewer, status: "Approved" } : x
            )
          };
        }

        if (
          r.status !== "Approved" ||
          i.condition !== "Good" ||
          freeQty(i, prev.items, prev.requests, r.id) < r.qty
        ) {
          throw Error("Not enough eligible surplus. Review current stock before transfer.");
        }
        const working: InventoryState = {
          ...prev,
          items: prev.items.map(x => (x.id === i.id ? { ...x, qty: x.qty - r.qty } : x)),
          requests: prev.requests.map(x => (x.id === r.id ? { ...x, status: "Transferred" } : x))
        };
        return postMovementOnItem(
          working,
          i.id,
          {
            date: todayStr(),
            isoDate: todayISO(),
            type: "Transfer",
            model: r.model,
            from: r.from,
            to: r.to + " / " + r.panel,
            qty: r.qty,
            unit: r.unit,
            value: r.qty * r.unitPrice,
            avoidance: r.avoidancePrice == null ? null : r.qty * r.avoidancePrice,
            note: "Approved reuse · " + r.id + " · " + r.sourceType
          },
          -r.qty
        ).nextState;
      });
    },
    [postMovementOnItem, setStateAndSave]
  );

  const rejectRequest = useCallback(
    (reqId: string, reason: string) => {
      setStateAndSave(prev => ({
        ...prev,
        requests: prev.requests.map(x => (x.id === reqId ? { ...x, status: "Rejected", note: reason } : x))
      }));
    },
    [setStateAndSave]
  );

  const saveEstimate = useCallback(
    (payload: Omit<ForecastEntry, "id">, existingId?: string) => {
      setStateAndSave(prev => ({
        ...prev,
        forecasts: existingId
          ? prev.forecasts.map(f => (f.id === existingId ? { ...f, ...payload } : f))
          : [...prev.forecasts, { ...payload, id: uid("F") }]
      }));
    },
    [setStateAndSave]
  );

  const deleteEstimate = useCallback(
    (estimateId: string) => {
      setStateAndSave(prev => ({
        ...prev,
        forecasts: prev.forecasts.filter(f => f.id !== estimateId)
      }));
    },
    [setStateAndSave]
  );

  const setPlanLimits = useCallback(
    (itemId: string, min: number | null, max: number | null) => {
      setStateAndSave(prev => {
        const i = prev.items.find(x => x.id === itemId);
        if (!i || i.sourceType !== "Actual stock") throw Error("Select a physical stock item.");
        if (
          (min != null && (!Number.isFinite(min) || min < 0)) ||
          (max != null && (!Number.isFinite(max) || max < 0)) ||
          (min != null && max != null && min > max) ||
          (i.unit === "pcs" && ((min != null && !Number.isInteger(min)) || (max != null && !Number.isInteger(max))))
        ) {
          throw Error("Enter valid nonnegative minimum and maximum in the item unit. Maximum must be at least minimum.");
        }
        const pend = pendingFor(i, prev.requests);
        if (min != null && pend > 0 && Math.max(0, i.qty - i.allocated - min) < pend) {
          throw Error("Resolve active reservations before raising the minimum.");
        }
        return {
          ...prev,
          items: prev.items.map(x => (x.id === itemId ? { ...x, min, max, demoLimits: false } : x))
        };
      });
    },
    [setStateAndSave]
  );

  const commitMasterItems = useCallback(
    (records: Omit<InventoryItem, "id">[]) => {
      setStateAndSave(prev => {
        let next = Math.max(0, ...prev.items.map(x => Number(x.id.split("-")[1]) || 0)) + 1;
        const added: InventoryItem[] = records.map(r => ({
          ...r,
          id: "SS-" + String(next++).padStart(4, "0"),
          ageDays: 0,
          addedDate: r.addedDate || todayISO(),
          supportingDocs: r.supportingDocs || []
        }));
        return { ...prev, items: [...prev.items, ...added] };
      });
      return records.length;
    },
    [setStateAndSave]
  );

  const commitWorkbookImport = useCallback(
    (preview: ParsedWorkbookPreview, replaceBomIds?: Set<string>) => {
      setStateAndSave(prev => {
        if (preview.kind !== "bom" && (prev.requests.length || prev.ledger.length || prev.intakes.length)) {
          throw Error("Opening stock cannot be replaced after daily stock movements or approvals. Post verified movements instead.");
        }
        if (preview.kind === "bom") {
          const ids = replaceBomIds || new Set<string>();
          return {
            ...prev,
            bom: [...prev.bom.filter(r => !ids.has(r.id)), ...preview.records.map(r => ({ ...r, id: uid("B") }))]
          };
        }
        const locations = new Set(preview.records.map((r: Omit<InventoryItem, "id">) => r.store));
        const filtered = prev.items.filter(
          r =>
            !(
              preview.kind === "stock"
                ? r.sourceType === "Actual stock" && locations.has(r.store)
                : r.sourceType === "Quotation stock (demo)" && r.project === preview.reference
            )
        );
        let next = Math.max(0, ...filtered.map(r => Number(r.id.split("-")[1]) || 0)) + 1;
        const added = preview.records.map((r: Omit<InventoryItem, "id">) => ({
          ...r,
          id: "SS-" + String(next++).padStart(4, "0"),
          addedDate: r.addedDate || todayISO(),
          supportingDocs: r.supportingDocs || []
        }));
        return { ...prev, items: [...filtered, ...added] };
      });
    },
    [setStateAndSave]
  );

  const importNonMovingItems = useCallback(
    (records: Omit<NonMovingStockItem, "id">[], replaceExisting = false) => {
      if (!records.length) throw Error("No rows to import.");
      setStateAndSave(prev => {
        const added: NonMovingStockItem[] = records.map(r => ({ ...r, id: uid("NM") }));
        return {
          ...prev,
          nonMovingItems: replaceExisting ? added : [...prev.nonMovingItems, ...added]
        };
      });
      return records.length;
    },
    [setStateAndSave]
  );

  const deleteNonMovingItem = useCallback(
    (id: string) => {
      setStateAndSave(prev => ({
        ...prev,
        nonMovingItems: prev.nonMovingItems.filter(x => x.id !== id)
      }));
    },
    [setStateAndSave]
  );

  const clearNonMovingItems = useCallback(() => {
    setStateAndSave(prev => ({
      ...prev,
      nonMovingItems: []
    }));
  }, [setStateAndSave]);

  return (
    <InventoryContext.Provider
      value={{
        state,
        hydrated,
        currentUser,
        currentRole,
        forecastHorizon,
        setForecastHorizon,
        brandLogo,
        saveBrandLogo,
        clearBrandLogo,
        toastMessage,
        showToast,
        setStateAndSave,
        resetDemo,
        loginWithCredentials,
        loginAsDemoRole,
        logout,
        createRole,
        deleteRole,
        createUser,
        toggleUserActive,
        createProject,
        updateProjectStatus,
        addProjectItem,
        deleteBomLine,
        sendBomToPurchase,
        recordPurchaseDetails,
        upsertItem,
        applyDemoLimits,
        recordOutboundMovement,
        registerIntake,
        attachIntakeDocs,
        inspectIntake,
        saveBomLine,
        commitBomBatchRecords,
        confirmBomWithStockDeduction,
        createReuseRequests,
        advanceRequest,
        rejectRequest,
        saveEstimate,
        deleteEstimate,
        setPlanLimits,
        commitMasterItems,
        commitWorkbookImport,
        importNonMovingItems,
        deleteNonMovingItem,
        clearNonMovingItems
      }}
    >
      {children}
    </InventoryContext.Provider>
  );
}

export function useInventory() {
  const ctx = useContext(InventoryContext);
  if (!ctx) throw Error("useInventory must be used within InventoryProvider");
  return ctx;
}
