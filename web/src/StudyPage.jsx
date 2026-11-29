import React, { useEffect, useRef, useState } from "react";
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
const ROW_HEIGHT = 34;
const VIEWPORT_HEIGHT = 560;
const OVERSCAN = 8;

function when(value) {
    return value ? new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "—";
}

function money(cents) {
    return "$" + (cents / 100).toFixed(2);
}

function ago(at, now) {
    const s = Math.max(0, Math.round((now - at) / 1000));
    return s < 5 ? "just now" : s + " seconds ago";
}

// One study: quota, counts, filter tabs and the responses. It is mounted once
// per study (key={studyId}), so nothing from another study can show here.
export default function StudyPage({ studyId, status, onStatus, onChanged }) {
    // The last answer from the server, with the filter it was asked for.
    const [result, setResult] = useState(null);
    const [error, setError] = useState("");
    const [retry, setRetry] = useState(0);
    const [rejecting, setRejecting] = useState(null);
    const [scrollTop, setScrollTop] = useState(0);
    const [now, setNow] = useState(Date.now());
    const latest = useLatest();
    const returnFocus = useRef(null);
    const heading = useRef(null);

    function load() {
        latest(api.responses(studyId, status))
            .then((r) => {
                if (!r) return;
                setResult({ status, data: r.value, at: Date.now() });
                setError("");
            })
            .catch((e) => setError(e.message));
    }

    usePoll(load, REFRESH_MS, [studyId, status, retry]);

    useEffect(() => {
        const t = setInterval(() => setNow(Date.now()), 5000);
        return () => clearInterval(t);
    }, []);

    function onRejected(response) {
        // Show what the server answered right away, then ask again for the
        // rest. load() also drops any refresh that was already on its way, so
        // an older answer cannot put the row back.
        setResult((cur) => {
            if (!cur) return cur;
            const before = cur.data.responses.find((r) => r._id === response._id);
            const counts = { ...cur.data.counts };
            if (before && before.status === "completed") {
                counts.completed--;
                counts.rejected++;
            }
            const responses = cur.data.responses.map((r) => (r._id === response._id ? { ...r, ...response } : r));
            return { ...cur, data: { ...cur.data, counts, responses } };
        });
        setRejecting(null);
        load();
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

    if (!result) {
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

    const { study, counts } = result.data;
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    const completes = counts.completed;
    const over = completes - study.quota;
    const showingFilter = result.status === status;
    const rows = showingFilter ? result.data.responses : [];
    const shownTotal = status ? counts[status] : total;
    // What the server last said about the response in the dialog. If a refresh
    // since the dialog opened no longer lists it as completed, someone else
    // changed it.
    const live = rejecting && result.data.responses.find((r) => r._id === rejecting._id);
    const rejectingStatus = !rejecting ? null : live ? live.status : result.at > rejecting.openedAt ? "changed" : "completed";

    const first = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
    const last = Math.min(rows.length, Math.ceil((scrollTop + VIEWPORT_HEIGHT) / ROW_HEIGHT) + OVERSCAN);

    return (
        <div>
            <div className="detail-head">
                <h2 ref={heading} tabIndex={-1}>
                    {study.title}
                </h2>
                <span className={"badge " + study.status}>{study.status}</span>
                <span className="updated">
                    {error ? <span className="error">Could not refresh · </span> : null}Updated {ago(result.at, now)}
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
            <div className="tabs" role="tablist" aria-label="Filter responses by status">
                {FILTERS.map((f) => (
                    <button
                        key={f.label}
                        className="tab"
                        role="tab"
                        aria-selected={status === f.key}
                        onClick={() => {
                            setScrollTop(0);
                            onStatus(f.key);
                        }}
                    >
                        {f.label}
                        <span className="n">{f.key ? counts[f.key] : total}</span>
                    </button>
                ))}
            </div>

            {!showingFilter ? (
                <p className="state">Loading responses…</p>
            ) : rows.length === 0 ? (
                <p className="state">{status ? "No " + FILTERS.find((f) => f.key === status).label.toLowerCase() + " responses." : "No responses yet."}</p>
            ) : (
                <div role="tabpanel" className="viewport" style={{ maxHeight: VIEWPORT_HEIGHT }} onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)} key={status || "all"}>
                    <table>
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
                                <tr key={r._id} style={{ height: ROW_HEIGHT }}>
                                    <td>{r.participant.name}</td>
                                    <td>{r.participant.country}</td>
                                    {r.status === "rejected" ? (
                                        <td className="status-rejected">
                                            rejected
                                            <span className="reason">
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
