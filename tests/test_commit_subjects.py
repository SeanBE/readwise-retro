import pytest
from commit_subjects import problems, subject_of


@pytest.mark.parametrize(
    "subject",
    [
        "add a hook",
        "x" * 72,
        "`just dev` picks free ports",
        "Merge branch 'main' into topic",
        'Revert "Rename browser tab title."',
        "fixup! " + "x" * 72,
        "squash! Old subject.",
    ],
)
def test_accepted(subject):
    assert problems(subject) == []


@pytest.mark.parametrize(
    ("subject", "problem"),
    [
        ("Add a hook", "uppercase"),
        ("Émile's hook", "uppercase"),
        ("add a hook.", "period"),
        ("x" * 73, "73 characters"),
        ("Merged the hooks", "uppercase"),
    ],
)
def test_rejected(subject, problem):
    [found] = problems(subject)
    assert problem in found


def test_subject_skips_blank_lines_and_editor_comments():
    assert subject_of("\n# On branch x\nadd a hook\n\nWhy.\n") == "add a hook"
