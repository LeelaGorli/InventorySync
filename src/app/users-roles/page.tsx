"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/Icons";
import { MetricCard } from "@/components/MetricCard";
import { Modal } from "@/components/Modal";
import { useInventory } from "@/context/InventoryContext";
import { ALL_PERMISSIONS } from "@/data/seedData";
import { num } from "@/lib/format";

export default function UsersRolesPage() {
  const {
    state,
    currentUser,
    currentRole,
    createRole,
    deleteRole,
    createUser,
    toggleUserActive,
    loginWithCredentials,
    showToast
  } = useInventory();

  const [roleModalOpen, setRoleModalOpen] = useState(false);
  const [roleName, setRoleName] = useState("");
  const [roleKey, setRoleKey] = useState("");
  const [roleDesc, setRoleDesc] = useState("");
  const [rolePerms, setRolePerms] = useState<string[]>(["Overview", "Item Master", "Projects"]);
  const [roleError, setRoleError] = useState("");

  const [userModalOpen, setUserModalOpen] = useState(false);
  const [userName, setUserName] = useState("");
  const [userEmail, setUserEmail] = useState("");
  const [userPass, setUserPass] = useState("");
  const [userRole, setUserRole] = useState<string>("stores");
  const [userDept, setUserDept] = useState("");
  const [userError, setUserError] = useState("");

  const togglePerm = (perm: string) => {
    setRolePerms(prev => (prev.includes(perm) ? prev.filter(p => p !== perm) : [...prev, perm]));
  };

  const handleCreateRole = (e: React.FormEvent) => {
    e.preventDefault();
    setRoleError("");
    try {
      const created = createRole({
        key: roleKey || roleName.toLowerCase().replace(/\s+/g, "_"),
        name: roleName,
        description: roleDesc || "Custom workspace role",
        permissions: rolePerms
      });
      setRoleModalOpen(false);
      setRoleName("");
      setRoleKey("");
      setRoleDesc("");
      showToast(`Role "${created.name}" created.`);
    } catch (err: any) {
      setRoleError(err?.message || "Unable to create role.");
    }
  };

  const handleCreateUser = (e: React.FormEvent) => {
    e.preventDefault();
    setUserError("");
    try {
      const created = createUser({
        name: userName,
        email: userEmail,
        password: userPass,
        roleKey: userRole,
        department: userDept || "Operations",
        active: true
      });
      setUserModalOpen(false);
      setUserName("");
      setUserEmail("");
      setUserPass("");
      setUserDept("");
      showToast(`User "${created.name}" created.`);
    } catch (err: any) {
      setUserError(err?.message || "Unable to create user.");
    }
  };

  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Users & roles</h1>
          <p>
            Manage static demo roles (Stores, Sales, Purchase, Accountant), create custom roles, and add demo users.
          </p>
        </div>
        <div className="actions">
          <Link href="/login" className="btn secondary">
            <Icon name="login" /> Demo login page
          </Link>
          <button
            type="button"
            className="btn secondary"
            onClick={() => {
              setRoleError("");
              setRoleModalOpen(true);
            }}
          >
            <Icon name="shield" /> Create role
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              setUserError("");
              setUserRole(state.roles[0]?.key || "stores");
              setUserModalOpen(true);
            }}
          >
            <Icon name="plus" /> Create user
          </button>
        </div>
      </div>

      <div className="metric-grid">
        <MetricCard label="Total users" value={num(state.users.length)} caption="Static demo + custom users" icon="users" />
        <MetricCard
          label="Active users"
          value={num(state.users.filter(u => u.active).length)}
          caption="Enabled for sign-in"
          icon="check"
          color="green"
        />
        <MetricCard
          label="Configured roles"
          value={num(state.roles.length)}
          caption="Stores, Sales, Purchase, Accountant +"
          icon="shield"
          color="blue"
        />
        <MetricCard
          label="Signed-in role"
          value={currentRole?.name || "Guest"}
          caption={currentUser ? currentUser.email : "No active user session"}
          icon="login"
          color="orange"
        />
      </div>

      <section className="panel table-panel">
        <div className="panel-head">
          <div>
            <h2>Users & demo credentials</h2>
            <p>All demo and created user accounts with visible credentials for quick testing.</p>
          </div>
          <button
            type="button"
            className="btn small"
            onClick={() => {
              setUserError("");
              setUserRole(state.roles[0]?.key || "stores");
              setUserModalOpen(true);
            }}
          >
            <Icon name="plus" /> Add user
          </button>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Email / Username</th>
                <th>Password (Demo)</th>
                <th>Role</th>
                <th>Department</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {state.users.map(u => {
                const role = state.roles.find(r => r.key === u.roleKey);
                const isSelf = currentUser?.id === u.id;
                return (
                  <tr key={u.id}>
                    <td>
                      <div className="item-name">{u.name}</div>
                      <div className="item-code">{u.isStaticDemo ? "Static demo account" : "Custom user"}</div>
                    </td>
                    <td className="mono">{u.email}</td>
                    <td className="mono">{u.password}</td>
                    <td>
                      <span className="pill blue">{role?.name || u.roleKey}</span>
                    </td>
                    <td>{u.department}</td>
                    <td>
                      <span className={`pill ${u.active ? "green" : "gray"}`}>
                        {u.active ? "Active" : "Inactive"}
                      </span>
                    </td>
                    <td>
                      <div className="actions" style={{ justifyContent: "flex-start" }}>
                        <button
                          type="button"
                          className="btn small"
                          disabled={!u.active || isSelf}
                          onClick={() => {
                            try {
                              loginWithCredentials(u.email, u.password);
                              showToast(`Switched session to ${u.name} (${role?.name || u.roleKey}).`);
                            } catch (err: any) {
                              showToast(err?.message || "Unable to switch.");
                            }
                          }}
                        >
                          {isSelf ? "Current" : "Sign in"}
                        </button>
                        <button
                          type="button"
                          className="btn secondary small"
                          onClick={() => toggleUserActive(u.id)}
                        >
                          {u.active ? "Disable" : "Enable"}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Roles & access permissions</h2>
            <p>Static demo roles (Stores, Sales, Purchase, Accountant) and custom roles.</p>
          </div>
          <button
            type="button"
            className="btn secondary small"
            onClick={() => {
              setRoleError("");
              setRoleModalOpen(true);
            }}
          >
            <Icon name="shield" /> New role
          </button>
        </div>
        <div className="cards-grid">
          {state.roles.map(r => (
            <article className="item-card" key={r.id}>
              <div className="item-card-top">
                <span className="mono">{r.key}</span>
                <span className={`pill ${r.isStaticDemo ? "blue" : "green"}`}>
                  {r.isStaticDemo ? "Static demo role" : "Custom role"}
                </span>
              </div>
              <h3>{r.name}</h3>
              <p className="item-card-desc">{r.description}</p>
              <div className="role-chip-row">
                {r.permissions.map(p => (
                  <span className="pill gray" key={p}>
                    {p}
                  </span>
                ))}
              </div>
              <div className="item-card-foot">
                <span className="subtle">
                  {state.users.filter(u => u.roleKey === r.key).length} assigned user(s)
                </span>
                {!r.isStaticDemo && (
                  <button
                    type="button"
                    className="btn-icon-danger"
                    onClick={() => {
                      try {
                        deleteRole(r.id);
                        showToast(`Role "${r.name}" deleted.`);
                      } catch (err: any) {
                        showToast(err?.message || "Cannot delete role.");
                      }
                    }}
                  >
                    <Icon name="trash" /> Delete
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* Create Role Modal */}
      <Modal open={roleModalOpen} title="Create new role" onClose={() => setRoleModalOpen(false)}>
        <form onSubmit={handleCreateRole}>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="r-name">Role name</label>
              <input
                id="r-name"
                required
                placeholder="e.g. Quality Lead"
                value={roleName}
                onChange={e => setRoleName(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="r-key">Role key</label>
              <input
                id="r-key"
                placeholder="e.g. quality_lead (auto if blank)"
                value={roleKey}
                onChange={e => setRoleKey(e.target.value)}
              />
            </div>
            <div className="field full">
              <label htmlFor="r-desc">Description</label>
              <input
                id="r-desc"
                placeholder="Role responsibilities"
                value={roleDesc}
                onChange={e => setRoleDesc(e.target.value)}
              />
            </div>
            <div className="field full">
              <label>Screen permissions</label>
              <div className="perm-grid">
                {ALL_PERMISSIONS.map(perm => (
                  <label className="perm-check" key={perm}>
                    <input
                      type="checkbox"
                      checked={rolePerms.includes(perm)}
                      onChange={() => togglePerm(perm)}
                    />
                    <span>{perm}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>
          <div className="form-error" role="alert">
            {roleError}
          </div>
          <div className="form-actions">
            <button type="button" className="btn secondary" onClick={() => setRoleModalOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn">
              <Icon name="check" /> Create role
            </button>
          </div>
        </form>
      </Modal>

      {/* Create User Modal */}
      <Modal open={userModalOpen} title="Create new user" onClose={() => setUserModalOpen(false)}>
        <form onSubmit={handleCreateUser}>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="u-name">Full name</label>
              <input
                id="u-name"
                required
                placeholder="e.g. Anita Sharma"
                value={userName}
                onChange={e => setUserName(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="u-role">Assigned role</label>
              <select id="u-role" value={userRole} onChange={e => setUserRole(e.target.value)}>
                {state.roles.map(r => (
                  <option key={r.id} value={r.key}>
                    {r.name} ({r.key})
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="u-email">Email / username</label>
              <input
                id="u-email"
                required
                placeholder="anita@inventorysync.demo"
                value={userEmail}
                onChange={e => setUserEmail(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="u-pass">Password</label>
              <input
                id="u-pass"
                required
                placeholder="Demo password"
                value={userPass}
                onChange={e => setUserPass(e.target.value)}
              />
            </div>
            <div className="field full">
              <label htmlFor="u-dept">Department</label>
              <input
                id="u-dept"
                placeholder="e.g. Procurement / Stores"
                value={userDept}
                onChange={e => setUserDept(e.target.value)}
              />
            </div>
          </div>
          <div className="form-error" role="alert">
            {userError}
          </div>
          <div className="form-actions">
            <button type="button" className="btn secondary" onClick={() => setUserModalOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn">
              <Icon name="check" /> Create user
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}
