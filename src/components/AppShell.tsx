"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Icon, type IconName } from "@/components/Icons";
import { Modal } from "@/components/Modal";
import { useInventory } from "@/context/InventoryContext";

interface NavItem {
  href: string;
  label: string;
  icon: IconName;
  section?: string;
}

const NAV_ITEMS: NavItem[] = [
  { href: "/", label: "Overview", icon: "grid", section: "Manage inventory" },
  { href: "/item-master", label: "Item Master", icon: "box" },
  { href: "/stock-control", label: "Stock Control", icon: "layers" },
  { href: "/non-moving-stock", label: "Non-Moving Stock", icon: "clock" },
  { href: "/stores-operations", label: "Stores Operations", icon: "transfer" },
  { href: "/projects", label: "Projects", icon: "folder" },
  { href: "/bom-matching", label: "BOM Matching", icon: "file" },
  { href: "/purchase-requests", label: "Purchase Requests", icon: "cart" },
  // { href: "/approvals-transfers", label: "Approvals & Transfers", icon: "transfer" },
  { href: "/reports", label: "Reports", icon: "chart" },
  { href: "/import-items", label: "Import Items", icon: "download", section: "Resources" },
  { href: "/excel-import", label: "Excel Import", icon: "file" },
  { href: "/users-roles", label: "Users & Roles", icon: "users", section: "Access & Demo Auth" },
  { href: "/login", label: "Demo Login", icon: "login" },
  // { href: "/implementation-plan", label: "Implementation Plan", icon: "flag" }
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || "/";
  const router = useRouter();
  const {
    state,
    currentUser,
    currentRole,
    logout,
    brandLogo,
    saveBrandLogo,
    clearBrandLogo,
    resetDemo,
    toastMessage,
    showToast
  } = useInventory();

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [logoModalOpen, setLogoModalOpen] = useState(false);
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [logoMsg, setLogoMsg] = useState("");
  const [logoFile, setLogoFile] = useState<File | null>(null);

  const pendingCount = state.requests.filter(r =>
    ["Stores review", "Technical review", "Management review", "Approved"].includes(r.status)
  ).length;
  const pendingPurchaseCount = state.purchaseRequests.filter(
    pr => pr.status === "Pending Purchase"
  ).length;
  const nonMovingCount = state.nonMovingItems.length;

  const currentNav = NAV_ITEMS.find(n => n.href === pathname) || NAV_ITEMS[0];

  const userInitials = currentUser
    ? currentUser.name
        .split(" ")
        .map(w => w[0])
        .slice(0, 2)
        .join("")
        .toUpperCase()
    : "GU";

  const handleSaveLogo = () => {
    if (!logoFile) {
      setLogoMsg("Choose a logo image first.");
      return;
    }
    if (!["image/png", "image/jpeg", "image/webp"].includes(logoFile.type) || logoFile.size > 1024 * 1024) {
      setLogoMsg("Use a PNG, JPG or WebP image no larger than 1 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => setLogoMsg("Unable to read image.");
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => setLogoMsg("The selected file is not a readable image.");
      img.onload = () => {
        try {
          saveBrandLogo(String(reader.result));
          setLogoModalOpen(false);
          setLogoMsg("");
          setLogoFile(null);
          showToast("Company logo updated in this browser.");
        } catch (err: any) {
          setLogoMsg(err?.message || "Not enough browser storage to save this logo.");
        }
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(logoFile);
  };

  return (
    <div className="app">
      <aside className={`sidebar${sidebarOpen ? " open" : ""}`}>
        <div className="brand">
          <div className={`brand-mark${brandLogo ? " custom-logo" : ""}`}>
            {brandLogo ? (
              <img alt="Custom company logo" src={brandLogo} />
            ) : (
              <svg viewBox="0 0 40 40" fill="none">
                <path
                  d="M8 12 20 5l12 7v15l-12 7-12-7z"
                  stroke="currentColor"
                  strokeWidth="2.3"
                  strokeLinejoin="round"
                />
                <path
                  d="m8 12 12 7 12-7M20 19v15M13 15l12-7"
                  stroke="currentColor"
                  strokeWidth="2.3"
                  strokeLinejoin="round"
                />
              </svg>
            )}
          </div>
          <div>
            <strong>
              Inventory<span>Sync</span>
            </strong>
            <small>SMART INVENTORY</small>
          </div>
        </div>

        <div className="workspace">
          <span className="workspace-icon">
            <Icon name="factory" />
          </span>
          <div>
            <strong>Smart Inventory</strong>
            <small>{currentRole ? `${currentRole.name} workspace` : "Guest demo"}</small>
          </div>
        </div>

        <nav>
          {NAV_ITEMS.map(item => {
            const active = pathname === item.href;
            return (
              <React.Fragment key={item.href}>
                {item.section && <div className="nav-label">{item.section}</div>}
                <Link
                  href={item.href}
                  className={`nav-btn${active ? " active" : ""}`}
                  aria-current={active ? "page" : undefined}
                  onClick={() => setSidebarOpen(false)}
                >
                  <Icon name={item.icon} />
                  {item.label}
                  {item.href === "/approvals-transfers" && pendingCount > 0 && (
                    <span className="nav-count">{pendingCount}</span>
                  )}
                  {item.href === "/purchase-requests" && pendingPurchaseCount > 0 && (
                    <span className="nav-count">{pendingPurchaseCount}</span>
                  )}
                  {item.href === "/non-moving-stock" && nonMovingCount > 0 && (
                    <span className="nav-count">{nonMovingCount}</span>
                  )}
                </Link>
              </React.Fragment>
            );
          })}
        </nav>

        <div className="sidebar-bottom">
          <div className="demo-info">
            <span className="dot" /> {currentUser ? currentUser.name : "Not signed in"}
            <small>{currentRole ? `Role: ${currentRole.name}` : "Sign in via Demo Login"}</small>
          </div>
          <button
            type="button"
            className="reset"
            onClick={() => {
              setLogoMsg("");
              setLogoModalOpen(true);
            }}
          >
            <Icon name="image" /> Upload logo
          </button>
          <button type="button" className="reset" onClick={() => setResetModalOpen(true)}>
            <Icon name="refresh" /> Reset sample data
          </button>
        </div>
      </aside>

      <div className="main-wrap">
        <header className="topbar">
          <div className="top-left">
            <button
              type="button"
              className="icon-btn menu-toggle"
              aria-label="Open navigation"
              onClick={() => setSidebarOpen(s => !s)}
            >
              <Icon name="menu" />
            </button>
            <div className="breadcrumbs">
              <span>InventorySync</span>
              <span className="chevron">/</span>
              <strong>{currentNav.label}</strong>
            </div>
          </div>
          <div className="top-actions">
            <button
              type="button"
              className="icon-btn notification"
              aria-label="View stock alerts"
              onClick={() => router.push("/stock-control?filter=Low+stock")}
            >
              <Icon name="bell" />
            </button>
            <div className="profile">
              <span className="avatar">{userInitials}</span>
              <div>
                <b>{currentUser ? currentUser.name : "Guest User"}</b>
                <small>{currentRole ? `${currentRole.name} Role` : "Demo workspace"}</small>
              </div>
            </div>
            {currentUser ? (
              <>
                <Link href="/login" className="btn secondary small">
                  Switch role
                </Link>
                <button
                  type="button"
                  className="btn secondary small"
                  onClick={() => {
                    logout();
                    showToast("Signed out of demo account.");
                    router.push("/login");
                  }}
                >
                  Logout
                </button>
              </>
            ) : (
              <Link href="/login" className="btn small">
                <Icon name="login" /> Login
              </Link>
            )}
          </div>
        </header>

        <main tabIndex={-1}>{children}</main>

        <footer>
          <span>InventorySync</span>
          <span>Standardise. Control. Reuse first. Purchase next.</span>
        </footer>
      </div>

      <Modal open={logoModalOpen} title="Upload company logo" onClose={() => setLogoModalOpen(false)}>
        <p className="inline-note">
          Use your own logo image to customise the demo interface. It is saved only in this browser and does not
          change the InventorySync name or inventory data.
        </p>
        <div className="field">
          <label htmlFor="brandFile">Company logo (PNG, JPG or WebP; max 1 MB)</label>
          <input
            id="brandFile"
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={e => setLogoFile(e.target.files?.[0] || null)}
          />
        </div>
        {logoMsg && (
          <div className="inline-note" role="status">
            {logoMsg}
          </div>
        )}
        <div className="form-actions">
          <button
            type="button"
            className="btn secondary"
            onClick={() => {
              clearBrandLogo();
              setLogoModalOpen(false);
              showToast("Restored InventorySync logo.");
            }}
          >
            Restore InventorySync logo
          </button>
          <button type="button" className="btn" onClick={handleSaveLogo}>
            <Icon name="check" /> Save logo
          </button>
        </div>
      </Modal>

      <Modal open={resetModalOpen} title="Reset demo data" onClose={() => setResetModalOpen(false)}>
        <p>
          Restore the imported stock and BOM values. All simulated changes, approvals and movements in this browser
          will be cleared.
        </p>
        <div className="form-actions">
          <button type="button" className="btn secondary" onClick={() => setResetModalOpen(false)}>
            Cancel
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              resetDemo();
              setResetModalOpen(false);
              router.push("/");
            }}
          >
            Reset sample data
          </button>
        </div>
      </Modal>

      <div className={`toast${toastMessage ? " show" : ""}`} role="status" aria-live="polite">
        {toastMessage}
      </div>
    </div>
  );
}
