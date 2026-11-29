import  { useState, useEffect, useRef } from "react";
import { api } from "./api.js";
import { usePoll, useLatest, REFRESH_MS } from "./usePoll.js";
import StudyList from "./StudyList.jsx";
import StudyPage from "./StudyPage.jsx";

const PAGE_SIZE = 25;
const FILTER_KEYS = ["completed", "started", "invited", "rejected", "screened_out"];

// Where the researcher is lives in the URL, so reload and back keep it.
function readUrl() {
    const p = new URLSearchParams(window.location.search);
    const page = parseInt(p.get("page"), 10);
    return {
        study: /^[0-9a-f]{24}$/.test(p.get("study") || "") ? p.get("study") : null,
        status: FILTER_KEYS.includes(p.get("status")) ? p.get("status") : null,
        q: p.get("q") || "",
        page: page >= 1 ? page : 1
    };
}

function writeUrl(nav, replace) {
    const p = new URLSearchParams();
    if (nav.study) p.set("study", nav.study);
    if (nav.status) p.set("status", nav.status);
    if (nav.q) p.set("q", nav.q);
    if (nav.page > 1) p.set("page", String(nav.page));
    const url = window.location.pathname + (p.toString() ? "?" + p : "");
    if (replace) window.history.replaceState(null, "", url);
    else window.history.pushState(null, "", url);
}

export default function App() {
    const [nav, setNav] = useState(readUrl);
    // go() is called from timers (the search debounce) as well as clicks, so it
    // must build on the latest location, not the one its render saw.
    const navRef = useRef(nav);
    const [me, setMe] = useState(null);
    const [list, setList] = useState(null);
    const [listError, setListError] = useState("");
    const [retry, setRetry] = useState(0);
    const latestList = useLatest();

    useEffect(() => {
        const onPop = () => {
            navRef.current = readUrl();
            setNav(navRef.current);
        };
        window.addEventListener("popstate", onPop);
        return () => window.removeEventListener("popstate", onPop);
    }, []);

    function go(patch, replace) {
        const next = { ...navRef.current, ...patch };
        navRef.current = next;
        writeUrl(next, replace);
        setNav(next);
    }

    function loadList() {
        api.me().then(setMe).catch(() => {});
        latestList(api.studies(nav.q, nav.page, PAGE_SIZE))
            .then((r) => {
                if (!r) return;
                setList(r.value);
                setListError("");
            })
            .catch((e) => setListError(e.message));
    }

    usePoll(loadList, REFRESH_MS, [nav.q, nav.page, retry]);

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
            <main>
                <StudyList
                    list={list}
                    error={listError}
                    onRetry={() => setRetry((n) => n + 1)}
                    q={nav.q}
                    selectedId={nav.study}
                    onSearch={(q) => go({ q, page: 1 }, true)}
                    onPage={(page) => go({ page })}
                    onSelect={(study) => go({ study, status: null })}
                />
                <section className="detail">
                    {nav.study ? (
                        <StudyPage key={nav.study} studyId={nav.study} status={nav.status} onStatus={(status) => go({ status })} onChanged={loadList} />
                    ) : (
                        <p className="state">Pick a study to see its responses.</p>
                    )}
                </section>
            </main>
        </div>
    );
}
