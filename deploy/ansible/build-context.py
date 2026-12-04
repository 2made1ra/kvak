import hashlib
import os
from pathlib import Path, PurePosixPath
import stat
import subprocess
import sys
import tarfile


ROOT_FILES = {
    ".dockerignore", "Dockerfile", "compose.vps.yaml", "go.mod", "go.sum",
    "main.go", "package.json", "package-lock.json", "tsconfig.json", "vite.config.ts",
}
SOURCE_DIRECTORIES = {
    "bootstrap", "commands", "database", "handlers", "internal", "jobs", "models",
    "resources", "routes",
}
LOCAL_FILES = {
    ".DS_Store", ".git", ".netrc", ".npmrc", ".pypirc", "id_rsa", "id_ed25519",
}
LOCAL_DIRECTORIES = {".aws", ".cache", ".secrets", ".ssh", "__pycache__", "node_modules", "storage"}


def is_build_input(path):
    if len(path.parts) == 1:
        return path.name in ROOT_FILES
    if path.parts[0] not in SOURCE_DIRECTORIES and path.parts[:2] != ("deploy", "container"):
        return False
    if any(part in LOCAL_DIRECTORIES or part in LOCAL_FILES for part in path.parts):
        return False
    return not path.name.startswith(".env") and path.suffix not in {".key", ".pem", ".p12"}


def archive_context(root, destination):
    entries = subprocess.check_output(
        ["git", "ls-files", "--cached", "--others", "--exclude-standard", "-z"],
        cwd=root,
    ).split(b"\0")
    paths = sorted({PurePosixPath(os.fsdecode(entry)) for entry in entries if entry})
    copied = set()
    with tarfile.open(destination, "w") as archive:
        for path in paths:
            if not is_build_input(path):
                continue
            source = root / path
            try:
                mode = source.lstat().st_mode
            except FileNotFoundError:
                continue
            if not stat.S_ISREG(mode) or source.resolve() != source:
                raise ValueError(f"Ожидался обычный файл в рабочей копии: {path}")
            with source.open("rb") as contents:
                entry = tarfile.TarInfo(path.as_posix())
                entry.size = os.fstat(contents.fileno()).st_size
                entry.mode = 0o755 if mode & stat.S_IXUSR else 0o644
                archive.addfile(entry, contents)
            copied.add(path.as_posix())
    missing = sorted(ROOT_FILES - copied)
    if missing or not any(path.startswith("deploy/container/") for path in copied):
        raise ValueError("Не хватает файлов для Docker Compose: " + ", ".join(missing or ["deploy/container/"]))
    with destination.open("rb") as archive:
        digest = hashlib.sha256()
        for chunk in iter(lambda: archive.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


if __name__ == "__main__":
    try:
        print(archive_context(Path(sys.argv[1]).resolve(), Path(sys.argv[2])))
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        sys.exit(f"Не удалось упаковать рабочую копию. {error}")
