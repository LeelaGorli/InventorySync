export type StockSourceType = "Actual stock" | "Quotation stock (demo)";
export type ItemCondition = "Not inspected" | "Good" | "Review required" | "Damaged";
export type ItemUnit = "pcs" | "m" | "set" | "lot" | "kg" | string;
export type PillColor = "green" | "orange" | "red" | "blue" | "gray";

export interface SupportingDoc {
  id: string;
  name: string;
  mime: string;
  size: number;
  data: string;
  uploadedAt: string;
}

export interface InventoryItem {
  id: string;
  name: string;
  description: string;
  model: string;
  make: string;
  store: string;
  category: string;
  project: string;
  qty: number;
  unit: string;
  min: number | null;
  max: number | null;
  allocated: number;
  price: number;
  rejected: number;
  condition: ItemCondition;
  sourceType: StockSourceType;
  source: string;
  delivery: string;
  demoLimits?: boolean;
  ageDays?: number;
  lastMovedIso?: string;
  addedDate?: string;
  supportingDocs?: SupportingDoc[];
}

export interface BOMLine {
  id: string;
  project: string;
  panel: string;
  group: string;
  name: string;
  description: string;
  model: string;
  make: string;
  qty: number;
  unit: string;
  sourceUnit?: string;
  unitPrice: number | null;
  lineValue: number | null;
  source: string;
  sourceCode?: string;
  focusSapCode?: string;
  sourceSerial?: string;
  pricedBundle?: boolean;
  proposal?: boolean;
}

export interface ProjectRecord {
  id: string;
  code: string;
  name: string;
  client: string;
  owner: string;
  startDate: string;
  targetDate: string;
  status: "Planning" | "Active" | "In Procurement" | "Completed";
  notes?: string;
}

export type DemoRoleKey = "stores" | "sales" | "purchase" | "accountant" | string;

export interface RoleDefinition {
  id: string;
  key: DemoRoleKey;
  name: string;
  description: string;
  permissions: string[];
  isStaticDemo?: boolean;
}

export interface DemoUser {
  id: string;
  name: string;
  email: string;
  password: string;
  roleKey: DemoRoleKey;
  department: string;
  active: boolean;
  isStaticDemo?: boolean;
}

export interface SourceRefreshItem {
  file: string;
  type: string;
  reference: string;
  sheets: string;
  records: number;
  priced: number;
  knownValue: number | null;
  units: Record<string, number>;
}

export type RequestStatus =
  | "Stores review"
  | "Technical review"
  | "Management review"
  | "Approved"
  | "Transferred"
  | "Rejected";

export interface TransferRequest {
  id: string;
  bomId: string;
  itemId: string;
  model: string;
  from: string;
  to: string;
  panel: string;
  qty: number;
  unit: string;
  unitPrice: number;
  avoidancePrice: number | null;
  sourceType: StockSourceType;
  status: RequestStatus;
  date: string;
  storesBy?: string;
  techBy?: string;
  managerBy?: string;
  note?: string;
}

export type QualityDocKind = "test" | "calibration";

export interface QualityDoc {
  id: string;
  kind: QualityDocKind;
  name: string;
  mime: string;
  size: number;
  data: string;
}

export interface IntakeRecord {
  id: string;
  itemId: string;
  model: string;
  store: string;
  unit: string;
  name: string;
  make: string;
  type: "Receipt" | "Return";
  qty: number;
  project: string;
  reference: string;
  receiver: string;
  date: string;
  status: "Pending inspection" | "Reusable" | "Partially reusable" | "Not reusable";
  usable: number;
  rejected: number;
  inspector?: string;
  reason?: string;
  reviewDate?: string;
  movementRef?: string;
  qualityRequirements?: { test: boolean; calibration: boolean };
  qualityDocs?: QualityDoc[];
  qualityVerified?: boolean;
}

export interface ForecastEntry {
  id: string;
  itemId: string;
  model: string;
  store: string;
  unit: string;
  name: string;
  make: string;
  project: string;
  qty: number;
  due: string;
  note: string;
  demo?: boolean;
}

export interface LedgerEvent {
  ref: string;
  itemId: string;
  date: string;
  isoDate?: string;
  type: "Receipt" | "Return" | "Issue" | "Reject" | "Transfer" | "Adjustment";
  model: string;
  from: string;
  to: string;
  qty: number;
  delta: number;
  unit: string;
  value: number;
  avoidance?: number | null;
  note: string;
  sourceType: StockSourceType;
}

export type PurchaseRequestStatus = "Pending Purchase" | "Purchased";

export interface PurchaseRequest {
  id: string;
  bomId: string;
  project: string;
  panel: string;
  name: string;
  model: string;
  make: string;
  unit: string;
  requiredQty: number;
  availableQty: number;
  shortfallQty: number;
  estimatedUnitPrice: number | null;
  estimatedAmount: number | null;
  reason: "Not Available" | "Partial Stock" | "Code missing";
  status: PurchaseRequestStatus;
  requestedDate: string;
  requestedBy: string;
  purchaseDate?: string;
  purchaseAmount?: number;
  vendor?: string;
  poReference?: string;
  notes?: string;
  updatedBy?: string;
}

export interface NonMovingStockItem {
  id: string;
  sNo: string;
  description: string;
  itemCode: string;
  stockOnHand: number;
  price: number;
  nonMovingFrom: string;
  rackGroup: string;
  rack: string;
  openQty: number;
  source?: string;
}

export interface InventoryState {
  items: InventoryItem[];
  bom: BOMLine[];
  projects: ProjectRecord[];
  roles: RoleDefinition[];
  users: DemoUser[];
  currentUserId: string | null;
  proposalDataVersion: number;
  intakes: IntakeRecord[];
  forecasts: ForecastEntry[];
  requests: TransferRequest[];
  purchaseRequests: PurchaseRequest[];
  nonMovingItems: NonMovingStockItem[];
  ledger: LedgerEvent[];
  exampleStockLimitsVersion: number;
}

export interface BOMMatchAlloc {
  item: InventoryItem;
  qty: number;
}

export interface BOMMatchResult {
  b: BOMLine;
  item: InventoryItem | null;
  candidates: InventoryItem[];
  allocs: BOMMatchAlloc[];
  received: number;
  booked: number;
  avail: number;
  purchase: number;
  saving: number;
}

export interface StockPlanResult {
  i: InventoryItem;
  demand: number;
  available: number;
  projected: number;
  planMin: number | null;
  planMax: number | null;
  reorder: number | null;
  excess: number | null;
  label: string;
  projects: string[];
}

export interface ParsedSheet {
  name: string;
  rows: { row: number; cells: (string | number)[] }[];
}

export interface ParsedBOMRecord extends Omit<BOMLine, "id"> {
  rowKey?: string;
}

export interface ParsedWorkbookPreview {
  kind: "bom" | "stock" | "quote";
  reference: string;
  records: any[];
  skipped: number;
  matchedSheets: string[];
  unmatchedSheets?: string[];
  assumedUnits?: number;
  file: string;
}

export interface BatchBOMFileResult {
  file: string;
  preview?: ParsedWorkbookPreview;
  error?: string;
  projectOverride: string;
  panelPrefix: string;
}

export interface MasterImportRow {
  row: number;
  status: "Ready" | "Existing item" | "Duplicate in file" | "Invalid";
  reason: string;
  record: Omit<InventoryItem, "id">;
}
