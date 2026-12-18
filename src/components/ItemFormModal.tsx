"use client";

import React, { useEffect, useState } from "react";
import { Icon } from "@/components/Icons";
import { Modal } from "@/components/Modal";
import { useInventory } from "@/context/InventoryContext";
import { STORES } from "@/data/seedData";
import { dup, todayISO, uid } from "@/lib/format";
import type { InventoryItem, ItemCondition, SupportingDoc } from "@/types/inventory";

interface ItemFormModalProps {
  open: boolean;
  item: InventoryItem | null;
  stockOnly?: boolean;
  onClose: () => void;
}

const MAX_DOC_SIZE = 2 * 1024 * 1024;

function readSupportingFile(file: File): Promise<SupportingDoc> {
  return new Promise((resolve, reject) => {
    if (!file.size || file.size > MAX_DOC_SIZE) {
      return reject(Error(`File "${file.name}" must be non-empty and up to 2 MB.`));
    }
    const reader = new FileReader();
    reader.onerror = () => reject(Error(`Could not read "${file.name}".`));
    reader.onload = () => {
      const result = String(reader.result || "");
      resolve({
        id: uid("DOC"),
        name: file.name,
        mime: file.type || "application/octet-stream",
        size: file.size,
        data: result,
        uploadedAt: todayISO()
      });
    };
    reader.readAsDataURL(file);
  });
}

export function ItemFormModal({ open, item, stockOnly = false, onClose }: ItemFormModalProps) {
  const { state, upsertItem, showToast } = useInventory();
  const editing = !!item;

  const [name, setName] = useState("");
  const [model, setModel] = useState("");
  const [make, setMake] = useState("");
  const [store, setStore] = useState<string>("Siemens Store");
  const [category, setCategory] = useState("Automation");
  const [description, setDescription] = useState("");
  const [project, setProject] = useState("General stock");
  const [condition, setCondition] = useState<ItemCondition>("Not inspected");
  const [unit, setUnit] = useState("pcs");
  const [qty, setQty] = useState("0");
  const [allocated, setAllocated] = useState("0");
  const [min, setMin] = useState("");
  const [max, setMax] = useState("");
  const [price, setPrice] = useState("0");
  const [addedDate, setAddedDate] = useState(todayISO());
  const [supportingDocs, setSupportingDocs] = useState<SupportingDoc[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setError("");
    const base = item || {
      name: "",
      model: "",
      description: "",
      make: "",
      store: "Siemens Store",
      category: "Automation",
      project: "General stock",
      qty: 0,
      unit: "pcs",
      allocated: 0,
      min: null,
      max: null,
      price: 0,
      condition: "Not inspected" as ItemCondition,
      addedDate: todayISO(),
      supportingDocs: []
    };
    setName(base.name);
    setModel(base.model);
    setMake(base.make || "");
    setStore(base.store);
    setCategory(base.category);
    setDescription(base.description);
    setProject(base.project);
    setCondition(base.condition);
    setUnit(base.unit);
    setQty(String(base.qty));
    setAllocated(String(base.allocated));
    setMin(base.min == null ? "" : String(base.min));
    setMax(base.max == null ? "" : String(base.max));
    setPrice(String(base.price));
    setAddedDate(base.addedDate || todayISO());
    setSupportingDocs(Array.isArray(base.supportingDocs) ? base.supportingDocs : []);
  }, [open, item]);

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    setError("");
    try {
      const uploaded: SupportingDoc[] = [];
      for (const f of files) {
        uploaded.push(await readSupportingFile(f));
      }
      setSupportingDocs(prev => [...prev, ...uploaded]);
      e.target.value = "";
    } catch (err: any) {
      setError(err?.message || "Unable to attach supporting document.");
    }
  };

  const downloadDoc = (doc: SupportingDoc) => {
    const a = document.createElement("a");
    a.href = doc.data;
    a.download = doc.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    try {
      const payload: Omit<InventoryItem, "id"> = {
        name: name.trim(),
        model: model.trim(),
        make: make.trim(),
        store,
        category,
        description: description.trim(),
        project: project.trim(),
        condition,
        unit,
        qty: qty === "" ? 0 : Number(qty),
        allocated: allocated === "" ? 0 : Number(allocated),
        min: min === "" ? null : Number(min),
        max: max === "" ? null : Number(max),
        price: price === "" ? 0 : Number(price),
        rejected: item?.rejected ?? 0,
        sourceType: item?.sourceType ?? (store === "Quotation demo stock" ? "Quotation stock (demo)" : "Actual stock"),
        source: item?.source ?? "Manual entry",
        delivery: item?.delivery ?? "",
        addedDate: addedDate || todayISO(),
        supportingDocs
      };
      upsertItem(payload, item?.id, stockOnly);
      onClose();
      showToast(editing ? "Item updated. Stock status recalculated." : "Item created with a unique code.");
    } catch (err: any) {
      setError(err?.message || "Unable to save item.");
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={stockOnly ? "Update stock controls" : editing ? `Item details · ${item?.id}` : "Add item master record"}
    >
      <form onSubmit={handleSubmit}>
        {editing && item && (
          <div className="details">
            <strong>Source specification:</strong> {item.description}
            <div className="inline-note">
              <strong>Source:</strong> {item.source} · {item.sourceType}
              {item.delivery ? ` · Original delivery: ${item.delivery}` : ""}
            </div>
          </div>
        )}
        <p className="subtle">
          On-hand edits are verified physical-count adjustments only. For incoming receipts and site returns, use
          Incoming Goods / Returns and Stores inspection.
        </p>
        {editing && item && dup(item, state.items) && (
          <div className="callout">
            This Item Code has conflicting stock records. Validate model and description before reuse.
          </div>
        )}
        <div className="form-grid">
          {!stockOnly && (
            <>
              <div className="field">
                <label htmlFor="f-name">Item name</label>
                <input id="f-name" required value={name} onChange={e => setName(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="f-model">Item Code / model</label>
                <input id="f-model" required value={model} onChange={e => setModel(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="f-make">Make</label>
                <input id="f-make" value={make} onChange={e => setMake(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="f-store">Store</label>
                <select id="f-store" value={store} onChange={e => setStore(e.target.value)}>
                  {STORES.map(s => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="f-category">Category</label>
                <select id="f-category" value={category} onChange={e => setCategory(e.target.value)}>
                  {["Automation", "C-Class / Electrical", "Other"].map(c => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="f-date">Date</label>
                <input
                  id="f-date"
                  type="date"
                  required
                  value={addedDate}
                  onChange={e => setAddedDate(e.target.value)}
                />
              </div>
              <div className="field full">
                <label htmlFor="f-description">Specification / description</label>
                <textarea
                  id="f-description"
                  required
                  value={description}
                  onChange={e => setDescription(e.target.value)}
                />
              </div>
            </>
          )}
          <div className="field">
            <label htmlFor="f-project">Source project / reference</label>
            <input id="f-project" required value={project} onChange={e => setProject(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="f-condition">Condition</label>
            <select
              id="f-condition"
              value={condition}
              onChange={e => setCondition(e.target.value as ItemCondition)}
            >
              {["Not inspected", "Good", "Review required", "Damaged"].map(c => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="f-unit">Unit</label>
            <select id="f-unit" value={unit} onChange={e => setUnit(e.target.value)}>
              {["pcs", "m"].map(u => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="f-qty">On hand quantity</label>
            <input
              id="f-qty"
              type="number"
              min="0"
              step="any"
              required
              value={qty}
              onChange={e => setQty(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="f-allocated">Allocated quantity</label>
            <input
              id="f-allocated"
              type="number"
              min="0"
              step="any"
              required
              value={allocated}
              onChange={e => setAllocated(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="f-min">Minimum (optional)</label>
            <input
              id="f-min"
              type="number"
              min="0"
              step="any"
              value={min}
              onChange={e => setMin(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="f-max">Maximum (optional)</label>
            <input
              id="f-max"
              type="number"
              min="0"
              step="any"
              value={max}
              onChange={e => setMax(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="f-price">Unit price (₹)</label>
            <input
              id="f-price"
              type="number"
              min="0"
              step="any"
              required
              value={price}
              onChange={e => setPrice(e.target.value)}
            />
          </div>

          {!stockOnly && (
            <div className="field full quality-fields">
              <h3>Supporting documents (multiple files)</h3>
              <p className="subtle">
                Upload datasheets, test reports, invoices, or inspection photos (PDF, JPG, PNG, Excel, Word; up to 2 MB
                each).
              </p>
              <input
                id="f-supporting-docs"
                type="file"
                multiple
                accept=".pdf,.jpg,.jpeg,.png,.doc,.docx,.xlsx,.csv"
                onChange={handleFilesSelected}
              />
              {supportingDocs.length > 0 && (
                <div className="doc-list">
                  {supportingDocs.map(doc => (
                    <div className="doc-row" key={doc.id}>
                      <div className="doc-row-info">
                        <strong>{doc.name}</strong>
                        <small>
                          {Math.ceil(doc.size / 1024)} KB · Added {doc.uploadedAt}
                        </small>
                      </div>
                      <div className="actions">
                        <button
                          type="button"
                          className="btn secondary small"
                          onClick={() => downloadDoc(doc)}
                        >
                          <Icon name="download" /> Download
                        </button>
                        <button
                          type="button"
                          className="btn-icon-danger"
                          onClick={() => setSupportingDocs(prev => prev.filter(d => d.id !== doc.id))}
                        >
                          <Icon name="trash" /> Remove
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
        <div className="form-error" role="alert">
          {error}
        </div>
        <div className="form-actions">
          <button type="button" className="btn secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn">
            Save
          </button>
        </div>
      </form>
    </Modal>
  );
}
