#!/usr/bin/env python3
"""Check publishable files and fetched Git history without uploading source."""

import pathlib
import re
import shutil
import subprocess
import sys
import tempfile


def main():
    root = pathlib.Path(subprocess.check_output(
        ["git", "rev-parse", "--show-toplevel"], text=True
    ).strip())
    if not shutil.which("gitleaks"):
        print("Install the standalone Gitleaks CLI before running this check.", file=sys.stderr)
        return 2

    # Include untracked publishable files, but never copy ignored local secrets.
    names = subprocess.check_output(
        ["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard"], cwd=root
    ).decode().split("\0")
    forbidden_dirs = {"secrets", "backups", "releases", "output", ".gogcli",
                      ".playwright", ".playwright-cli", ".next", "node_modules"}
    forbidden_suffixes = {".pem", ".key", ".p12", ".pfx", ".jks", ".keystore", ".har"}
    private_host = re.compile(r"\b[\w-]+\.tail[a-z0-9]+\.ts\.net\b", re.I)
    issues = []
    copied = 0
    with tempfile.TemporaryDirectory(prefix="ryanos-public-check-") as tmp:
        snapshot = pathlib.Path(tmp)
        for name in sorted(set(names) - {""}):
            relative = pathlib.PurePosixPath(name)
            source = root / name
            if not source.exists():
                continue
            if source.is_symlink():
                issues.append(f"{name}: symlink requires manual publication review")
                continue
            if not source.is_file():
                continue
            env_file = relative.name == ".env" or relative.name.startswith(".env.")
            env_template = relative.name.endswith(".example")
            if (forbidden_dirs.intersection(relative.parts)
                    or relative.suffix.lower() in forbidden_suffixes
                    or (env_file and not env_template)
                    or relative.name in {"local.properties", "auth.json", "credentials.json"}):
                issues.append(f"{name}: private runtime artifact must not be published")
                continue
            data = source.read_bytes()
            try:
                for line, text in enumerate(data.decode("utf-8").splitlines(), 1):
                    if private_host.search(text):
                        issues.append(f"{name}:{line}: private tailnet hostname; use a placeholder")
            except UnicodeDecodeError:
                pass
            target = snapshot / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)
            copied += 1

        if issues:
            print("Publication checks failed (values omitted):", file=sys.stderr)
            print("\n".join(issues), file=sys.stderr)
            return 1

        print(f"Scanning {copied} publishable working files.", flush=True)
        current = subprocess.run([
            "gitleaks", "dir", str(snapshot), "--redact=100", "--no-banner"
        ], cwd=root)
        if current.returncode:
            return current.returncode

    print("Scanning all fetched Git history for credentials.", flush=True)
    return subprocess.run([
        "gitleaks", "git", str(root), "--log-opts=--all", "--redact=100", "--no-banner"
    ], cwd=root).returncode


if __name__ == "__main__":
    sys.exit(main())
