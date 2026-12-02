import {useEffect, useState} from 'react';

import {fetchRouteSource} from './client';

export const POLL_INTERVAL_MS = 60_000;

export const FOCUS_THROTTLE_MS = 10_000;

export type RouteChange = 'newer' | 'gone' | null;

function visible(): boolean {
    return document.visibilityState === 'visible';
}

export function useRouteChange(source: string, version: string | null, loadedAt: number): RouteChange {
    const [change, setChange] = useState<RouteChange>(null);

    useEffect(() => {
        setChange(null);
        if (version === null) {
            return undefined;
        }

        const controller = new AbortController();
        let checkedAt = Date.now();

        const check = async () => {
            checkedAt = Date.now();
            const answer = await fetchRouteSource(source, controller.signal);
            if (controller.signal.aborted) {
                return;
            }
            if (answer.status === 'ready' && answer.doc.version !== version) {
                setChange('newer');
            } else if (answer.status === 'missing') {
                setChange('gone');
            }
        };

        const onReturn = () => {
            if (visible() && Date.now() - checkedAt >= FOCUS_THROTTLE_MS) {
                check();
            }
        };

        const timer = setInterval(() => {
            if (visible()) {
                check();
            }
        }, POLL_INTERVAL_MS);

        window.addEventListener('focus', onReturn);
        document.addEventListener('visibilitychange', onReturn);

        return () => {
            controller.abort();
            clearInterval(timer);
            window.removeEventListener('focus', onReturn);
            document.removeEventListener('visibilitychange', onReturn);
        };
    }, [source, version, loadedAt]);

    return change;
}
