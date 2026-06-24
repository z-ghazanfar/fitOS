"use client";

import { useEffect, useMemo, useState } from "react";
import {
  approveWaitlistEntryAction,
  createUserAction,
  disableUserAction,
  rejectWaitlistEntryAction,
  restoreUserAction,
  scheduleUserDeletionAction,
} from "@/app/actions";
import { StatusPill } from "@/app/components/ui-primitives";

type AdminUser = {
  id: string;
  email: string;
  displayName: string | null;
  role: string;
  disabledAt: string | null;
  deletionScheduledFor: string | null;
  isCurrentUser: boolean;
};

type WaitlistEntry = {
  id: string;
  email: string;
  displayName: string | null;
  note: string | null;
  status: string;
  createdAt: string;
};

type UserFilter = "all" | "active" | "disabled" | "deletion";
type WaitlistFilter = "requested" | "approved" | "rejected" | "all";
type ModalKind = "users" | "waitlist" | null;

function userStatus(user: AdminUser) {
  if (user.deletionScheduledFor) return "deletion pending";
  if (user.disabledAt) return "disabled";
  return "active";
}

function statusClass(status: string) {
  if (status === "active" || status === "approved") return "good";
  if (status === "requested") return "pending";
  return "bad";
}

function displayName(user: AdminUser) {
  return user.displayName || user.email;
}

function formatDate(value: string | null) {
  if (!value) return "";
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
}

function matchesQuery(values: Array<string | null>, query: string) {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return true;
  return values.some((value) => value?.toLowerCase().includes(normalized));
}

export function OwnerAdminOverlays({
  users,
  waitlistEntries,
  activeUserCount,
  pendingWaitlistCount,
}: {
  users: AdminUser[];
  waitlistEntries: WaitlistEntry[];
  activeUserCount: number;
  pendingWaitlistCount: number;
}) {
  const [modal, setModal] = useState<ModalKind>(null);
  const [query, setQuery] = useState("");
  const [userFilter, setUserFilter] = useState<UserFilter>("active");
  const [waitlistFilter, setWaitlistFilter] = useState<WaitlistFilter>("requested");

  useEffect(() => {
    if (!modal) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setModal(null);
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [modal]);

  useEffect(() => {
    setQuery("");
  }, [modal]);

  const filteredUsers = useMemo(() => {
    return users.filter((user) => {
      const status = userStatus(user);
      const filterMatch =
        userFilter === "all" ||
        (userFilter === "active" && status === "active") ||
        (userFilter === "disabled" && status === "disabled") ||
        (userFilter === "deletion" && status === "deletion pending");
      return filterMatch && matchesQuery([user.email, user.displayName, user.role, status], query);
    });
  }, [query, userFilter, users]);

  const filteredWaitlist = useMemo(() => {
    return waitlistEntries.filter((entry) => {
      const filterMatch = waitlistFilter === "all" || entry.status === waitlistFilter;
      return filterMatch && matchesQuery([entry.email, entry.displayName, entry.note, entry.status], query);
    });
  }, [query, waitlistEntries, waitlistFilter]);

  const disabledCount = users.filter((user) => user.disabledAt && !user.deletionScheduledFor).length;
  const deletionCount = users.filter((user) => user.deletionScheduledFor).length;
  const approvedCount = waitlistEntries.filter((entry) => entry.status === "approved").length;
  const rejectedCount = waitlistEntries.filter((entry) => entry.status === "rejected").length;

  return (
    <>
      <section className="panel-card settings-panel span-7 admin-summary-panel">
        <div className="panel-head">
          <div>
            <h2>Invite-Only Users</h2>
          </div>
          <StatusPill>{activeUserCount} active</StatusPill>
        </div>

        <form className="form-stack" action={createUserAction}>
          <div className="two-col">
            <label>
              Email
              <input name="email" type="email" placeholder="friend@example.com" required />
            </label>
            <label>
              Display name
              <input name="displayName" placeholder="Friend name" />
            </label>
            <label>
              Role
              <select name="role" defaultValue="member">
                <option value="member">Member</option>
                <option value="owner">Owner</option>
              </select>
            </label>
            <label>
              Unit system
              <select name="unitSystem" defaultValue="imperial">
                <option value="imperial">Imperial</option>
                <option value="metric">Metric</option>
              </select>
            </label>
          </div>
          <label>
            Timezone
            <input name="timezone" defaultValue="America/New_York" />
          </label>
          <button type="submit">Create User</button>
        </form>

        <div className="admin-summary-strip">
          <span><b>{activeUserCount}</b> Active</span>
          <span><b>{disabledCount}</b> Disabled</span>
          <span><b>{deletionCount}</b> Pending deletion</span>
        </div>
        <button className="secondary admin-modal-trigger" type="button" onClick={() => setModal("users")}>
          <span className="material-symbols-outlined" aria-hidden="true">manage_accounts</span>
          View users
        </button>
      </section>

      <section className="panel-card settings-panel span-5 admin-summary-panel">
        <div className="panel-head">
          <div>
            <h2>Beta Waitlist</h2>
          </div>
          <StatusPill>{pendingWaitlistCount} pending</StatusPill>
        </div>
        <p className="muted">Review requested beta access without filling the settings page with historical entries.</p>
        <div className="admin-summary-strip waitlist-summary-strip">
          <span><b>{pendingWaitlistCount}</b> Pending</span>
          <span><b>{approvedCount}</b> Approved</span>
          <span><b>{rejectedCount}</b> Rejected</span>
        </div>
        <button className="secondary admin-modal-trigger" type="button" onClick={() => setModal("waitlist")}>
          <span className="material-symbols-outlined" aria-hidden="true">how_to_reg</span>
          View waitlist
        </button>
      </section>

      {modal ? (
        <div className="admin-modal-backdrop" role="presentation" onMouseDown={() => setModal(null)}>
          <section
            className="admin-modal"
            role="dialog"
            aria-modal="true"
            aria-label={modal === "users" ? "View users" : "View waitlist"}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <header className="admin-modal-header">
              <div>
                <p className="eyebrow">{modal === "users" ? "Team Directory" : "Beta Access Queue"}</p>
                <h2>{modal === "users" ? "Users" : "Waitlist"}</h2>
              </div>
              <button className="secondary icon-button" type="button" aria-label="Close" onClick={() => setModal(null)}>
                <span className="material-symbols-outlined" aria-hidden="true">close</span>
              </button>
            </header>

            <div className="admin-command-bar">
              <label>
                Search
                <input value={query} onChange={(event) => setQuery(event.target.value)} autoFocus placeholder={modal === "users" ? "Search name, email, role..." : "Search email, name, note..."} />
              </label>
              {modal === "users" ? (
                <div className="admin-filter-tabs" aria-label="User filter">
                  {(["active", "disabled", "deletion", "all"] as UserFilter[]).map((filter) => (
                    <button className={userFilter === filter ? "active" : ""} type="button" key={filter} onClick={() => setUserFilter(filter)}>
                      {filter === "deletion" ? "Pending deletion" : filter}
                    </button>
                  ))}
                </div>
              ) : (
                <div className="admin-filter-tabs" aria-label="Waitlist filter">
                  {(["requested", "approved", "rejected", "all"] as WaitlistFilter[]).map((filter) => (
                    <button className={waitlistFilter === filter ? "active" : ""} type="button" key={filter} onClick={() => setWaitlistFilter(filter)}>
                      {filter === "requested" ? "Pending" : filter}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="admin-modal-list">
              {modal === "users" ? (
                filteredUsers.length ? filteredUsers.map((user) => {
                  const status = userStatus(user);
                  return (
                    <article className="admin-modal-row" key={user.id}>
                      <div>
                        <strong>{displayName(user)}</strong>
                        <span>{user.email}</span>
                        {user.deletionScheduledFor ? <small>Data retained until {formatDate(user.deletionScheduledFor)}.</small> : null}
                      </div>
                      <span className={`admin-status-badge ${statusClass(status)}`}>{status}</span>
                      {!user.isCurrentUser ? (
                        <div className="admin-row-actions">
                          {status === "active" ? (
                            <form action={disableUserAction}>
                              <input name="userId" type="hidden" value={user.id} />
                              <button className="warning" type="submit">Disable</button>
                            </form>
                          ) : null}
                          {status === "deletion pending" ? (
                            <form action={restoreUserAction}>
                              <input name="userId" type="hidden" value={user.id} />
                              <button className="secondary" type="submit">Restore</button>
                            </form>
                          ) : (
                            <details className="danger-confirm">
                              <summary>Delete</summary>
                              <div>
                                <p>Disable now and keep data recoverable for 30 days.</p>
                                <form action={scheduleUserDeletionAction}>
                                  <input name="userId" type="hidden" value={user.id} />
                                  <button className="danger" type="submit">Confirm delete</button>
                                </form>
                              </div>
                            </details>
                          )}
                        </div>
                      ) : null}
                    </article>
                  );
                }) : <p className="muted">No users match this view.</p>
              ) : (
                filteredWaitlist.length ? filteredWaitlist.map((entry) => (
                  <article className="admin-modal-row" key={entry.id}>
                    <div>
                      <strong>{entry.displayName || entry.email}</strong>
                      <span>{entry.email}</span>
                      {entry.note ? <small>{entry.note}</small> : null}
                    </div>
                    <span className={`admin-status-badge ${statusClass(entry.status)}`}>{entry.status === "requested" ? "pending" : entry.status}</span>
                    {entry.status === "requested" ? (
                      <div className="admin-row-actions">
                        <form action={approveWaitlistEntryAction}>
                          <input name="entryId" type="hidden" value={entry.id} />
                          <button type="submit">Approve</button>
                        </form>
                        <form action={rejectWaitlistEntryAction}>
                          <input name="entryId" type="hidden" value={entry.id} />
                          <button className="warning" type="submit">Reject</button>
                        </form>
                      </div>
                    ) : null}
                  </article>
                )) : <p className="muted">No waitlist entries match this view.</p>
              )}
            </div>
          </section>
        </div>
      ) : null}
    </>
  );
}
