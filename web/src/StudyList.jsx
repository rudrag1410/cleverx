import React from "react";

export default function StudyList({ studies, selectedId, onSelect }) {
    if (!studies) return <aside className="list muted">Loading studies…</aside>;
    return (
        <aside className="list">
            {studies.map((s) => (
                <button key={s._id} className={"row" + (s._id === selectedId ? " selected" : "")} onClick={() => onSelect(s._id)}>
                    <span className="title">{s.title}</span>
                    <span className={"badge " + s.status}>{s.status}</span>
                    <span className="numbers">
                        {s.completes} completes · ${(s.spendCents / 100).toFixed(2)} spent
                    </span>
                </button>
            ))}
        </aside>
    );
}
