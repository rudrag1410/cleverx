import React, { useEffect, useState } from "react";
import { api } from "./api.js";
import StudyList from "./StudyList.jsx";
import ResponseTable from "./ResponseTable.jsx";

export default function App() {
    const [me, setMe] = useState(null);
    const [studies, setStudies] = useState(null);
    const [selectedId, setSelectedId] = useState(null);
    const [error, setError] = useState("");

    useEffect(() => {
        api.me().then(setMe).catch((e) => setError(e.message));
        api.studies().then(setStudies).catch((e) => setError(e.message));
        // Keep the completes and spend in the list current.
        const timer = setInterval(() => {
            api.studies().then(setStudies).catch(() => {});
        }, 30000);
        return () => clearInterval(timer);
    }, []);

    const selected = studies && studies.find((s) => s._id === selectedId);

    return (
        <div className="app">
            <header>
                <h1>Studies</h1>
                {me && (
                    <span className="who">
                        {me.name} · {me.company} · balance ${(me.balanceCents / 100).toFixed(2)}
                    </span>
                )}
            </header>
            {error && <p className="error">Something went wrong: {error}</p>}
            <main>
                <StudyList studies={studies} selectedId={selectedId} onSelect={setSelectedId} />
                <section className="detail">{selected ? <ResponseTable study={selected} /> : <p className="muted">Pick a study to see its responses.</p>}</section>
            </main>
        </div>
    );
}
