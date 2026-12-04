import { getSessionSnapshot, invalidateSession } from './session';

interface RequestOptions {
    method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
    body?: unknown;
    csrfToken?: string;
    access?: 'session' | 'public';
    signal?: AbortSignal;
}

export class ApiError extends Error {
    constructor(public readonly status: number, public readonly code: string) {
        super(code);
        this.name = 'ApiError';
    }
}

export class StaleSessionError extends Error {
    constructor() {
        super('Сеанс изменился.');
        this.name = 'StaleSessionError';
    }
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
    const { method = 'GET', body, csrfToken, access = 'session', signal } = options;
    const { session, generation } = getSessionSnapshot();
    const headers = new Headers({ Accept: 'application/json' });
    if (method !== 'GET') headers.set('X-CSRF-TOKEN', session?.csrf_token ?? csrfToken ?? '');
    if (body !== undefined) headers.set('Content-Type', 'application/json');

    const verifyCurrent = () => {
        signal?.throwIfAborted();
        if (getSessionSnapshot().generation !== generation) throw new StaleSessionError();
    };
    try {
        const response = await fetch(path, {
            method,
            headers,
            body: body === undefined ? undefined : JSON.stringify(body),
            cache: 'no-store',
            credentials: 'same-origin',
            signal,
        });
        verifyCurrent();
        if (response.status === 204) return undefined as T;
        const data = await response.json();
        verifyCurrent();
        if (!response.ok) throw new ApiError(response.status, data?.error?.code ?? 'temporarily_unavailable');
        return data;
    } catch (error) {
        verifyCurrent();
        if (access === 'session' && error instanceof ApiError &&
            error.status === 401 && error.code === 'unauthenticated') {
            invalidateSession();
        }
        throw error;
    }
}
