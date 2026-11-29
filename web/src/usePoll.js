import { useEffect, useRef } from "react";

// Numbers on screen are never more than ~15 s old (12 s + a slow answer).
export const REFRESH_MS = 12000;

// Calls load() now and every `ms` while the tab is visible, and right away
// when it becomes visible again. A tab nobody looks at asks nothing.
export function usePoll(load, ms, deps) {
    useEffect(() => {
        let timer = null;
        function schedule() {
            clearInterval(timer);
            timer = document.hidden ? null : setInterval(load, ms);
        }
        function onVisibility() {
            if (!document.hidden) load();
            schedule();
        }
        load();
        schedule();
        document.addEventListener("visibilitychange", onVisibility);
        return () => {
            clearInterval(timer);
            document.removeEventListener("visibilitychange", onVisibility);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, deps);
}

// Wraps a request so that only the answer to the latest call is used: an
// answer that arrives after a newer request started (another study, another
// filter, a refresh after a change) is dropped.
export function useLatest() {
    const seq = useRef(0);
    useEffect(() => () => {
        seq.current++; // unmounted: drop everything still on its way
    }, []);
    return function latest(promise) {
        const mine = ++seq.current;
        return promise.then(
            (value) => (mine === seq.current ? { value } : null),
            (error) => {
                if (mine === seq.current) throw error;
                return null;
            }
        );
    };
}
