import React, { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api.js";
import { usePoll, useLatest, REFRESH_MS } from "./usePoll.js";
import RejectDialog from "./RejectDialog.jsx";

const FILTERS = [
    { key: null, label: "All" },
    { key: "completed", label: "Completed" },
    { key: "started", label: "Started" },
    { key: "invited", label: "Invited" },
    { key: "rejected", label: "Rejected" },
    { key: "screened_out", label: "Screened out" }
];
// Every row has exactly this height (see .responses in styles.css): the
// virtualized table works out which rows are in view from it.
const ROW_HEIGHT = 44;
const OVERSCAN = 8;

function when(value) {
    return value ? new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "—";
}

function money(cents) {
    return "$" + (cents / 100).toFixed(2);
}

function ago(at, now) {
    const s = Math.max(0, Math.round((now - at) / 1000));
    if (s < 5) return "just now";
    if (s < 60) return s + " seconds ago";
    const m = Math.round(s / 60);
    return m === 1 ? "1 minute ago" : m + " minutes ago";
}

function sum(counts) {
    return Object.values(counts).reduce((a, b) => a + b, 0);
}

// One study: quota, counts, filter tabs and the responses. It is mounted once
// per study (key={studyId}), so nothing from another study can show here.
export default function StudyPage({ studyId, status, onStatus, onChanged }) {
    // Answers from the server for this study, by what was asked:
    // { all: { data, at }, completed: { data, at }, ... }.
    //
    // When the "all" answer holds every response (the study has no more than
    // the API returns in one call), each tab is that answer filtered here, so
    // changing tabs asks the server nothing. Only bigger studies ask per
    // status; those answers are kept too, so going back to a tab is instant.
    const [cache, setCache] = useState({});
    const [error, setError] = useState("");
    const [retry, setRetry] = useState(0);
    const [rejecting, setRejecting] = useState(null);
    const [scrollTop, setScrollTop] = useState(0);
    const [now, setNow] = useState(Date.now());
    const latest = useLatest();
    const returnFocus = useRef(null);
    const heading = useRef(null);
    const tabsRef = useRef(null);

    // The table fills the space left on the page; measure it so the
    // virtualized rows match what is really visible.
    const [viewportHeight, setViewportHeight] = useState(600);
    const resize = useRef(null);
    const viewportRef = useCallback((el) => {
        if (resize.current) resize.current.disconnect();
        resize.current = null;
        if (!el) return;
        resize.current = new ResizeObserver(() => setViewportHeight(el.clientHeight));
        resize.current.observe(el);
    }, []);

    const all = cache.all;
    const allHasEveryRow = all && all.data.responses.length >= sum(all.data.counts);
    // What to ask the server for: everything, unless we know it does not fit.
    const fetchKey = all && !allHasEveryRow ? status || "all" : "all";
    // An answer marked old by a rejection (at: 0) is not shown: it could
    // disagree with the counts. The tab shows "Loading" until it is asked again.
    const entry = cache[fetchKey] && cache[fetchKey].at ? cache[fetchKey] : null;

    function load(key) {
        latest(api.responses(studyId, key === "all" ? null : key), key)
            .then((r) => {
                if (!r) return;
                setCache((c) => ({ ...c, [key]: { data: r.value, at: Date.now() } }));
                setError("");
            })
            .catch((e) => setError(e.message));
    }

    // Changing tabs only restarts the refresh when it changes what is asked
    // (big studies). Cached data still fresh is shown, and asked for again
    // when it is REFRESH_MS old.
    const firstDelay = entry ? Math.max(0, REFRESH_MS - (Date.now() - entry.at)) : 0;
    usePoll(() => load(fetchKey), REFRESH_MS, [studyId, fetchKey, retry], firstDelay);

    useEffect(() => {
        const t = setInterval(() => setNow(Date.now()), 5000);
        return () => clearInterval(t);
    }, []);

    function onRejected(response) {
        // Show what the server answered right away, then ask again for the
        // rest. load() also drops any refresh that was already on its way, so
        // an older answer cannot put the row back.
        // Every cached answer gets the change; per-status answers of a big
        // study are marked old (at: 0) so a tab not shown is asked again.
        setCache((c) => {
            const next = {};
            Object.keys(c).forEach((key) => {
                const { data, at } = c[key];
                const before = data.responses.find((r) => r._id === response._id);
                const counts = { ...data.counts };
                if (!before || before.status === "completed") {
                    counts.completed--;
                    counts.rejected++;
                }
                const responses = data.responses.map((r) => (r._id === response._id ? { ...r, ...response } : r));
                next[key] = { data: { ...data, counts, responses }, at: key === fetchKey ? at : 0 };
            });
            return next;
        });
        setRejecting(null);
        latest.dropAll(); // answers asked before the rejection must not land
        load(fetchKey);
        onChanged();
        // The row's Reject button is gone: keep keyboard focus on the page.
        setTimeout(() => heading.current && heading.current.focus());
    }

    function closeDialog() {
        setRejecting(null);
        // After the dialog has gone: until then the page behind it is inert.
        setTimeout(() => {
            if (returnFocus.current && returnFocus.current.isConnected) returnFocus.current.focus();
        });
    }

    // The newest answer of any kind says what the study and its counts are.
    const newest = Object.values(cache).reduce((a, b) => (!a || b.at > a.at ? b : a), null);
    if (!newest) {
        if (error) {
            return (
                <div className="state">
                    <div className="alert" role="alert">
                        {error === "notfound" ? "This study could not be found." : "Could not load this study."}
                    </div>
                    <div>
                        <button className="plain" onClick={() => setRetry((n) => n + 1)}>
                            Try again
                        </button>
                    </div>
                </div>
            );
        }
        return <p className="state">Loading responses…</p>;
    }

    const { study, counts } = newest.data;
    const total = sum(counts);
    const completes = counts.completed;
    const over = completes - study.quota;
    const showingFilter = !!entry;
    const rows = !entry ? [] : fetchKey === "all" && status ? entry.data.responses.filter((r) => r.status === status) : entry.data.responses;
    const shownTotal = status ? counts[status] : total;
    // What the server last said about the response in the dialog. If a refresh
    // since the dialog opened no longer lists it as completed, someone else
    // changed it.
    const live = rejecting && entry && entry.data.responses.find((r) => r._id === rejecting._id);
    const rejectingStatus = !rejecting ? null : live ? live.status : entry && entry.at > rejecting.openedAt ? "changed" : "completed";

    const first = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
    const last = Math.min(rows.length, Math.ceil((scrollTop + viewportHeight) / ROW_HEIGHT) + OVERSCAN);

    function selectTab(f) {
        setScrollTop(0);
        onStatus(f.key);
    }

    // Arrow keys, Home and End move between the tabs (the WAI-ARIA tabs pattern).
    function onTabKey(e) {
        const moves = { ArrowRight: 1, ArrowLeft: -1 };
        const at = FILTERS.findIndex((f) => f.key === status);
        let next = null;
        if (moves[e.key]) next = (at + moves[e.key] + FILTERS.length) % FILTERS.length;
        if (e.key === "Home") next = 0;
        if (e.key === "End") next = FILTERS.length - 1;
        if (next === null) return;
        e.preventDefault();
        selectTab(FILTERS[next]);
        tabsRef.current.querySelectorAll("[role=tab]")[next].focus();
    }

    return (
        <div className="study">
            <div className="detail-head">
                <h2 ref={heading} tabIndex={-1}>
                    {study.title}
                </h2>
                <span className={"badge " + study.status}>{study.status}</span>
                <span className="updated">
                    {error ? <span className="error">Could not refresh · </span> : null}Updated {ago(newest.at, now)}
                </span>
            </div>
            <div className="quota">
                <div className={"bar" + (over > 0 ? " over" : "")} role="progressbar" aria-label="Completes" aria-valuemin={0} aria-valuemax={study.quota} aria-valuenow={completes}>
                    <span style={{ width: Math.min(100, (completes / study.quota) * 100) + "%" }} />
                </div>
                <strong>
                    {completes} of {study.quota} completes
                </strong>
                {over > 0 && <span className="over-text">{over} over quota</span>}
            </div>
            <div className="counts">
                <span><b>{total}</b>invited in total</span>
                <span><b>{counts.invited}</b>invited, not started</span>
                <span><b>{counts.started}</b>started</span>
                <span><b>{counts.completed}</b>completed</span>
                <span><b>{counts.rejected}</b>rejected</span>
                <span><b>{counts.screened_out}</b>screened out</span>
            </div>
            <div className="tabs" role="tablist" aria-label="Filter responses by status" ref={tabsRef} onKeyDown={onTabKey}>
                {FILTERS.map((f) => (
                    <button
                        key={f.label}
                        className="tab"
                        role="tab"
                        aria-selected={status === f.key}
                        tabIndex={status === f.key ? 0 : -1}
                        onClick={() => selectTab(f)}
                    >
                        {f.label}
                        <span className="n">{f.key ? counts[f.key] : total}</span>
                    </button>
                ))}
            </div>

            {!showingFilter ? (
                error ? (
                    <div className="state">
                        <div className="alert" role="alert">
                            Could not load these responses.
                        </div>
                        <div>
                            <button className="plain" onClick={() => setRetry((n) => n + 1)}>
                                Try again
                            </button>
                        </div>
                    </div>
                ) : (
                    <p className="state">Loading responses…</p>
                )
            ) : rows.length === 0 ? (
                <p className="state">{status ? "No " + FILTERS.find((f) => f.key === status).label.toLowerCase() + " responses." : "No responses yet."}</p>
            ) : (
                <div role="tabpanel" className="viewport" ref={viewportRef} tabIndex={0} aria-label="Responses" onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)} key={status || "all"}>
                    <table className="responses">
                        {/* Fixed widths: rows come and go while scrolling, so the
                            columns must not depend on which rows are drawn. */}
                        <colgroup>
                            <col style={{ width: "22%" }} />
                            <col style={{ width: "9%" }} />
                            <col style={{ width: "26%" }} />
                            <col style={{ width: "21%" }} />
                            <col style={{ width: "10%" }} />
                            <col style={{ width: "12%" }} />
                        </colgroup>
                        <thead>
                            <tr>
                                <th>Participant</th>
                                <th>Country</th>
                                <th>Status</th>
                                <th>Completed</th>
                                <th>Payout</th>
                                <th>
                                    <span className="sr-only">Actions</span>
                                </th>
                            </tr>
                        </thead>
                        <tbody>
                            {first > 0 && <tr aria-hidden="true" style={{ height: first * ROW_HEIGHT }} />}
                            {rows.slice(first, last).map((r) => (
                                <tr key={r._id}>
                                    <td title={r.participant.name}>{r.participant.name}</td>
                                    <td>{r.participant.country}</td>
                                    {r.status === "rejected" ? (
                                        <td className="status-rejected">
                                            rejected
                                            <span className="reason" title={r.rejectionReason + " · rejected " + when(r.rejectedAt)}>
                                                {r.rejectionReason} · rejected {when(r.rejectedAt)}
                                            </span>
                                        </td>
                                    ) : (
                                        <td>{r.status.replace("_", " ")}</td>
                                    )}
                                    <td>{when(r.completedAt)}</td>
                                    <td>{r.status === "completed" && r.payoutCents ? money(r.payoutCents) : "—"}</td>
                                    <td>
                                        {r.status === "completed" && (
                                            <button
                                                className="small"
                                                onClick={(e) => {
                                                    returnFocus.current = e.currentTarget;
                                                    setRejecting({ ...r, openedAt: Date.now() });
                                                }}
                                            >
                                                Reject
                                            </button>
                                        )}
                                    </td>
                                </tr>
                            ))}
                            {last < rows.length && <tr aria-hidden="true" style={{ height: (rows.length - last) * ROW_HEIGHT }} />}
                        </tbody>
                    </table>
                </div>
            )}
            {showingFilter && rows.length < shownTotal && (
                <p className="muted">
                    Showing the {rows.length} most recently updated of {shownTotal}. Download the CSV export for all of them.
                </p>
            )}

            {rejecting && <RejectDialog studyId={studyId} response={rejecting} currentStatus={rejectingStatus} onCancel={closeDialog} onDone={onRejected} />}
        </div>
    );
}
