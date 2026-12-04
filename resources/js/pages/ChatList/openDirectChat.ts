import { apiRequest } from '../../account/api';

export async function openDirectChat(handle: string, csrfToken: string, signal?: AbortSignal): Promise<string> {
    const { chat_id } = await apiRequest<{ chat_id: string }>('/api/direct-chats', {
        method: 'POST',
        body: { handle },
        csrfToken,
        signal,
    });
    return chat_id;
}
