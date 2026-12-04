# Preserve the literal values when GNU Make exports command-line variables.
override VPS := $(value VPS)
override ASK_BECOME_PASS := $(value ASK_BECOME_PASS)
export VPS ASK_BECOME_PASS

.PHONY: deploy
deploy:
	@set -eu; \
	case "$$VPS" in \
		@*|*@|*@*@*|-*|*@-*|*[!A-Za-z0-9_.@-]*) valid=0 ;; \
		*@*) valid=1 ;; \
		*) valid=0 ;; \
	esac; \
	if [ "$$valid" = 0 ]; then \
		printf '%s\n' 'Выполните make deploy VPS=user@host, указав SSH-адрес.' >&2; \
		exit 2; \
	fi; \
	set --; \
	case "$$ASK_BECOME_PASS" in \
		1) set -- --ask-become-pass ;; \
		''|0) ;; \
		*) printf '%s\n' 'Укажите для ASK_BECOME_PASS значение 0 или 1.' >&2; exit 2 ;; \
	esac; \
	if ! command -v ansible-playbook >/dev/null 2>&1; then \
		printf '%s\n' 'Установите Ansible на компьютер, с которого запускаете make deploy.' >&2; \
		exit 127; \
	fi; \
	exec ansible-playbook -i "$$VPS," deploy/ansible/deploy.yml "$$@"
