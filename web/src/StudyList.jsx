import React, { useEffect, useRef, useState } from "react";

export default function StudyList({ list, error, onRetry, q, selectedId, onSearch, onPage, onSelect }) {
    const [text, setText] = useState(q);
    const rowsRef = useRef(null);
    const page = list ? list.page : 0;

    // A new page or search starts at the top of the list.
    useEffect(() => {
        if (rowsRef.current) rowsRef.current.scrollTop = 0;
    }, [page, q]);

    // Back/forward can change the search: show what the URL says.
    useEffect(() => setText(q), [q]);

    // Search once the researcher stops typing for a moment.
    useEffect(() => {
        if (text.trim() === q) return;
        const t = setTimeout(() => onSearch(text.trim()), 250);
        return () => clearTimeout(t);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [text]);

    const pages = list ? Math.max(1, Math.ceil(list.total / list.pageSize)) : 1;

    return (
        <aside className="list">
            <input className="search" type="search" aria-label="Search studies" placeholder="Search studies" value={text} onChange={(e) => setText(e.target.value)} />
            {error && !list && (
                <div className="state">
                    <div className="alert" role="alert">
                        Could not load your studies.
                    </div>
                    <button className="plain" onClick={onRetry}>
                        Try again
                    </button>
                </div>
            )}
            {!list && !error && <p className="state">Loading studies…</p>}
            {list && list.studies.length === 0 && <p className="state">{q ? "No studies match “" + q + "”." : "No studies yet."}</p>}
            <div className="study-rows" ref={rowsRef}>
                {list &&
                    list.studies.map((s) => (
                        <button key={s._id} className={"row" + (s._id === selectedId ? " selected" : "")} aria-current={s._id === selectedId ? "true" : undefined} onClick={() => onSelect(s._id)}>
                            <span className="title">{s.title}</span>
                            <span className={"badge " + s.status}>{s.status}</span>
                            <span className="numbers">
                                {s.completes} of {s.quota} completes · ${(s.spendCents / 100).toFixed(2)} spent
                            </span>
                        </button>
                    ))}
            </div>
            {list && list.total > 0 && (
                <div className="pager">
                    <button className="small" disabled={list.page <= 1} onClick={() => onPage(list.page - 1)}>
                        Previous
                    </button>
                    <span>
                        Page {list.page} of {pages} · {list.total} {list.total === 1 ? "study" : "studies"}
                    </span>
                    <button className="small" disabled={list.page >= pages} onClick={() => onPage(list.page + 1)}>
                        Next
                    </button>
                </div>
            )}
        </aside>
    );
}
