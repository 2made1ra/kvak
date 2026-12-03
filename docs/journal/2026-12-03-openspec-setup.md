# Версия OpenSpec и исходный процесс Merlo

**Что и зачем.** [Проектная команда](../../scripts/openspec) вызывает OpenSpec 2.3.0, чтобы CLI соответствовал установленным навыкам. В [настройках OpenSpec](../../openspec/config.yaml) закреплены русский язык артефактов и согласование сценариев перед кодом. Исходный процесс Merlo сохранён в [отдельном архиве с указателем](../workflows/merlo/README.md), чтобы разбирать его при адаптации, сохраняя оригинал.

**Как найти изменение.** Версию можно проверить командой `./scripts/openspec --version`, состав архива — командой `tar -tzf docs/workflows/merlo/merlo-openspec.tar.gz`. На момент записи файлы находятся в рабочем дереве. После фиксации историю покажет `git log --oneline -- scripts/openspec openspec/config.yaml docs/workflows/merlo`.
