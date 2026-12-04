import type { Person } from './session';

export interface Settings {
    handle: string;
    display_name: string;
    about: string;
    visibility: 'self' | 'everyone' | 'shared_groups';
}

export const handlePattern = /^@[a-z0-9][A-Za-z0-9_-]*$/u;

export function profilePath(handle: string) {
    return '/people/' + encodeURIComponent(handle);
}

export function profileApiPath(handle: string) {
    return '/api/profiles/' + encodeURIComponent(handle);
}

export function personName(person: Person) {
    return 'display_name' in person ? person.display_name || person.handle : person.handle;
}
