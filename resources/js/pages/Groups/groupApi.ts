import { ApiError, apiRequest, StaleSessionError } from '../../account/api';

export interface Roster {
    owner_handle: string;
    member_handles: string[];
}

export function getRoster(path: string, signal: AbortSignal) {
    return apiRequest<Roster>(path, { signal });
}

export function errorCode(error: unknown) {
    if (error instanceof ApiError) {
        return error.code;
    }
    return error instanceof StaleSessionError ? 'session_changed' : 'temporarily_unavailable';
}
