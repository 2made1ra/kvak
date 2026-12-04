import base64
import fcntl
import hashlib
import os
from pathlib import Path
import re
import secrets
import shutil
import subprocess
import sys
import tarfile
import tempfile
import time
from urllib.error import URLError
from urllib.request import build_opener, ProxyHandler, Request


APP_IMAGE = "kvak-vps-app"
SECRET_NAMES = {"APP_KEY", "POSTGRES_PASSWORD", "REVERB_APP_KEY", "REVERB_APP_SECRET"}


def write_env(path, values):
    content = "".join(f"{key}={value}\n" for key, value in values.items())
    if path.exists() and path.read_text() == content:
        return
    with tempfile.NamedTemporaryFile(mode="w", dir=path.parent, delete=False) as file:
        pending = Path(file.name)
        file.write(content)
    try:
        pending.replace(path)
    finally:
        pending.unlink(missing_ok=True)


def read_env(path):
    if path.is_symlink() or (path.exists() and not path.is_file()):
        raise ValueError("Файл .env должен быть обычным файлом.")
    if not path.exists():
        write_env(path, {
            "APP_KEY": "base64:" + base64.b64encode(secrets.token_bytes(32)).decode("ascii"),
            "POSTGRES_PASSWORD": secrets.token_hex(32),
            "REVERB_APP_KEY": secrets.token_hex(16),
            "REVERB_APP_SECRET": secrets.token_hex(32),
        })
    path.chmod(0o600)
    values = dict(line.split("=", 1) for line in path.read_text().splitlines() if "=" in line)
    if not all(values.get(name) for name in SECRET_NAMES):
        raise ValueError("В существующем файле .env отсутствуют ключи или пароль PostgreSQL.")
    return values


def prepare_release(releases, archive, digest):
    releases.mkdir(mode=0o700, exist_ok=True)
    release = releases / digest
    if release.is_dir():
        archive.unlink(missing_ok=True)
        return release
    with archive.open("rb") as contents:
        actual = hashlib.sha256()
        for chunk in iter(lambda: contents.read(1024 * 1024), b""):
            actual.update(chunk)
        if actual.hexdigest() != digest:
            raise ValueError("Контрольная сумма загруженного архива отличается.")
        contents.seek(0)
        with tempfile.TemporaryDirectory(dir=releases, prefix=".unpack-") as pending_name:
            pending = Path(pending_name) / "release"
            pending.mkdir()
            with tarfile.open(fileobj=contents, mode="r:") as bundle:
                for entry in bundle:
                    target = pending / entry.name
                    if not entry.isfile() or not target.resolve().is_relative_to(pending.resolve()):
                        raise ValueError("Архив содержит путь вне рабочей копии или специальный файл.")
                    target.parent.mkdir(parents=True, exist_ok=True)
                    with bundle.extractfile(entry) as source, target.open("xb") as output:
                        shutil.copyfileobj(source, output)
                    target.chmod(0o755 if entry.mode & 0o100 else 0o644)
            pending.rename(release)
    archive.unlink()
    return release


def check_health(host, port):
    authority = host if port == 80 else f"{host}:{port}"
    request = Request(f"http://127.0.0.1:{port}/up", headers={"Host": authority})
    opener = build_opener(ProxyHandler({}))
    for attempt in range(12):
        try:
            with opener.open(request, timeout=3) as response:
                if response.status == 200:
                    return
        except (OSError, URLError):
            pass
        if attempt < 11:
            time.sleep(2)
    raise ValueError(f"Проверка http://{authority}/up через прокси не вернула HTTP 200.")


def deploy(root, project, archive, digest, host, port):
    if root.is_symlink() or root.stat().st_mode & 0o077:
        raise ValueError("Каталог выкладки должен быть закрыт для других пользователей.")
    if not re.fullmatch(r"[a-z0-9][a-z0-9_-]*", project):
        raise ValueError("Недопустимое имя проекта Docker Compose.")
    if not re.fullmatch(r"[a-f0-9]{64}", digest):
        raise ValueError("Недопустимая контрольная сумма архива.")
    if not re.fullmatch(r"[a-zA-Z0-9](?:[a-zA-Z0-9.-]*[a-zA-Z0-9.])?", host) or not 1 <= port <= 65535:
        raise ValueError("Укажите имя хоста или IPv4 и порт от 1 до 65535.")

    with (root / ".deploy.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        release = prepare_release(root / "releases", archive, digest)
        env_path = root / ".env"
        saved = read_env(env_path)
        tag = hashlib.sha256(f"{digest}\n{host}\n{port}\n{saved['REVERB_APP_KEY']}".encode()).hexdigest()
        release_env = {
            **saved, "KVAK_IMAGE_TAG": tag, "KVAK_PUBLIC_HOST": host, "KVAK_HTTP_PORT": str(port),
        }
        env = {**os.environ, **release_env}
        compose = [
            "docker", "compose", "--project-name", project, "--env-file", str(env_path),
            "--file", str(release / "compose.vps.yaml"),
        ]
        running_database = subprocess.check_output(
            [*compose, "ps", "--status", "running", "--quiet", "postgres"], env=env,
        ).strip()
        image_exists = subprocess.run(
            ["docker", "image", "inspect", f"{APP_IMAGE}:{tag}"],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        ).returncode == 0
        current = root / "current"
        changed = saved.get("KVAK_IMAGE_TAG") != tag or not image_exists or current.resolve() != release.resolve()
        if not image_exists:
            subprocess.run([*compose, "build", "web"], env=env, check=True)
        wait = ["up", "--detach", "--wait", "--wait-timeout", "90"]
        subprocess.run([*compose, *wait, "postgres"], env=env, check=True)
        if changed or not running_database:
            subprocess.run([*compose, "run", "--rm", "--no-deps", "migrate"], env=env, check=True)
        subprocess.run([*compose, *wait, "--no-deps", "--no-build", "web", "reverb", "worker"], env=env, check=True)
        subprocess.run([*compose, *wait, "--no-deps", "--no-build", "proxy"], env=env, check=True)
        check_health(host, port)

        write_env(env_path, release_env)
        if current.resolve() != release.resolve():
            pending = root / ".current"
            pending.unlink(missing_ok=True)
            pending.symlink_to(release.relative_to(root))
            pending.replace(current)
        print("KVAK_DEPLOY_CHANGED" if changed else "KVAK_DEPLOY_CURRENT")


if __name__ == "__main__":
    try:
        root, project, archive, checksum, host, port = sys.argv[1:]
        deploy(Path(root), project, Path(archive), checksum, host, int(port))
    except subprocess.CalledProcessError as error:
        sys.exit(f"Docker завершил команду с ошибкой (код {error.returncode}). Подробности выше.")
    except (OSError, ValueError, tarfile.TarError) as error:
        sys.exit(f"Выкладка прервана. {error}")
