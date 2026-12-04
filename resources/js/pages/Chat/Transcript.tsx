import { Link } from '@inertiajs/react';
import { Component, createRef, type RefObject } from 'react';
import type { Person } from '../../account/session';
import { compareSeq, personName } from './contract';

export interface TranscriptRow {
    key: string;
    seq?: string;
    own: boolean;
    author: Person;
    body: string;
    createdAt?: string;
    pending?: boolean;
    error?: string;
    operationId?: string;
}

interface Props {
    rows: TranscriptRow[];
    actionsDisabled: boolean;
    onRetry: (operationId: string) => void;
}

type Anchor = { bottom: true } | { bottom: false; key?: string; offset: number };
const clock = new Intl.DateTimeFormat('ru', { hour: '2-digit', minute: '2-digit' });
const calendar = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long', year: 'numeric' });

export default class Transcript extends Component<Props, { unread: number }, Anchor> {
    state = { unread: 0 };
    readonly viewport: RefObject<HTMLDivElement | null> = createRef<HTMLDivElement>();

    componentDidMount() {
        this.scrollToEnd();
    }

    getSnapshotBeforeUpdate(previous: Props): Anchor {
        const viewport = this.viewport.current;
        if (!viewport) return { bottom: true };
        const firstBefore = previous.rows.find((row) => row.seq)?.seq;
        const firstAfter = this.props.rows.find((row) => row.seq)?.seq;
        const prepended = firstBefore && firstAfter && compareSeq(firstAfter, firstBefore) < 0;
        if (!prepended && this.atBottom(viewport)) return { bottom: true };
        const top = viewport.getBoundingClientRect().top;
        const row = Array.from(viewport.querySelectorAll<HTMLElement>('[data-message-key]'))
            .find((item) => item.getBoundingClientRect().bottom > top);
        return {
            bottom: false,
            key: row?.dataset.messageKey,
            offset: row ? row.getBoundingClientRect().top - top : 0,
        };
    }

    componentDidUpdate(previous: Props, _state: { unread: number }, anchor: Anchor) {
        const viewport = this.viewport.current;
        if (!viewport) return;
        if (anchor.bottom) {
            this.scrollToEnd();
            return;
        }
        if (anchor.key) {
            const row = viewport.querySelector<HTMLElement>(`[data-message-key="${CSS.escape(anchor.key)}"]`);
            if (row) {
                viewport.scrollTop += row.getBoundingClientRect().top
                    - viewport.getBoundingClientRect().top - anchor.offset;
            }
        }
        const last = previous.rows.findLast((row) => row.seq)?.seq;
        if (last === undefined || previous.rows === this.props.rows) return;
        const added = this.props.rows.filter((row) => row.seq && compareSeq(row.seq, last) > 0).length;
        if (added) this.setState(({ unread }) => ({ unread: unread + added }));
    }

    atBottom(viewport: HTMLDivElement) {
        return viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight <= 8;
    }

    scrollToEnd = () => {
        const viewport = this.viewport.current;
        if (viewport) viewport.scrollTop = viewport.scrollHeight;
        if (this.state.unread) this.setState({ unread: 0 });
    };

    clearUnread = () => {
        const viewport = this.viewport.current;
        if (viewport && this.state.unread && this.atBottom(viewport)) this.setState({ unread: 0 });
    };

    render() {
        let previousDate = '';
        return (
            <>
                <div
                    className="chat-transcript"
                    role="region"
                    aria-label="История переписки"
                    tabIndex={0}
                    onScroll={this.clearUnread}
                    ref={this.viewport}
                >
                    {this.props.rows.length === 0 && <p className="chat-empty">Сообщений пока нет.</p>}
                    <ol>
                        {this.props.rows.map((row) => {
                            const date = row.createdAt ? calendar.format(new Date(row.createdAt)) : '';
                            const showDate = date && previousDate !== date;
                            const retryId = row.error ? row.operationId : undefined;
                            previousDate = date;
                            return (
                                <li key={row.key}>
                                    {showDate && <div className="chat-date">{date}</div>}
                                    <article className="chat-message" data-message-key={row.key} data-seq={row.seq} data-own={row.own}>
                                        <div className="chat-avatar" aria-hidden="true">{row.author.handle.slice(1, 3)}</div>
                                        <div className="chat-message-content">
                                            <header>
                                                <Link href={`/people/${encodeURIComponent(row.author.handle)}`}>
                                                    {personName(row.author)}
                                                </Link>
                                                {row.createdAt && <time dateTime={row.createdAt}>{clock.format(new Date(row.createdAt))}</time>}
                                            </header>
                                            <p>{row.body}</p>
                                            {(row.pending || row.error || row.own) && (
                                                <div className={`chat-send-status${row.error ? ' chat-send-error' : ''}`} role={row.pending || row.error ? 'status' : undefined}>
                                                    {row.error || (row.pending ? 'Ожидает подтверждения' : 'Сохранено')}
                                                    {retryId && !this.props.actionsDisabled && (
                                                        <button type="button" onClick={() => this.props.onRetry(retryId)}>Повторить</button>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    </article>
                                </li>
                            );
                        })}
                    </ol>
                </div>
                <div className="chat-thread-footer">
                    {this.state.unread > 0 && (
                        <button className="chat-tool" type="button" onClick={this.scrollToEnd}>
                            К новым ({this.state.unread})
                        </button>
                    )}
                </div>
            </>
        );
    }
}
