import { useEffect, useRef } from "react";

// Numbers on screen are never more than ~15 s old (12 s + a slow answer).
export const REFRESH_MS = 12000;

// Calls load() after `firstDelay` ms (default: now), then every `ms` while the
// tab is visible, and right away when it becomes visible again. A tab nobody
// looks at asks nothing. Pass a firstDelay when cached data is still fresh,
// so the next request comes when that data is `ms` old, not straight away.
export function usePoll(load, ms, deps, firstDelay = 0) {
    useEffect(() => {
        let first = null;
        let timer = null;
        function schedule(delay) {
            clearTimeout(first);
            clearInterval(timer);
            first = timer = null;
            if (document.hidden) return;
            first = setTimeout(() => {
                load();
                timer = setInterval(load, ms);
            }, delay);
        }
        function onVisibility() {
            schedule(0);
        }
        schedule(firstDelay);
        document.addEventListener("visibilitychange", onVisibility);
        return () => {
            clearTimeout(first);
            clearInterval(timer);
            document.removeEventListener("visibilitychange", onVisibility);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, deps);
}

// Wraps a request so that only the answer to the latest call for the same
// `key` is used: an answer that arrives after a newer request for that key
// started (a refresh after a change) is dropped. Answers for other keys are
// kept. latest.dropAll() drops every answer still on its way.
export function useLatest() {
    const state = useRef({ gen: 0, seq: {} });
    useEffect(() => () => {
        state.current.gen++; // unmounted: drop everything still on its way
    }, []);
    function latest(promise, key = "") {
        const s = state.current;
        const gen = s.gen;
        const mine = (s.seq[key] = (s.seq[key] || 0) + 1);
        const current = () => s.gen === gen && s.seq[key] === mine;
        return promise.then(
            (value) => (current() ? { value } : null),
            (error) => {
                if (current()) throw error;
                return null;
            }
        );
    }
    latest.dropAll = () => {
        state.current.gen++;
    };
    return latest;
}
