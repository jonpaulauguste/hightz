"""The data jobs' push has to survive a PR being merged while they run."""

import os
import subprocess
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parent.parent / "scripts" / "push_data.sh"
IDENTITY = {
    f"GIT_{role}_{field}": value
    for role in ("AUTHOR", "COMMITTER")
    for field, value in (("NAME", "Test"), ("EMAIL", "test@example.com"))
}
ENV = {
    **os.environ,
    **IDENTITY,
    "PUSH_RETRY_SECONDS": "0",
    "GIT_CONFIG_GLOBAL": os.devnull,
    "GIT_CONFIG_SYSTEM": os.devnull,
}


def git(cwd: Path, *args: str) -> str:
    done = subprocess.run(
        ["git", *args], cwd=cwd, env=ENV, check=True, capture_output=True, text=True
    )
    return done.stdout


def commit(repo: Path, name: str, text: str) -> None:
    (repo / name).write_text(text)
    git(repo, "add", name)
    git(repo, "commit", "-m", f"change {name}")


@pytest.fixture
def clones(tmp_path: Path) -> tuple[Path, Path, Path]:
    """A remote, the job's shallow checkout of it, and somebody else's."""
    remote, job, other = (tmp_path / name for name in ("remote.git", "job", "other"))
    git(tmp_path, "init", "--bare", "-b", "main", str(remote))
    git(tmp_path, "clone", str(remote), str(other))
    git(other, "checkout", "-B", "main")
    commit(other, "data.json", "old\n")
    commit(other, "page.tsx", "old\n")
    git(other, "push", "-u", "origin", "main")
    # Depth 1, like actions/checkout.
    git(tmp_path, "clone", "--depth", "1", remote.as_uri(), str(job))
    return remote, job, other


def push(repo: Path) -> subprocess.CompletedProcess:
    return subprocess.run(
        ["bash", str(SCRIPT)],
        cwd=repo,
        env=ENV,
        check=False,
        capture_output=True,
        text=True,
        timeout=60,
    )


def test_keeps_both_changes_when_main_moved(clones: tuple[Path, Path, Path]) -> None:
    remote, job, other = clones
    commit(job, "data.json", "fresh\n")
    commit(other, "page.tsx", "merged\n")
    git(other, "push")

    result = push(job)

    assert result.returncode == 0, result.stderr
    assert git(remote, "show", "main:data.json") == "fresh\n"
    assert git(remote, "show", "main:page.tsx") == "merged\n"


def test_fails_rather_than_mix_two_versions(clones: tuple[Path, Path, Path]) -> None:
    remote, job, other = clones
    commit(job, "data.json", "fresh\n")
    commit(other, "data.json", "theirs\n")
    git(other, "push")

    assert push(job).returncode != 0
    assert git(remote, "show", "main:data.json") == "theirs\n"
