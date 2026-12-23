"""Codex and Claude Code must load the same instructions and skills."""

from pathlib import Path

ROOT = Path(__file__).parents[1]


def test_claude_imports_the_canonical_instructions():
    assert "@AGENTS.md" in (ROOT / "CLAUDE.md").read_text().splitlines()


def test_both_agents_see_the_same_skills():
    shared, claude = ROOT / ".agents/skills", ROOT / ".claude/skills"
    names = {p.name for p in shared.iterdir()}
    assert names == {p.name for p in claude.iterdir()}
    for name in names:
        assert (claude / name).resolve() == (shared / name).resolve()
        head = (shared / name / "SKILL.md").read_text().split("---")[1]
        assert f"name: {name}" in head and "description:" in head
