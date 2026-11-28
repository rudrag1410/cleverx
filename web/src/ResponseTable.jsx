import React, { useEffect, useState } from "react";
import { api } from "./api.js";

function when(value) {
    return value ? new Date(value).toLocaleString() : "—";
}

export default function ResponseTable({ study }) {
    const [data, setData] = useState(null);
    const [error, setError] = useState("");

    function load() {
        api.responses(study._id)
            .then(setData)
            .catch((e) => setError(e.message));
    }

    useEffect(() => {
        setData(null);
        setError("");
        load();
        // Researchers leave a study open while it fills: keep the table fresh.
        setInterval(load, 15000);
    }, [study._id]);

    if (error) return <p className="error">Could not load responses: {error}</p>;
    if (!data) return <p className="muted">Loading responses…</p>;

    return (
        <div>
            <h2>{study.title}</h2>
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
                    {data.responses.map((r) => (
                        <tr key={r._id}>
                            <td>{r.participant.name}</td>
                            <td>{r.participant.country}</td>
                            <td>{r.status}</td>
                            <td>{when(r.completedAt)}</td>
                            <td>{r.payoutCents ? "$" + (r.payoutCents / 100).toFixed(2) : "—"}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}
