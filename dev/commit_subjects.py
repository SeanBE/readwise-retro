"""Check commit subjects: lowercase first letter, no trailing period, at most 72 characters.

python3 dev/commit_subjects.py --file .git/COMMIT_EDITMSG    (the commit-msg hook)
python3 dev/commit_subjects.py --range origin/main..HEAD     (CI)
"""

import argparse
import subprocess
import sys
from pathlib import Path

MAX_LENGTH = 72
# Written by git (or matched against an existing subject), so not ours to style.
EXEMPT = ("Merge ", "Revert ", "fixup! ", "squash! ")


def subject_of(message):
    """First line that isn't blank or one of the comments git puts in the editor."""
    lines = (line.strip() for line in message.splitlines())
    return next((line for line in lines if line and not line.startswith("#")), "")


def problems(subject):
    if subject.startswith(EXEMPT):
        return []
    found = []
    if subject[:1].isupper():
        found.append("starts with an uppercase letter")
    if subject.endswith("."):
        found.append("ends with a period")
    if len(subject) > MAX_LENGTH:
        found.append(f"is {len(subject)} characters long (max {MAX_LENGTH})")
    return found


def messages_in(revision_range):
    """[(short hash, message)] for the commits in the range."""
    log = subprocess.run(
        ["git", "log", "-z", "--format=%h%n%B", revision_range],
        check=True,
        capture_output=True,
        text=True,
    ).stdout
    return [tuple(entry.split("\n", 1)) for entry in log.split("\0") if entry]


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--file", type=Path, help="file holding one commit message")
    source.add_argument("--range", help="revision range, e.g. origin/main..HEAD")
    args = parser.parse_args()

    if args.file:
        messages = [("commit", args.file.read_text())]
    else:
        messages = messages_in(args.range)
        print(f"Checking {len(messages)} commit(s) in {args.range}")

    failed = False
    for name, message in messages:
        subject = subject_of(message)
        for problem in problems(subject):
            failed = True
            print(f"{name}: subject {problem}: {subject!r}", file=sys.stderr)
    return int(failed)


if __name__ == "__main__":
    sys.exit(main())
