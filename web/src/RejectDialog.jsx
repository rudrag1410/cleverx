import React, { useEffect, useRef, useState } from "react";
import { api } from "./api.js";

const MAX = 500;

// A native modal <dialog>: it keeps focus inside, makes the page behind it
// inert and closes on Escape. Its state lives here, so refreshes of the page
// behind it never clear what the researcher is typing.
export default function RejectDialog({ studyId, response, currentStatus, onCancel, onDone }) {
    const ref = useRef(null);
    const sending = useRef(false);
    const [reason, setReason] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");

    useEffect(() => {
        const dialog = ref.current;
        dialog.showModal();
        return () => dialog.close();
    }, []);

    const trimmed = reason.trim();
    const goneAway = currentStatus !== "completed";
    const canSend = trimmed.length >= 1 && trimmed.length <= MAX && !busy && !goneAway;

    function submit(e) {
        e.preventDefault();
        // A ref, not state: a second click or Enter in the same tick sees it.
        if (sending.current || !canSend) return;
        sending.current = true;
        setBusy(true);
        setError("");
        api.reject(studyId, response._id, trimmed)
            .then((data) => onDone(data.response))
            .catch((err) => {
                sending.current = false;
                setBusy(false);
                setError(
                    err.message === "notcompleted"
                        ? "This response is no longer completed, so it cannot be rejected. Nothing was changed."
                        : "Could not reject this response. Nothing was changed. Please try again."
                );
            });
    }

    return (
        <dialog
            ref={ref}
            className="dialog"
            aria-label="Reject response"
            onCancel={(e) => {
                e.preventDefault();
                if (!busy) onCancel();
            }}
        >
            <form onSubmit={submit}>
                <h3>Reject response</h3>
                <p>
                    {response.participant.name}'s payout of ${(response.payoutCents / 100).toFixed(2)} is taken back, your charge is refunded and the slot is freed.
                </p>
                {goneAway && (
                    <div className="alert" role="alert">
                        Someone else already {currentStatus === "rejected" ? "rejected" : "changed"} this response.
                    </div>
                )}
                {error && (
                    <div className="alert" role="alert">
                        {error}
                    </div>
                )}
                <label htmlFor="reject-reason">Reason</label>
                <textarea
                    id="reject-reason"
                    autoFocus
                    required
                    maxLength={MAX}
                    aria-describedby="reject-reason-help"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    onKeyDown={(e) => {
                        // Enter sends, Shift+Enter is a new line.
                        if (e.key === "Enter" && !e.shiftKey) {
                            e.preventDefault();
                            e.currentTarget.form.requestSubmit();
                        }
                    }}
                />
                <div className="meta">
                    <span id="reject-reason-help">The participant does not see this.</span>
                    <span>
                        {reason.length} / {MAX}
                    </span>
                </div>
                <div className="actions">
                    <button type="button" className="plain" onClick={onCancel} disabled={busy}>
                        Cancel
                    </button>
                    <button type="submit" className="primary" disabled={!canSend} aria-busy={busy}>
                        Reject response
                    </button>
                </div>
            </form>
        </dialog>
    );
}
