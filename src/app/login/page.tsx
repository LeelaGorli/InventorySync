"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/Icons";
import { useInventory } from "@/context/InventoryContext";

export default function LoginPage() {
  const router = useRouter();
  const { state, currentUser, currentRole, loginWithCredentials, loginAsDemoRole, logout, showToast } =
    useInventory();

  const [identifier, setIdentifier] = useState("stores@inventorysync.demo");
  const [password, setPassword] = useState("stores123");
  const [error, setError] = useState("");

  const handleLogin = (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    try {
      const user = loginWithCredentials(identifier, password);
      showToast(`Signed in as ${user.name} (${user.roleKey.toUpperCase()}).`);
      router.push("/");
    } catch (err: any) {
      setError(err?.message || "Login failed.");
    }
  };

  const handleOneClick = (roleKey: string) => {
    setError("");
    try {
      const user = loginAsDemoRole(roleKey);
      showToast(`Signed in as ${user.name} (${roleKey.toUpperCase()}).`);
      router.push("/");
    } catch (err: any) {
      setError(err?.message || "Unable to sign in.");
    }
  };

  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Demo login & role switching</h1>
          <p>Sign in with static demo role credentials or any user created under Users & Roles.</p>
        </div>
        <div className="actions">
          <Link href="/users-roles" className="btn secondary">
            <Icon name="users" /> Manage users & roles
          </Link>
        </div>
      </div>

      <div className="auth-grid">
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Sign in to InventorySync</h2>
              <p>Use demo credentials or a custom user account</p>
            </div>
            {currentUser && (
              <span className="pill green">Active: {currentRole?.name || currentUser.roleKey}</span>
            )}
          </div>
          <div className="panel-body">
            <form onSubmit={handleLogin}>
              <div className="form-grid">
                <div className="field full">
                  <label htmlFor="login-id">Email or username</label>
                  <input
                    id="login-id"
                    required
                    placeholder="e.g. stores@inventorysync.demo"
                    value={identifier}
                    onChange={e => setIdentifier(e.target.value)}
                  />
                </div>
                <div className="field full">
                  <label htmlFor="login-pass">Password</label>
                  <input
                    id="login-pass"
                    type="password"
                    required
                    placeholder="Enter password"
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                  />
                </div>
              </div>
              <div className="form-error" role="alert">
                {error}
              </div>
              <div className="form-actions" style={{ justifyContent: "space-between" }}>
                {currentUser ? (
                  <button
                    type="button"
                    className="btn secondary"
                    onClick={() => {
                      logout();
                      showToast("Signed out.");
                    }}
                  >
                    Sign out
                  </button>
                ) : (
                  <span />
                )}
                <button type="submit" className="btn">
                  <Icon name="login" /> Sign in
                </button>
              </div>
            </form>
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Demo credentials directory</h2>
              <p>Static demo roles: Stores, Sales, Purchase, and Accountant (click to fill or sign in)</p>
            </div>
          </div>
          <div className="panel-body">
            <div className="demo-creds-grid">
              {state.users.map(u => {
                const role = state.roles.find(r => r.key === u.roleKey);
                const isCurrent = currentUser?.id === u.id;
                return (
                  <div key={u.id} className={`cred-card${isCurrent ? " active-user" : ""}`}>
                    <div className="item-card-top">
                      <strong>{u.name}</strong>
                      <span className={`pill ${isCurrent ? "green" : "blue"}`}>
                        {role?.name || u.roleKey}
                      </span>
                    </div>
                    <small className="subtle">{u.department}</small>
                    <div className="cred-kv">
                      <div>
                        <strong>Email:</strong> {u.email}
                      </div>
                      <div>
                        <strong>Password:</strong> {u.password}
                      </div>
                    </div>
                    <div className="actions" style={{ justifyContent: "space-between", marginTop: 4 }}>
                      <button
                        type="button"
                        className="btn secondary small"
                        onClick={() => {
                          setIdentifier(u.email);
                          setPassword(u.password);
                        }}
                      >
                        Fill form
                      </button>
                      <button
                        type="button"
                        className="btn small"
                        disabled={!u.active}
                        onClick={() => handleOneClick(u.roleKey)}
                      >
                        {isCurrent ? "Current session" : `Sign in (${role?.name || u.roleKey})`}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </div>
    </>
  );
}
