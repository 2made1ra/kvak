import { Link } from '@inertiajs/react';
import { useState } from 'react';
import directAvatar from './avatar-direct.svg';
import groupAvatar from './avatar-group.svg';
import type { Person } from '../../account/session';
import type { ChatListState, ChatRow } from './useChatList';
import './chat-list.css';

interface ChatListPanelProps {
    list: ChatListState;
    activeChatId?: string;
}

type Filter = 'all' | ChatRow['kind'];

const filters: { kind: Filter; label: string }[] = [
    { kind: 'all', label: 'Все' },
    { kind: 'direct', label: 'Личные' },
    { kind: 'group', label: 'Группы' },
];

const clock = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' });
const fullDate = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short' });

function personTitle(person: Person): string {
    return ('display_name' in person && person.display_name) || person.handle;
}

function chatTitle(row: ChatRow): string {
    if (row.kind === 'group') {
        return `Группа №${row.chat_id}`;
    }
    return personTitle(row.peer);
}

function ChatListRow({ row, active }: { row: ChatRow; active: boolean }) {
    const title = chatTitle(row);
    const { last_message: message } = row;
    const author = row.kind === 'group' ? message?.author : undefined;
    const subtitle = row.kind === 'direct'
        ? (title === row.peer.handle ? 'Личный чат' : row.peer.handle)
        : 'Группа';
    const date = message ? new Date(message.created_at) : null;

    return (
        <li>
            <Link
                href={`/chats/${row.chat_id}`}
                className="chat-list-row"
                aria-current={active ? 'page' : undefined}
            >
                <img width="48" height="48" src={row.kind === 'direct' ? directAvatar : groupAvatar} alt="" />
                <span className="chat-list-copy">
                    <span className="chat-list-heading">
                        <strong title={title}>{title}</strong>
                        <small>{subtitle}</small>
                    </span>
                    <span className="chat-list-preview">
                        {author && <span className="chat-list-author">{personTitle(author)}:</span>}
                        <span>{message?.body ?? 'Сообщений пока нет'}</span>
                    </span>
                </span>
                <span>
                    {date && message && (
                        <time dateTime={message.created_at} title={fullDate.format(date)}>{clock.format(date)}</time>
                    )}
                </span>
                <span className="chat-list-go" aria-hidden="true">›</span>
            </Link>
        </li>
    );
}

export function ChatListPanel({ list, activeChatId }: ChatListPanelProps) {
    const [filter, setFilter] = useState<Filter>('all');
    const [query, setQuery] = useState('');
    const search = query.trim().toLocaleLowerCase('ru-RU');
    const matching = list.rows.filter(row => {
        const title = chatTitle(row).toLocaleLowerCase('ru-RU');
        return title.includes(search)
            || (row.kind === 'direct' && row.peer.handle.toLocaleLowerCase('ru-RU').includes(search));
    });
    const directCount = matching.filter(row => row.kind === 'direct').length;
    const counts = { all: matching.length, direct: directCount, group: matching.length - directCount };
    const visible = matching.filter(row => filter === 'all' || row.kind === filter);
    const showEmpty = visible.length === 0 && list.status === 'ready';

    return (
        <section className="chat-list-panel" aria-label="Переписки">
            <h2>Переписки</h2>
            <label className="chat-list-search">
                Поиск по чатам
                <input
                    type="search"
                    placeholder="Название или @ник"
                    value={query}
                    onChange={event => setQuery(event.target.value)}
                />
            </label>
            <div className="chat-list-filters" role="group" aria-label="Фильтр по типу чата">
                {filters.map(({ kind, label }) => (
                    <button key={kind} type="button" aria-pressed={filter === kind} onClick={() => setFilter(kind)}>
                        {label} <span>{counts[kind]}</span>
                    </button>
                ))}
            </div>
            {list.status === 'loading' && list.rows.length === 0
                && <p className="chat-list-message" role="status">Загружаем чаты…</p>}
            {list.status === 'waiting' && list.rows.length === 0
                && <p className="chat-list-message" role="status">Подключаемся для загрузки чатов…</p>}
            {list.status === 'error' && (
                <div className="chat-list-message">
                    <p role="status">Не удалось обновить список чатов.</p>
                    <button className="chat-list-retry" type="button" onClick={list.refresh}>Повторить</button>
                </div>
            )}
            {showEmpty && (
                <p className="chat-list-message" role="status">
                    {list.rows.length
                        ? 'Подходящих чатов нет. Измените поиск или фильтр.'
                        : 'Пока нет чатов. Найдите собеседника или создайте группу.'}
                </p>
            )}
            {visible.length > 0 && (
                <>
                    <ul className="chat-list-rows" aria-label="Чаты по последнему сообщению">
                        {visible.map(row => <ChatListRow key={row.chat_id} row={row} active={row.chat_id === activeChatId} />)}
                    </ul>
                    <p className="chat-list-order">Сначала новые</p>
                </>
            )}
        </section>
    );
}
