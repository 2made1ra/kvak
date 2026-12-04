import type { Person } from '../../account/session';

export interface Message {
    chat_id: string;
    seq: string;
    author: Person;
    body: string;
    created_at: string;
    operation_id?: string;
}

export interface EarlierPage {
    items: Message[];
    next_before: string | null;
}

export interface NewerPage {
    items: Message[];
    through: string;
}

export type LatestPage = EarlierPage & NewerPage;

export function compareSeq(left: string, right: string) {
    return left.length - right.length || (left > right ? 1 : left < right ? -1 : 0);
}

export function personName(person: Person) {
    return ('display_name' in person && person.display_name) || person.handle;
}
