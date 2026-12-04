export default function GroupRevoked() {
    return (
        <div
            role="alert"
            className="border border-[#986469] border-l-4 border-l-[#a7282b] bg-[#f9ecec] px-3 py-2.5 text-[#552b35]"
        >
            <h2 className="font-bold">Вас исключили из группы</h2>
            <p>Можно дочитать уже загруженные сообщения. Загрузка истории и отправка недоступны.</p>
        </div>
    );
}
