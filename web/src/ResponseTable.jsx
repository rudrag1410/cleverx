import React, { useEffect, useState } from "react";
import { api } from "./api.js";

const FILTERS = [
    { label: "All", status: null },
    { label: "Completed", status: "completed" },
    { label: "Started", status: "started" },
    { label: "Invited", status: "invited" },
    { label: "Screened out", status: "screened_out" }
];
const REFRESH_MS = 15000;
const ROW_HEIGHT = 33;
const VIEWPORT_HEIGHT = 560;
const OVERSCAN = 8;

function when(value) {
    return value ? new Date(value).toLocaleString() : "—";
}

export default function ResponseTable({ study }) {
    const [data, setData] = useState(null);
    const [error, setError] = useState("");
    const [filter, setFilter] = useState(null);
    const [scrollTop, setScrollTop] = useState(0);

    useEffect(() => {
        // Everything below belongs to this study only. When the study changes
        // (or the table goes away) `stale` is set, the timer is cleared and any
        // answer still on its way is dropped, so it can never land under
        // another study's title.
        let stale = false;
        let timer = null;
        setData(null);
        setError("");
        setFilter(null);

        function load() {
            api.responses(study._id)
                .then((d) => {
                    if (!stale) {
                        setData(d);
                        setError("");
                    }
                })
                .catch((e) => {
                    if (!stale) setError(e.message);
                });
        }
        function schedule() {
            clearInterval(timer);
            timer = document.hidden ? null : setInterval(load, REFRESH_MS);
        }
        function onVisibility() {
            if (!document.hidden) load();
            schedule();
        }

        load();
        schedule();
        document.addEventListener("visibilitychange", onVisibility);
        return () => {
            stale = true;
            clearInterval(timer);
            document.removeEventListener("visibilitychange", onVisibility);
        };
    }, [study._id]);

    if (error && !data) return <p className="error">Could not load responses: {error}</p>;
    if (!data) return <p className="muted">Loading responses…</p>;

    const counts = {};
    data.responses.forEach((r) => {
        counts[r.status] = (counts[r.status] || 0) + 1;
    });
    const rows = filter ? data.responses.filter((r) => r.status === filter) : data.responses;

    // Only the rows in view (plus a few either side) are in the DOM.
    const first = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
    const last = Math.min(rows.length, Math.ceil((scrollTop + VIEWPORT_HEIGHT) / ROW_HEIGHT) + OVERSCAN);
    const visible = rows.slice(first, last);

    return (
        <div>
            <h2>{data.study.title}</h2>
            <div role="tablist" aria-label="Filter by status" className="tabs">
                {FILTERS.map((f) => (
                    <button
                        key={f.label}
                        role="tab"
                        aria-selected={filter === f.status}
                        className={filter === f.status ? "tab selected" : "tab"}
                        onClick={() => {
                            setFilter(f.status);
                            setScrollTop(0);
                        }}
                    >
                        {f.label} {f.status ? counts[f.status] || 0 : data.responses.length}
                    </button>
                ))}
            </div>
            {error && <p className="error">Could not refresh: {error}</p>}
            {rows.length === 0 ? (
                <p className="muted">No responses here.</p>
            ) : (
                <div
                    className="viewport"
                    style={{ maxHeight: VIEWPORT_HEIGHT }}
                    onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
                    key={filter || "all"}
                >
                    <table>
                        <thead>
                            <tr>
                                <th>Participant</th>
                                <th>Country</th>
                                <th>Status</th>
                                <th>Completed</th>
                                <th>Payout</th>
                            </tr>
                        </thead>
                        <tbody>
                            {first > 0 && <tr aria-hidden="true" style={{ height: first * ROW_HEIGHT }} />}
                            {visible.map((r) => (
                                <tr key={r._id} style={{ height: ROW_HEIGHT }}>
                                    <td>{r.participant.name}</td>
                                    <td>{r.participant.country}</td>
                                    <td>{r.status}</td>
                                    <td>{when(r.completedAt)}</td>
                                    <td>{r.payoutCents ? "$" + (r.payoutCents / 100).toFixed(2) : "—"}</td>
                                </tr>
                            ))}
                            {last < rows.length && <tr aria-hidden="true" style={{ height: (rows.length - last) * ROW_HEIGHT }} />}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    );
}
