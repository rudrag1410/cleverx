// Thin client for the API. The API answers { ok, data } or { ok: false, error }.
const TOKEN = import.meta.env.VITE_API_TOKEN || "dev-token-dana";

async function call(method, url, body) {
    const res = await fetch(url, {
        method,
        headers: { Authorization: "Bearer " + TOKEN, "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : undefined
    });
    const json = await res.json();
    if (!json.ok) throw new Error(json.error || "servererror");
    return json.data;
}

export const api = {
    me: () => call("GET", "/api/me"),
    studies: (q, page, pageSize) => call("GET", "/api/studies?" + new URLSearchParams({ q, page, pageSize })),
    responses: (studyId, status) => call("GET", "/api/studies/" + studyId + "/responses" + (status ? "?status=" + status : "")),
    reject: (studyId, responseId, reason) => call("POST", "/api/studies/" + studyId + "/responses/" + responseId + "/reject", { reason })
};
