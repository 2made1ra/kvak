import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { getSessionSnapshot } from '../../account/session';
import { errorCode, getRoster } from './groupApi';
import type { Roster } from './groupApi';

type Access =
    | { status: 'loading' }
    | { status: 'error'; code: string }
    | { status: 'ready'; roster: Roster };

export function useGroupRoster(path: string, generation: number | undefined) {
    const [result, setResult] = useState<{ generation: number; access: Access }>();
    const active = useRef<AbortController | null>(null);

    const refresh = useCallback(() => {
        active.current?.abort();
        const current = getSessionSnapshot();
        if (generation === undefined || generation !== current.generation || !current.session) {
            return;
        }

        const request = new AbortController();
        active.current = request;
        const { signal } = request;
        setResult({ generation, access: { status: 'loading' } });

        void getRoster(path, signal).then((roster) => {
            if (!signal.aborted) {
                setResult({ generation, access: { status: 'ready', roster } });
            }
        }).catch((error: unknown) => {
            if (!signal.aborted) {
                setResult({ generation, access: { status: 'error', code: errorCode(error) } });
            }
        });
    }, [path, generation]);

    useEffect(() => {
        const checkVisiblePage = () => {
            if (document.visibilityState === 'visible') {
                refresh();
            }
        };

        refresh();
        document.addEventListener('visibilitychange', checkVisiblePage);
        return () => {
            active.current?.abort();
            document.removeEventListener('visibilitychange', checkVisiblePage);
        };
    }, [refresh]);

    function updateRoster(roster: Roster) {
        if (generation === getSessionSnapshot().generation) {
            setResult({ generation, access: { status: 'ready', roster } });
        }
    }

    const access: Access = result && result.generation === generation ? result.access : { status: 'loading' };
    return { access, refresh, updateRoster };
}

export function useGroupOperation() {
    const active = useRef<AbortController | null>(null);

    useLayoutEffect(() => () => active.current?.abort(), []);

    return async (operation: (signal: AbortSignal) => Promise<void>) => {
        if (active.current) {
            return;
        }
        const request = new AbortController();
        active.current = request;
        try {
            await operation(request.signal);
        } finally {
            if (active.current === request) {
                active.current = null;
            }
        }
    };
}
