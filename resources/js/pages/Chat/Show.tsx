import { Head, Link } from '@inertiajs/react';
import { useLayoutEffect, useRef, useState } from 'react';
import { useSession, type Session } from '../../account/session';
import GroupRevoked from '../../components/GroupRevoked';
import AppShell from '../../layouts/AppShell';
import { useSessionSignals } from '../../realtime/session';
import { ChatListPanel } from '../ChatList/ChatListPanel';
import { useChatList, type ChatRow } from '../ChatList/useChatList';
import { personName } from './contract';
import GroupRoster from './GroupRoster';
import Transcript, { type TranscriptRow } from './Transcript';
import { useHistory } from './useHistory';
import './chat.css';

export default function Show({ chat_id: chatId }: { chat_id: string }) {
    const { session, generation } = useSession();
    return (
        <AppShell requiresSession>
            {session && <Chat key={`${generation}:${chatId}`} chatId={chatId} generation={generation} session={session} />}
        </AppShell>
    );
}

function Chat({ chatId, generation, session }: { chatId: string; generation: number; session: Session }) {
    const signals = useSessionSignals(session);
    const [row, setRow] = useState<ChatRow>();
    const latestRow = useRef<ChatRow | undefined>(undefined);
    const [draft, setDraft] = useState('');
    const list = useChatList({
        onSnapshot(rows) {
            const match = rows.find((entry) => entry.chat_id === chatId);
            if (!match) {
                history.loseAccess();
                return;
            }
            latestRow.current = match;
            setRow(match);
        },
    });
    const history = useHistory(
        chatId,
        session,
        generation,
        signals,
        () => list.revokeChat(chatId),
        () => latestRow.current?.kind === 'group',
    );

    const revoked = history.access === 'revoked';
    const unavailable = history.access === 'unavailable';
    const open = history.access === 'open' && row !== undefined;
    useLayoutEffect(() => {
        if (open) history.markDisplayed(history.messages);
    });
    const title = (!open && !revoked) || !row ? 'Переписка' : row.kind === 'group'
        ? `Группа №${chatId}`
        : personName(row.peer);
    const byOperation = new Map(history.pending.map((operation) => [operation.operation_id, operation]));
    const rows: TranscriptRow[] = history.messages.map((message) => {
        const pending = message.operation_id ? byOperation.get(message.operation_id) : undefined;
        if (message.operation_id) byOperation.delete(message.operation_id);
        return {
            key: message.operation_id ?? message.seq,
            seq: message.seq,
            own: message.author.handle === session.handle,
            author: message.author,
            body: message.body,
            createdAt: message.created_at,
            operationId: message.operation_id,
            pending: pending?.status === 'pending',
            error: pending?.error,
        };
    });
    for (const operation of byOperation.values()) {
        rows.push({
            key: operation.operation_id,
            operationId: operation.operation_id,
            own: true,
            author: { handle: session.handle },
            body: operation.body,
            pending: operation.status === 'pending',
            error: operation.error,
        });
    }

    function sendDraft() {
        if (open && history.send(draft)) setDraft('');
    }

    const composer = (
        <form className="chat-composer" onSubmit={(event) => { event.preventDefault(); sendDraft(); }}>
            <label htmlFor="chat-draft">Новое сообщение</label>
            <textarea id="chat-draft" value={draft} disabled={!open} rows={2}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                        event.preventDefault();
                        sendDraft();
                    }
                }}
            />
            <div className="chat-compose-actions">
                <span><kbd>Enter</kbd> — отправить</span>
                <button className="chat-submit" type="submit" disabled={!open || !draft}>Отправить</button>
            </div>
        </form>
    );

    return (
        <section className="chat-page" data-kind={open || revoked ? row?.kind : undefined}>
            <Head title={title} />
            <nav className="chat-crumb" aria-label="Путь к чату">
                <Link href="/chats">Чаты</Link>
                <span aria-hidden="true">›</span>
                <span aria-current="page">{title}</span>
            </nav>
            <header className="chat-hero">
                <h1>{title}</h1>
            </header>
            {revoked && <GroupRevoked />}
            {unavailable && <p className="chat-notice" role="alert">Чат недоступен</p>}
            <div className="chat-workspace">
                <div className="chat-main">
                    {(!open && !revoked && !unavailable) && (
                        <p className="chat-notice" role="status">
                            {history.historyError || (signals.connected ? 'Загружаем переписку…' : 'Подключаемся к переписке…')}
                        </p>
                    )}
                    {(open || revoked) && (
                        <section className="chat-panel" aria-labelledby="chat-history">
                            <div className="chat-panel-head">
                                <h2 id="chat-history">Переписка</h2>
                                {(row?.kind === 'group' || revoked) && (
                                    <button className="chat-tool" type="button"
                                        disabled={!open || !signals.connected || !history.before || history.earlier}
                                        onClick={() => void history.loadEarlier()}
                                    >
                                        {history.earlier ? 'Загружаем…' : 'Ранние сообщения'}
                                    </button>
                                )}
                            </div>
                            <Transcript rows={rows} actionsDisabled={!open} onRetry={history.retry} />
                            {open && (
                                <p className="chat-feed-status" role="status">
                                    {history.historyError || (history.recovering ? 'Обновляем историю' : history.earlierError)}
                                </p>
                            )}
                            {row?.kind === 'direct' && composer}
                        </section>
                    )}
                </div>
                <aside className="chat-rail" aria-label="Сведения о чате и список чатов">
                    {open && row?.kind === 'direct' && (
                        <section className="chat-panel">
                            <div className="chat-panel-head"><h2>Собеседник</h2></div>
                            <div className="chat-rail-body">
                                <div className="chat-contact">
                                    <div className="chat-avatar" aria-hidden="true">{row.peer.handle.slice(1, 3)}</div>
                                    <div><strong>{personName(row.peer)}</strong>
                                        {personName(row.peer) !== row.peer.handle && <div className="chat-handle">{row.peer.handle}</div>}
                                    </div>
                                </div>
                                <Link className="chat-tool" href={`/people/${encodeURIComponent(row.peer.handle)}`}>Открыть профиль</Link>
                            </div>
                        </section>
                    )}
                    {open && row?.kind === 'group' && (
                        <GroupRoster chatId={chatId} signals={signals} onRevoked={history.loseAccess} />
                    )}
                    {open && row?.kind === 'direct' && (
                        <section className="chat-panel">
                            <div className="chat-panel-head"><h2>История</h2></div>
                            <div className="chat-rail-body">
                                <button className="chat-tool" type="button"
                                    disabled={!signals.connected || !history.before || history.earlier}
                                    onClick={() => void history.loadEarlier()}
                                >
                                    {history.earlier ? 'Загружаем…' : 'Загрузить раньше'}
                                </button>
                            </div>
                        </section>
                    )}
                    <ChatListPanel list={list} activeChatId={chatId} />
                </aside>
            </div>
            {(open || revoked) && row?.kind === 'group' && composer}
            <footer className="chat-connection" role="status">
                <span aria-hidden="true" data-connected={signals.connected} />
                {signals.connected ? 'Связь установлена' : 'Связь прервана. Подключаемся…'}
            </footer>
        </section>
    );
}
