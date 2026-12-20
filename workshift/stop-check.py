#!/usr/bin/env python3
"""Stop hook: runs workshift/check.sh before Claude ends a turn in a session that edited this repo.

Works from any start folder, because CRM sessions start in ~/Projekty. Skips sessions that did not
edit code here, and code that already passed. Exit 2 sends the failures back to Claude, at most
MAX_TRIES times, then the turn ends with a visible warning. A broken hook never blocks.
Off switch: touch ~/.claude/state/crm-check-off
"""
import hashlib
import json
import os
import re
import signal
import subprocess
import sys

MAX_TRIES = 3
TIMEOUT_S = 240
STATE = os.environ.get("CRM_CHECK_STATE") or os.path.expanduser("~/.claude/state/crm-check")
OFF = os.path.expanduser("~/.claude/state/crm-check-off")
CHECK = "workshift/check.sh"
CODE = ["apps", "packages", "tools", "package.json", "bun.lock", "turbo.json", "biome.jsonc", ".oxlintrc.json"]


def git(root, *args):
    return subprocess.run(["git", "-C", root, *args], capture_output=True, check=True).stdout


def edited_roots(transcript):
    files = set()
    with open(transcript, encoding="utf-8", errors="replace") as f:
        for line in f:
            if '"tool_use"' not in line:
                continue
            try:
                content = (json.loads(line).get("message") or {}).get("content")
            except ValueError:
                continue
            for part in content if isinstance(content, list) else []:
                if part.get("type") == "tool_use" and part.get("name") in ("Edit", "Write", "MultiEdit"):
                    path = (part.get("input") or {}).get("file_path", "")
                    if re.search(r"/(apps|packages|tools)/|/(package\.json|turbo\.json|biome\.jsonc)$", path):
                        files.add(path)
    roots = set()
    for folder in {os.path.dirname(p) for p in files}:
        while folder not in ("/", ""):
            if os.path.isfile(os.path.join(folder, CHECK)):
                roots.add(os.path.realpath(folder))
                break
            folder = os.path.dirname(folder)
    return sorted(roots)


def fingerprint(root):
    h = hashlib.sha256()
    h.update(git(root, "ls-files", "-s", "--", *CODE))
    h.update(git(root, "diff", "--", *CODE))
    for name in git(root, "ls-files", "-z", "--others", "--exclude-standard", "--", *CODE).split(b"\0"):
        path = os.path.join(root, os.fsdecode(name))
        if name and os.path.isfile(path):
            h.update(name)
            with open(path, "rb") as f:
                h.update(f.read())
    return h.hexdigest()


def run_check(root):
    p = subprocess.Popen(["bash", CHECK], cwd=root, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                         start_new_session=True)
    try:
        out, _ = p.communicate(timeout=TIMEOUT_S)
        return p.returncode, out.decode("utf-8", "replace")
    except subprocess.TimeoutExpired:
        os.killpg(p.pid, signal.SIGKILL)
        p.communicate()
        return None, ""


def warn(text):
    print(json.dumps({"systemMessage": text}, ensure_ascii=False))


def check(root, session):
    os.makedirs(STATE, exist_ok=True)
    key = hashlib.sha256(root.encode()).hexdigest()[:12]
    done = os.path.join(STATE, key + ".done")
    tries_file = os.path.join(STATE, f"{key}-{session}.tries")

    now = fingerprint(root)
    if os.path.exists(done) and open(done).read() == now:
        return 0

    code, out = run_check(root)
    if code is None or code not in (0, 1):
        why = f"przekroczył {TIMEOUT_S} s" if code is None else f"nie uruchomił się (kod {code})"
        warn(f"CRM: {CHECK} {why}. Kod nie został sprawdzony.")
        return 0

    tries = int(open(tries_file).read()) if os.path.exists(tries_file) else 0
    if code == 0 or tries >= MAX_TRIES:
        with open(done, "w") as f:
            f.write(now)
        if os.path.exists(tries_file):
            os.remove(tries_file)
        if code:
            warn(f"CRM: {CHECK} nadal nie przechodzi po {MAX_TRIES} próbach. Nie wypychaj tego kodu.")
        return 0

    with open(tries_file, "w") as f:
        f.write(str(tries + 1))
    tail = "\n".join(out.splitlines()[-80:])[-8000:]
    print(f"{tail}\n\nChecks failed in {root} (attempt {tries + 1} of {MAX_TRIES}). Fix the cause and finish again. "
          "Do not weaken or skip a test to pass. If a check itself is wrong, or the failure is not from this "
          f"session, say so and say what blocks you. Run it yourself: bash {root}/{CHECK}", file=sys.stderr)
    return 2


def main():
    if os.path.exists(OFF):
        return 0
    data = json.load(sys.stdin)
    session = re.sub(r"[^\w-]", "", data.get("session_id") or "none")
    return max([check(root, session) for root in edited_roots(data["transcript_path"])] or [0])


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as error:
        warn(f"CRM: hook sprawdzający kod nie zadziałał ({error}). Kod nie został sprawdzony.")
        sys.exit(0)
