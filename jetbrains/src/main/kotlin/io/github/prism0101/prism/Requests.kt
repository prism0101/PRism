package io.github.prism0101.prism

/** The AI tools that can explain a change. PRism itself reads and sends nothing. */
enum class Tool(val label: String, val run: String?) {
    CLAUDE("Claude Code", "claude"),
    CODEX("Codex", "codex"),
    GEMINI("Gemini CLI", "gemini -i"),
    COPILOT("Copilot CLI", "copilot -i"),
    OPENCODE("OpenCode", "opencode --prompt"),
    COPY("Another chat: copy the prompt", null);

    override fun toString() = label
}

// Only characters that mean nothing inside double quotes in bash, zsh, fish, PowerShell and cmd.
private val PLAIN = Regex("""[\w./:#@+=,?~ -]+""")
private val PLAIN_FILE = Regex("""[\w.:/\\ ~+-]+""")
fun isPlain(text: String) = PLAIN.matches(text) && !text.startsWith("-")

fun nameOf(target: String) = if (target.isNotEmpty() && target.all { it in '0'..'9' }) "PR $target" else target
private fun ask(target: String) = "Use the understand-pr skill to explain ${nameOf(target)}."

/** The line to type in a terminal. [folder] holds the skill, laid out as a Claude Code plugin. */
fun commandFor(tool: Tool, target: String, folder: String): String {
    require(tool.run != null && isPlain(target))
    val known = PLAIN_FILE.matches(folder) // a path with other characters could mean something to a shell
    if (tool == Tool.CLAUDE && known) return """claude --plugin-dir "$folder" "/prism:understand-pr ${nameOf(target)}""""
    val orFile = if (known) " If it is not installed, follow $folder/skills/understand-pr/SKILL.md" else ""
    return """${tool.run} "${ask(target)}$orFile""""
}

/** The whole skill, for a chat that has no skills. */
fun promptFor(target: String, skill: String) =
    "Explain ${nameOf(target)} by following these instructions.\n\n" + skill.replace(Regex("""\A---\r?\n[\s\S]*?\r?\n---\r?\n"""), "").trim()

/** A line that an explanation cites, such as src/cache.py:42. */
private val CITED = Regex("""(?<![\w/.:@\\-])(?:[\w.@+-]+/)*[\w@+-][\w.@+-]*\.[A-Za-z]\w*(?::|#L)\d+""")
fun isExplanation(text: String) = text.length < 200_000 && Regex("""^\W*In one line\b""", RegexOption.MULTILINE).containsMatchIn(text)
fun canRead(text: String) = isExplanation(text) || text.length < 200_000 && CITED.containsMatchIn(text)
