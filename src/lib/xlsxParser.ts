import { MASTER_STORES } from "@/data/seedData";
import { norm, todayISO } from "@/lib/format";
import type {
  InventoryItem,
  MasterImportRow,
  NonMovingStockItem,
  ParsedBOMRecord,
  ParsedSheet,
  ParsedWorkbookPreview
} from "@/types/inventory";

function xmlDoc(str: string): Document {
  const x = new DOMParser().parseFromString(str, "application/xml");
  if (x.getElementsByTagName("parsererror").length) {
    throw Error("Invalid workbook XML.");
  }
  return x;
}

const localTags = (node: Document | Element, name: string): Element[] =>
  Array.from(node.getElementsByTagNameNS("*", name));

function relpath(base: string, target: string): string {
  if (target.startsWith("/")) return target.slice(1);
  const a = base.split("/").slice(0, -1);
  for (const p of target.split("/")) {
    if (p === "..") a.pop();
    else if (p !== ".") a.push(p);
  }
  return a.join("/");
}

export function hdr(v: unknown): string {
  return String(v ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

export function sourceText(v: unknown): string {
  return String(v ?? "")
    .trim()
    .replace(/\s+/g, " ");
}

export function nval(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const x = typeof v === "number" ? v : Number(String(v).replace(/[,₹\s]/g, ""));
  return Number.isFinite(x) ? x : null;
}

export function fileRef(name: string, kind: "bom" | "stock" | "quote"): string {
  const m = name.match(kind === "quote" ? /SAQT\d+[_-]\d+/i : /NXA[-_]?\d{2}[-_]\d+/i);
  return (
    m?.[0].toUpperCase().replace(/_/g, kind === "quote" ? "_" : "-") ||
    name.replace(/\.(xlsx|csv)$/i, "")
  );
}

export async function readXlsx(file: File): Promise<ParsedSheet[]> {
  if (file.size > 20 * 1024 * 1024) throw Error("Please use a workbook below 20 MB.");
  const buf = await file.arrayBuffer();
  const d = new DataView(buf);
  const bytes = new Uint8Array(buf);
  const utf = new TextDecoder("utf-8");

  let e = -1;
  for (let p = buf.byteLength - 22; p >= Math.max(0, buf.byteLength - 65557); p--) {
    if (d.getUint32(p, true) === 0x06054b50) {
      e = p;
      break;
    }
  }
  if (e < 0) throw Error("This is not a supported .xlsx file.");

  const n = d.getUint16(e + 10, true);
  let offset = d.getUint32(e + 16, true);
  const files = new Map<string, { method: number; size: number; usize: number; start: number }>();

  for (let i = 0; i < n; i++) {
    if (d.getUint32(offset, true) !== 0x02014b50) throw Error("Unreadable workbook ZIP.");
    const method = d.getUint16(offset + 10, true);
    const size = d.getUint32(offset + 20, true);
    const usize = d.getUint32(offset + 24, true);
    const nl = d.getUint16(offset + 28, true);
    const xl = d.getUint16(offset + 30, true);
    const cl = d.getUint16(offset + 32, true);
    const start = d.getUint32(offset + 42, true);
    const name = utf.decode(bytes.slice(offset + 46, offset + 46 + nl));
    files.set(name, { method, size, usize, start });
    offset += 46 + nl + xl + cl;
  }

  async function entry(name: string): Promise<string | null> {
    const x = files.get(name);
    if (!x) return null;
    if (x.usize > 30 * 1024 * 1024) throw Error("Workbook sheet is too large for this demo.");
    const p = x.start;
    if (d.getUint32(p, true) !== 0x04034b50) throw Error("Invalid ZIP entry.");
    const start = p + 30 + d.getUint16(p + 26, true) + d.getUint16(p + 28, true);
    const raw = bytes.slice(start, start + x.size);
    if (x.method === 0) return utf.decode(raw);
    if (x.method !== 8) throw Error("Unsupported workbook compression.");
    if (!("DecompressionStream" in window)) {
      throw Error("Use a recent Chrome or Edge browser for Excel import.");
    }
    const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    return utf.decode(await new Response(stream).arrayBuffer());
  }

  const w = await entry("xl/workbook.xml");
  const rels = await entry("xl/_rels/workbook.xml.rels");
  if (!w || !rels) throw Error("Workbook sheets are missing.");

  const map = new Map(
    localTags(xmlDoc(rels), "Relationship").map(r => [
      r.getAttribute("Id") || "",
      relpath("xl/workbook.xml", r.getAttribute("Target") || "")
    ])
  );

  const ss = await entry("xl/sharedStrings.xml");
  const shared = ss
    ? localTags(xmlDoc(ss), "si").map(si =>
        localTags(si, "t")
          .filter(t => (t.parentNode as Element | null)?.localName !== "rPh")
          .map(t => t.textContent || "")
          .join("")
      )
    : [];

  const result: ParsedSheet[] = [];
  for (const sh of localTags(xmlDoc(w), "sheet")) {
    const rid =
      sh.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id") ||
      sh.getAttribute("r:id") ||
      "";
    const path = map.get(rid);
    if (!path) continue;
    const raw = await entry(path);
    if (!raw) continue;

    const rows: ParsedSheet["rows"] = [];
    for (const row of localTags(xmlDoc(raw), "row")) {
      const cells: (string | number)[] = [];
      let fallbackCol = 0;
      for (const cell of localTags(row, "c")) {
        const ref = cell.getAttribute("r") || "";
        const m = ref.match(/^[A-Z]+/i);
        let c = fallbackCol;
        if (m) {
          c = 0;
          for (const k of m[0].toUpperCase()) c = c * 26 + k.charCodeAt(0) - 64;
          c--;
        }
        fallbackCol = c + 1;

        const type = cell.getAttribute("t");
        const v = localTags(cell, "v")[0]?.textContent ?? "";
        let value: string | number;
        if (type === "s") {
          value = shared[Number(v)] ?? "";
        } else if (type === "inlineStr") {
          value = localTags(cell, "t")
            .map(x => x.textContent || "")
            .join("");
        } else if (type === "e") {
          value = "";
        } else if (type === "str") {
          value = v;
        } else if (type === "b") {
          value = v === "1" ? "TRUE" : "FALSE";
        } else {
          value = v !== "" && Number.isFinite(Number(v)) ? Number(v) : v;
        }
        cells[c] = value;
      }
      if (cells.some(v => sourceText(v) !== "")) {
        rows.push({ row: Number(row.getAttribute("r")) || rows.length + 1, cells });
      }
    }
    result.push({ name: sh.getAttribute("name") || "Sheet", rows });
  }
  return result;
}

export function readCSVSheets(text: string, sheetName = "CSV list"): ParsedSheet[] {
  text = text.replace(/^\uFEFF/, "");
  const first = text.split(/\r?\n/).find(x => x.trim()) || "";
  const countSep = (sep: string) => {
    let quoted = false;
    let count = 0;
    for (let i = 0; i < first.length; i++) {
      if (first[i] === '"') {
        if (quoted && first[i + 1] === '"') i++;
        else quoted = !quoted;
      } else if (!quoted && first[i] === sep) {
        count++;
      }
    }
    return count;
  };
  const sep = [",", ";", "\t"].sort((a, b) => countSep(b) - countSep(a))[0];

  const records: ParsedSheet["rows"] = [];
  let row: (string | number)[] = [];
  let cell = "";
  let quoted = false;
  let afterQuote = false;

  function append() {
    row.push(cell);
    cell = "";
    afterQuote = false;
  }
  function appendRow() {
    append();
    records.push({ row: records.length + 1, cells: row });
    row = [];
  }

  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          quoted = false;
          afterQuote = true;
        }
      } else {
        cell += c;
      }
      continue;
    }
    if (c === sep) {
      append();
      continue;
    }
    if (c === "\r" || c === "\n") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      appendRow();
      continue;
    }
    if (c === '"' && !cell && !afterQuote) {
      quoted = true;
      continue;
    }
    if (afterQuote) {
      if (/\s/.test(c)) continue;
      throw Error("Invalid CSV quoting. Check the file and try again.");
    }
    cell += c;
  }

  if (quoted) throw Error("Unclosed quote in CSV file.");
  if (cell || row.length || afterQuote) appendRow();

  return [{ name: sheetName, rows: records.filter(r => r.cells.some(v => sourceText(v))) }];
}

export function masterUnit(raw: unknown): "pcs" | "m" | null {
  const u = hdr(raw);
  if (
    !u ||
    ["pcs", "pc", "piece", "pieces", "nos", "no", "each", "ea", "unit", "units", "number", "numbers"].includes(u)
  ) {
    return "pcs";
  }
  if (["m", "mtr", "mtrs", "meter", "meters", "metre", "metres"].includes(u)) {
    return "m";
  }
  return null;
}

export function bomUnit(raw: unknown): string | null {
  if (!sourceText(raw)) return null;
  const u = hdr(raw);
  const base = masterUnit(raw);
  if (base) return base;
  if (["kg", "kgs", "kilogram", "kilograms"].includes(u)) return "kg";
  if (["set", "sets"].includes(u)) return "set";
  if (["lot", "lots"].includes(u)) return "lot";
  if (["pair", "pairs"].includes(u)) return "pair";
  if (["box", "boxes"].includes(u)) return "box";
  if (["roll", "rolls"].includes(u)) return "roll";
  if (["pkt", "pkts", "packet", "packets"].includes(u)) return "pkt";
  if (["ltr", "ltrs", "liter", "liters", "litre", "litres", "l"].includes(u)) return "ltr";
  if (["ft", "feet", "foot"].includes(u)) return "ft";
  return sourceText(raw).toLowerCase();
}

function parseProposalBOM(
  sheets: ParsedSheet[],
  file: { name: string },
  reference: string
): ParsedWorkbookPreview | null {
  const records: ParsedBOMRecord[] = [];
  const matchedSheets: string[] = [];
  let skipped = 0;

  for (const sheet of sheets) {
    const h = sheet.rows.find(
      r =>
        r.cells.some(v => hdr(v).includes("focussapcode")) &&
        r.cells.some(v => hdr(v) === "description") &&
        r.cells.some(v => hdr(v) === "uom") &&
        r.cells.some(v => hdr(v).startsWith("qty"))
    );
    if (!h) continue;

    const hs = h.cells.map(hdr);
    const sap = hs.findIndex(x => x && x.includes("focussapcode"));
    const des = hs.indexOf("description");
    const qty = hs.findIndex(x => x && x.startsWith("qty"));
    const uom = hs.indexOf("uom");
    const make = hs.indexOf("make");
    const serial = hs.findIndex(x => ["sno", "srno", "serialno"].includes(x));
    const sourceCol = sap - 1;

    let panel = sheet.name.trim();
    let count = 0;

    for (const row of sheet.rows.filter(r => r.row > h.row)) {
      const c = row.cells;
      const desc = sourceText(c[des]);
      const q = nval(c[qty]);
      const rawUnit = sourceText(c[uom]);
      const u = hdr(rawUnit);

      if (!desc || q == null || q <= 0) {
        const heading = sourceText(c[sap]) || desc;
        if (
          heading &&
          !/\b(total|grand total)\b/i.test(heading) &&
          !sourceText(c[serial]) &&
          !sourceText(c[uom])
        ) {
          panel = heading.replace(/errection/i, "Erection");
        }
        continue;
      }

      if (/\bservice\s*charges?\b|\btotal\b/i.test(desc)) {
        skipped++;
        continue;
      }

      const unit =
        masterUnit(rawUnit) ||
        (["kg", "kgs"].includes(u) ? "kg" : u === "set" ? "set" : u === "lot" ? "lot" : bomUnit(rawUnit));
      if (!unit) {
        skipped++;
        continue;
      }

      records.push({
        project: reference,
        panel,
        group: panel,
        name: desc,
        description: desc,
        model: "",
        make: make >= 0 ? sourceText(c[make]) : "",
        qty: q,
        unit,
        sourceUnit: rawUnit,
        unitPrice: null,
        lineValue: null,
        source: file.name + " · " + sheet.name + " · Row " + row.row,
        sourceCode: sourceCol >= 0 ? sourceText(c[sourceCol]) : "",
        focusSapCode: sourceText(c[sap]),
        sourceSerial: serial >= 0 ? sourceText(c[serial]) : "",
        pricedBundle: false,
        proposal: true
      });
      count++;
    }

    if (count) matchedSheets.push(sheet.name);
  }

  return records.length
    ? { kind: "bom", reference, records, skipped, matchedSheets, file: file.name }
    : null;
}

export function standardBOMColumns(row: { cells: (string | number)[] }) {
  const hs = row.cells.map(hdr);
  const ix = (fn: (x: string) => boolean) => hs.findIndex(x => !!x && fn(x));
  const one = (...a: string[]) => ix(x => a.includes(x));
  return {
    description: one(
      "description",
      "desc",
      "itemdescription",
      "materialdescription",
      "itemname",
      "materialname",
      "partdescription",
      "partname",
      "item",
      "material",
      "productname",
      "particulars",
      "component",
      "materialdesc",
      "itemdesc",
      "nomenclature"
    ),
    model: ix(
      x =>
        x.includes("mlfb") ||
        x.includes("modelno") ||
        [
          "model",
          "modelnumber",
          "itemcode",
          "itemcodesku",
          "itemcodemodel",
          "sku",
          "partno",
          "partnumber",
          "partcode",
          "manufacturerpartnumber",
          "mfrpartno",
          "materialcode",
          "materialnumber",
          "productcode",
          "catalogno",
          "cataloguenumber",
          "catno",
          "orderno",
          "ordercode",
          "itemno"
        ].includes(x)
    ),
    qty: ix(
      x =>
        x.startsWith("qty") ||
        x.startsWith("quantity") ||
        [
          "reqqty",
          "requiredqty",
          "requiredquantity",
          "bomqty",
          "bomquantity",
          "requirementqty",
          "required",
          "totalqty",
          "orderqty"
        ].includes(x) ||
        ((x.includes("qty") || x.includes("quantity")) &&
          !x.includes("price") &&
          !x.includes("rate") &&
          !x.includes("value") &&
          !x.includes("amount"))
    ),
    price: one(
      "price",
      "unitprice",
      "unitpriceinr",
      "unitrate",
      "unitrateinr",
      "rate",
      "rateinr",
      "basicrate",
      "purchaseprice",
      "purchaserate",
      "costperunit",
      "unitcost",
      "unitcostinr"
    ),
    amount: ix(
      x =>
        [
          "amount",
          "totalamount",
          "totalprice",
          "totalvalue",
          "linevalue",
          "lineamount",
          "totalpriceinr",
          "totalnexsysprice",
          "totalnexsyspriceinr",
          "totalcost",
          "netamount"
        ].includes(x) ||
        (x.startsWith("total") &&
          (x.includes("price") || x.includes("amount") || x.includes("value")))
    ),
    unit: one("uom", "unit", "units", "unitofmeasure", "unitofmeasurement"),
    make: one("make", "brand", "manufacturer", "vendor", "oem"),
    project: one("project", "projectno", "projectnumber", "projectreference", "projectcode", "jobno", "jobnumber"),
    panel: one("panel", "panelno", "panelname", "paneljob", "section", "assembly", "category"),
    serial: one("sno", "srno", "serialno", "serialnumber", "slno"),
    sap: ix(x => x.includes("focussapcode") || x === "sapcode" || x === "focuscode" || x === "sapno"),
    source: one("sourcecode", "referencecode", "refcode")
  };
}

export function parseBatchBOM(
  sheets: ParsedSheet[],
  file: { name: string },
  reference: string
): ParsedWorkbookPreview {
  const records: ParsedBOMRecord[] = [];
  const matchedSheets: string[] = [];
  const unmatchedSheets: string[] = [];
  let skipped = 0;
  let assumedUnits = 0;

  for (const sheet of sheets) {
    const hasVerifiedCodeHeader = sheet.rows.slice(0, 40).some(r => {
      const c = standardBOMColumns(r);
      return c.description >= 0 && c.qty >= 0 && c.model >= 0;
    });

    const proposal = hasVerifiedCodeHeader ? null : parseProposalBOM([sheet], file, reference);
    if (proposal) {
      records.push(...proposal.records);
      skipped += proposal.skipped;
      matchedSheets.push(sheet.name);
      continue;
    }

    const h = sheet.rows.slice(0, 40).find(r => {
      const c = standardBOMColumns(r);
      return c.description >= 0 && c.qty >= 0;
    });

    if (!h) {
      unmatchedSheets.push(sheet.name);
      continue;
    }

    const ix = standardBOMColumns(h);
    let count = 0;
    let group = "";
    const get = (c: (string | number)[], key: keyof typeof ix) => (ix[key] >= 0 ? c[ix[key]] : "");

    for (const row of sheet.rows.filter(r => r.row > h.row)) {
      const c = row.cells;
      const d = sourceText(get(c, "description"));
      const code = sourceText(get(c, "model"));
      const q = nval(get(c, "qty"));
      const serial = sourceText(get(c, "serial"));

      if (!d && serial && nval(serial) == null) {
        group = serial;
        continue;
      }
      if (!d) continue;
      if (
        /^(?:grand\s+)?total(?:\s+(?:amount|value|price|cost))?$/i.test(d) ||
        /\bservice\s*charges?\b/i.test(d)
      ) {
        continue;
      }
      if (q == null || q <= 0) {
        skipped++;
        continue;
      }

      const rawUnit = sourceText(get(c, "unit"));
      const unit = rawUnit
        ? bomUnit(rawUnit)
        : /sold by the (meter|metre)|qty\s*\(m\)/i.test(d + " " + sourceText(h.cells[ix.qty]))
          ? "m"
          : "pcs";

      if (!rawUnit) assumedUnits++;
      if (!unit || (unit === "pcs" && !Number.isInteger(q))) {
        skipped++;
        continue;
      }

      const rawRate = get(c, "price");
      const rawAmount = get(c, "amount");
      const rate = sourceText(rawRate) ? nval(rawRate) : null;
      const amount = sourceText(rawAmount) ? nval(rawAmount) : null;

      if (
        (rate != null && rate < 0) ||
        (amount != null && amount < 0) ||
        (sourceText(rawRate) && rate == null) ||
        (sourceText(rawAmount) && amount == null)
      ) {
        skipped++;
        continue;
      }

      const project = sourceText(get(c, "project")) || reference;
      let panel = sourceText(get(c, "panel")) || sheet.name.trim() || "BOM";
      if (/\.csv$/i.test(file.name) && (panel === "CSV item list" || panel === "CSV list")) {
        panel = "BOM";
      }

      const unitPrice = rate ?? (amount != null ? amount / q : null);
      const lineValue = amount ?? (unitPrice != null ? unitPrice * q : null);

      records.push({
        project,
        panel,
        group,
        name: d.split(",")[0].slice(0, 110),
        description: d,
        model: code,
        make: sourceText(get(c, "make")),
        qty: q,
        unit,
        sourceUnit: rawUnit,
        unitPrice,
        lineValue,
        source: file.name + " · " + sheet.name + " · Row " + row.row,
        sourceCode: sourceText(get(c, "source")),
        focusSapCode: sourceText(get(c, "sap")),
        sourceSerial: serial,
        pricedBundle: false
      });
      count++;
    }

    if (count) matchedSheets.push(sheet.name);
    else unmatchedSheets.push(sheet.name);
  }

  if (!records.length) {
    throw Error(
      "No valid BOM material rows. Use the template with Description and Required Qty, and preferably Item Code and Unit."
    );
  }

  return {
    kind: "bom",
    reference,
    records,
    skipped,
    matchedSheets,
    unmatchedSheets,
    assumedUnits,
    file: file.name
  };
}

export function parseWorkbook(
  sheets: ParsedSheet[],
  file: { name: string },
  kind: "bom" | "stock" | "quote",
  reference: string,
  defaultStore: string
): ParsedWorkbookPreview {
  if (kind === "bom") return parseBatchBOM(sheets, file, reference);
  const records: Omit<InventoryItem, "id">[] = [];
  const matchedSheets: string[] = [];
  let skipped = 0;

  for (const sheet of sheets) {
    const h = sheet.rows.find(
      r =>
        r.cells.some(v => hdr(v) === "description") &&
        r.cells.some(v => hdr(v).includes("mlfb") || hdr(v).includes("modelno")) &&
        r.cells.some(v => hdr(v).startsWith("qty"))
    );
    if (!h) continue;

    const hs = h.cells.map(hdr);
    const index = (test: (v: string) => boolean) => hs.findIndex(test);
    const desc = index(v => v === "description");
    const model = index(v => !!v && (v.includes("mlfb") || v.includes("modelno")));
    const qty = index(v => !!v && v.startsWith("qty"));
    const price = index(v => v === "price" || v === "unitprice" || v === "unitpriceinr");
    const make = index(v => v === "make");
    const serial = index(v => v === "sno" || v === "srno");
    const delivery = index(v => v === "stock" || v === "deliveryperiod");
    if (price < 0) continue;

    const loc =
      kind === "quote"
        ? "Quotation demo stock"
        : /work|warehouse/i.test(sheet.name)
          ? "Workshop Warehouse"
          : /siemen/i.test(sheet.name)
            ? "Siemens Store"
            : defaultStore;

    let count = 0;
    for (const row of sheet.rows.filter(r => r.row > h.row)) {
      const c = row.cells;
      const d = sourceText(c[desc]);
      const m = sourceText(c[model]);
      const q = nval(c[qty]);
      const rate = price >= 0 ? nval(c[price]) : null;

      if (!d && serial >= 0 && sourceText(c[serial]) && nval(c[serial]) == null) continue;
      if (!d || q == null || q < 0) {
        if (d && m) skipped++;
        continue;
      }
      if (serial >= 0 && nval(c[serial]) == null) {
        skipped++;
        continue;
      }
      if (!m || rate == null || rate < 0) {
        skipped++;
        continue;
      }

      const src = file.name + " · " + sheet.name + " · Row " + row.row;
      const unit = /cable.*sold by the (meter|metre)|sold by the (meter|metre)/i.test(d) ? "m" : "pcs";
      const short = d.split(",")[0].slice(0, 78);

      records.push({
        name: short,
        description: d,
        model: m,
        make: make >= 0 ? sourceText(c[make]) : "",
        store: loc,
        category: loc === "Workshop Warehouse" ? "C-Class / Electrical" : "Automation",
        project: kind === "quote" ? reference : "General stock",
        qty: q,
        unit,
        allocated: 0,
        min: null,
        max: null,
        price: rate,
        rejected: 0,
        condition: norm(m) === "6ES71936BP000BA0" && /digital input/i.test(d) ? "Review required" : "Not inspected",
        sourceType: kind === "quote" ? "Quotation stock (demo)" : "Actual stock",
        source: src,
        delivery: delivery >= 0 ? sourceText(c[delivery]) : "",
        ageDays: 0,
        addedDate: todayISO(),
        supportingDocs: []
      });
      count++;
    }
    if (count) matchedSheets.push(sheet.name);
  }

  if (!records.length) {
    throw Error(
      "No usable material records found. Check workbook headers (Description, Item Code, Qty, Price or Unit Price; or Description, Focus/SAP code, UOM, Qty for proposal BOMs)."
    );
  }

  return { kind, reference, records, skipped, matchedSheets, file: file.name };
}

export const ITEM_IMPORT_FIELDS: readonly [string, string, string[]][] = [
  ["name", "Item name *", ["itemname", "item", "name", "materialname", "productname", "description", "materialdescription"]],
  [
    "model",
    "Item Code / SKU / model *",
    [
      "mlfb",
      "mlfbno",
      "mlfbnumber",
      "mlfbmodel",
      "mlfbsku",
      "itemcodesku",
      "itemcodemodel",
      "mlfbmodelno",
      "model",
      "modelno",
      "modelnumber",
      "partnumber",
      "partno",
      "sku",
      "itemcode",
      "code",
      "materialcode",
      "productcode"
    ]
  ],
  ["description", "Specification / description", ["specification", "description", "materialdescription", "itemdescription", "purchasedescription", "salesdescription"]],
  ["make", "Make / brand", ["make", "brand", "manufacturer"]],
  ["store", "Physical store", ["store", "warehouse", "location", "stocklocation"]],
  ["unit", "Unit", ["unit", "uom", "unitofmeasure", "units"]],
  ["price", "Purchase rate (₹)", ["unitpriceinr", "unitprice", "purchaserate", "purchaseprice", "purchasepriceinr", "costprice", "cost", "rate", "price", "unitcost"]],
  ["min", "Minimum stock", ["min", "minstock", "minimum", "minimumstock", "reorderlevel"]],
  ["max", "Maximum stock", ["max", "maxstock", "maximum", "maximumstock"]],
  ["date", "Item Date", ["date", "addeddate", "entrydate", "stockdate", "createddate", "grndate", "receiptdate"]]
];

function parseDateValue(raw: unknown, fallback: string): string {
  if (raw === null || raw === undefined || raw === "") return fallback;
  if (typeof raw === "number" && raw > 20000 && raw < 90000) {
    const utc = new Date(Math.round((raw - 25569) * 86400 * 1000));
    if (!Number.isNaN(utc.getTime())) return utc.toISOString().slice(0, 10);
  }
  const s = sourceText(raw);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const dmy = s.match(/^(\d{1,2})[/\-](\d{1,2})[/\-](\d{4})$/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
  }
  const dt = new Date(s);
  if (!Number.isNaN(dt.getTime())) return dt.toISOString().slice(0, 10);
  return fallback;
}

export function masterHeader(sheet: ParsedSheet): number {
  const candidates = sheet.rows.slice(0, 25);
  let best = candidates[0];
  let score = -1;
  for (const r of candidates) {
    const hs = r.cells.map(hdr);
    const n = ITEM_IMPORT_FIELDS.filter(([, , aliases]) => hs.some(h => aliases.includes(h))).length;
    if (n > score) {
      best = r;
      score = n;
    }
  }
  return best?.row ?? 1;
}

export function autoItemMap(header: { cells: (string | number)[] }): Record<string, number> {
  const hs = header.cells.map(hdr);
  return Object.fromEntries(
    ITEM_IMPORT_FIELDS.map(([key, , aliases]) => {
      const hits = aliases.map(a => hs.indexOf(a)).filter(i => i >= 0);
      return [key, hits[0] ?? -1];
    })
  );
}

function masterLocation(raw: string, defaultStore: string): string | null {
  if (!raw) return defaultStore;
  return MASTER_STORES.find(s => hdr(s) === hdr(raw)) || null;
}

export function analyzeMasterRows(
  sheet: ParsedSheet,
  headerRow: number,
  mapping: Record<string, number>,
  defaultStore: string,
  filename: string,
  existing: InventoryItem[],
  defaultDate: string = todayISO()
): MasterImportRow[] {
  if (mapping.name < 0 || mapping.model < 0 || mapping.name === mapping.model) {
    throw Error("Map item name and Item Code / SKU to two different source columns.");
  }
  if (!(MASTER_STORES as readonly string[]).includes(defaultStore)) {
    throw Error("Choose a physical store.");
  }
  const existingKeys = new Set(existing.map(i => norm(i.model) + "|" + i.store));
  const seen = new Set<string>();
  const result: MasterImportRow[] = [];

  for (const r of sheet.rows.filter(row => row.row > headerRow)) {
    if (!r.cells.some(v => sourceText(v))) continue;
    const get = (k: string) => (mapping[k] >= 0 ? sourceText(r.cells[mapping[k]]) : "");
    const name = get("name");
    const model = get("model");
    const loc = masterLocation(get("store"), defaultStore);
    const unit = masterUnit(get("unit"));
    const priceText = get("price");
    const minText = get("min");
    const maxText = get("max");
    const rawDateCell = mapping.date >= 0 ? r.cells[mapping.date] : "";
    const addedDate = parseDateValue(rawDateCell, defaultDate);
    const price = priceText ? nval(priceText) : 0;
    const min = minText ? nval(minText) : null;
    const max = maxText ? nval(maxText) : null;

    const errors: string[] = [];
    if (!name) errors.push("Missing item name");
    if (!model) errors.push("Missing Item Code / SKU");
    if (!loc) errors.push("Unknown physical store");
    if (!unit) errors.push("Unsupported unit (use pcs or m)");
    if (price === null || price < 0) errors.push("Invalid purchase rate");
    if (minText && (min === null || min < 0)) errors.push("Invalid minimum");
    if (maxText && (max === null || max < 0)) errors.push("Invalid maximum");
    if (min != null && max != null && min > max) errors.push("Minimum exceeds maximum");
    if (unit === "pcs" && ((min != null && !Number.isInteger(min)) || (max != null && !Number.isInteger(max)))) {
      errors.push("Piece limits must be whole numbers");
    }

    const key = norm(model) + "|" + loc;
    const rowStatus: MasterImportRow["status"] = errors.length
      ? "Invalid"
      : existingKeys.has(key)
        ? "Existing item"
        : seen.has(key)
          ? "Duplicate in file"
          : "Ready";
    if (rowStatus === "Ready") seen.add(key);

    const record: Omit<InventoryItem, "id"> = {
      name,
      model,
      description: get("description") || name,
      make: get("make"),
      store: loc || defaultStore,
      category: loc === "Workshop Warehouse" ? "C-Class / Electrical" : "Automation",
      project: "General stock",
      qty: 0,
      allocated: 0,
      min,
      max,
      price: price ?? 0,
      unit: unit || "pcs",
      rejected: 0,
      condition: "Not inspected",
      sourceType: "Actual stock",
      source: filename + " · " + sheet.name + " · Row " + r.row,
      delivery: "",
      ageDays: 0,
      addedDate,
      supportingDocs: []
    };

    result.push({
      row: r.row,
      status: rowStatus,
      reason:
        errors.join("; ") ||
        (rowStatus === "Existing item"
          ? "Matching Item Code / SKU already exists in this store"
          : rowStatus === "Duplicate in file"
            ? "Repeated Item Code / SKU in this file and store"
            : "New item, zero opening stock"),
      record
    });
  }
  return result;
}

export interface NonMovingParseResult {
  sheetName: string;
  records: Omit<NonMovingStockItem, "id">[];
  skipped: number;
}

export function parseNonMovingStock(sheets: ParsedSheet[], filename: string): NonMovingParseResult {
  if (!sheets.length) throw Error("No readable sheets found in the uploaded file.");

  const matchSheet = (sheet: ParsedSheet) => {
    const candidates = sheet.rows.slice(0, 25);
    let bestRow = candidates[0];
    let bestScore = -1;
    for (const r of candidates) {
      const hs = r.cells.map(hdr);
      let score = 0;
      if (hs.some(h => ["sno", "srno", "serialno", "slno"].includes(h))) score++;
      if (hs.some(h => ["description", "itemdescription", "materialdescription", "itemname", "item"].includes(h))) score += 2;
      if (hs.some(h => ["itemcodemlfb", "itemcode", "mlfb", "model", "partnumber", "sku"].includes(h))) score += 2;
      if (hs.some(h => ["stockonhand", "onhand", "qty", "quantity", "stock"].includes(h))) score++;
      if (hs.some(h => ["price", "rate", "unitprice", "value", "amount"].includes(h))) score++;
      if (hs.some(h => ["nonmovingfrom", "nonmoving", "nonmovingdate", "ageingfrom", "agingfrom", "deadlockfrom"].includes(h))) score += 2;
      if (hs.some(h => h === "rack" || h === "rackno" || h === "racklocation" || h === "bin")) score++;
      if (hs.some(h => ["openqty", "openquantity", "availableqty"].includes(h))) score++;
      if (score > bestScore) {
        bestScore = score;
        bestRow = r;
      }
    }
    return { bestRow, bestScore };
  };

  let chosenSheet = sheets[0];
  let chosenHeader = matchSheet(sheets[0]);
  for (const s of sheets.slice(1)) {
    const m = matchSheet(s);
    if (m.bestScore > chosenHeader.bestScore) {
      chosenSheet = s;
      chosenHeader = m;
    }
  }

  if (!chosenHeader.bestRow || chosenHeader.bestScore < 2) {
    throw Error(
      "Could not detect required headers. Expected: S.no, Description, Item Code/MLFB, Stock On Hand, Price, Non-moving from, RACK, Rack, Open Qty."
    );
  }

  const headerCells = chosenHeader.bestRow.cells;
  const headerKeys = headerCells.map(hdr);
  const findIdx = (aliases: string[]) => headerKeys.findIndex(h => aliases.includes(h));

  const sNoIdx = findIdx(["sno", "srno", "serialno", "slno", "serialnumber"]);
  const descIdx = findIdx(["description", "itemdescription", "materialdescription", "itemname", "name", "item"]);
  const codeIdx = findIdx(["itemcodemlfb", "itemcodemlfbno", "mlfb", "itemcode", "model", "partnumber", "sku", "code"]);
  const stockIdx = findIdx(["stockonhand", "onhand", "stockqty", "stock", "qty", "quantity"]);
  const priceIdx = findIdx(["price", "rate", "unitprice", "unitrate", "cost", "amount", "value"]);
  const nonMovingIdx = findIdx([
    "nonmovingfrom",
    "nonmovingdate",
    "nonmoving",
    "deadlockfrom",
    "ageingfrom",
    "agingfrom",
    "lastmoved",
    "date"
  ]);
  const openQtyIdx = findIdx(["openqty", "openquantity", "availableqty", "balanceqty", "freeqty"]);

  // Preserve both RACK and Rack columns separately (exact match order)
  const rackIndexes: number[] = [];
  headerKeys.forEach((h, idx) => {
    if (h === "rack" || h === "rackno" || h === "racklocation" || h === "rackid" || h === "bin") {
      rackIndexes.push(idx);
    }
  });
  const rackGroupIdx = rackIndexes[0] ?? -1;
  const rackIdx = rackIndexes[1] ?? -1;

  if (descIdx < 0 && codeIdx < 0) {
    throw Error("Header row must include at least Description or Item Code/MLFB.");
  }

  const dataRows = chosenSheet.rows.filter(r => r.row > chosenHeader.bestRow.row);
  const records: Omit<NonMovingStockItem, "id">[] = [];
  let skipped = 0;

  for (const r of dataRows) {
    const c = r.cells;
    const description = descIdx >= 0 ? sourceText(c[descIdx]) : "";
    const itemCode = codeIdx >= 0 ? sourceText(c[codeIdx]) : "";
    if (!description && !itemCode) {
      skipped++;
      continue;
    }

    const rawNonMoving = nonMovingIdx >= 0 ? c[nonMovingIdx] : "";
    let nonMovingFrom = "";
    if (rawNonMoving !== undefined && rawNonMoving !== null && rawNonMoving !== "") {
      if (typeof rawNonMoving === "number" && rawNonMoving > 20000 && rawNonMoving < 90000) {
        nonMovingFrom = parseDateValue(rawNonMoving, String(rawNonMoving));
      } else {
        nonMovingFrom = sourceText(rawNonMoving);
      }
    }

    records.push({
      sNo: sNoIdx >= 0 && sourceText(c[sNoIdx]) ? sourceText(c[sNoIdx]) : String(records.length + 1),
      description,
      itemCode,
      stockOnHand: stockIdx >= 0 ? nval(c[stockIdx]) ?? 0 : 0,
      price: priceIdx >= 0 ? nval(c[priceIdx]) ?? 0 : 0,
      nonMovingFrom,
      rackGroup: rackGroupIdx >= 0 ? sourceText(c[rackGroupIdx]) : "",
      rack: rackIdx >= 0 ? sourceText(c[rackIdx]) : "",
      openQty: openQtyIdx >= 0 ? nval(c[openQtyIdx]) ?? 0 : 0,
      source: `${filename} · ${chosenSheet.name} · Row ${r.row}`
    });
  }

  if (!records.length) {
    throw Error("No valid data rows found in the uploaded file.");
  }

  return {
    sheetName: chosenSheet.name,
    records,
    skipped
  };
}
