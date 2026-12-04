import { Head, Link } from '@inertiajs/react';
import { useSession } from '../../account/session';
import AppShell from '../../layouts/AppShell';
import banner from './chat-banner.svg';
import { ChatListPanel } from './ChatListPanel';
import { useChatList } from './useChatList';

const plural = new Intl.PluralRules('ru-RU');
const countFormat = new Intl.NumberFormat('ru-RU');
const chatWords = { one: 'чат', few: 'чата', many: 'чатов', other: 'чата', zero: 'чатов', two: 'чата' };

export default function ChatListIndex() {
    const { generation } = useSession();
    const list = useChatList();
    const total = list.rows.length;

    return (
        <AppShell
            requiresSession
            status={list.connected ? 'В сети' : 'Без связи · Обновления при подключении'}
        >
            <Head title="Список чатов" />
            <div className="chat-list">
                <div className="chat-list-banner-edge">
                    <section className="chat-list-banner" aria-labelledby="chat-list-title">
                        <h1 id="chat-list-title">Список чатов</h1>
                        {(list.status === 'ready' || total > 0) && (
                            <p>{countFormat.format(total)} {chatWords[plural.select(total)]}</p>
                        )}
                        <img className="chat-list-art" src={banner} alt="" />
                    </section>
                </div>
                <div className="chat-list-columns">
                    <ChatListPanel key={generation} list={list} />
                    <aside className="chat-list-panel" aria-labelledby="chat-list-actions-title">
                        <h2 id="chat-list-actions-title">Действия</h2>
                        <div className="chat-list-actions">
                            <Link className="chat-list-action chat-list-action-primary" href="/groups/new">
                                Создать группу <span aria-hidden="true">›</span>
                            </Link>
                            <Link className="chat-list-action" href="/search">
                                Найти человека <span aria-hidden="true">›</span>
                            </Link>
                            <Link className="chat-list-action" href="/settings">
                                Настройки профиля <span aria-hidden="true">›</span>
                            </Link>
                        </div>
                    </aside>
                </div>
            </div>
        </AppShell>
    );
}
