package io.github.prism0101.prism

import com.intellij.execution.ExecutionException
import com.intellij.execution.configurations.GeneralCommandLine
import com.intellij.execution.process.CapturingProcessHandler
import java.nio.file.Files
import java.nio.file.Path

/** Which version of a file a line belongs to. */
enum class Side { HEAD, BASE, MAIN }

/** The commits that an explanation is about, as far as this clone knows them. */
data class About(val head: String?, val base: String?, val main: String?) {
    fun at(side: Side) = when (side) { Side.HEAD -> head; Side.BASE -> base; Side.MAIN -> main }
}

/** Reads a clone with Git. Nothing here writes, fetches or runs what the repository contains. Call it off the UI thread. */
class Repo(val root: Path) {
    fun commit(ref: String) = git(root, "rev-parse", "--verify", "--quiet", "--end-of-options", "$ref^{commit}")?.trim()?.ifEmpty { null }
    fun branch() = git(root, "symbolic-ref", "--quiet", "--short", "HEAD")?.trim().orEmpty()
    fun text(commit: String, path: String) = git(root, "cat-file", "blob", "$commit:$path")

    fun about(text: String, target: String): About = About(
        headOf(text, target),
        BASE.find(text)?.let { commit(it.groupValues[1]) },
        listOf("origin/HEAD", "origin/main", "origin/master").firstNotNullOfOrNull(::commit),
    )

    /** The commit it names, the one just fetched for this number, or the tip of the branch. */
    private fun headOf(text: String, target: String): String? {
        // Not any commit it mentions: a merged pull request also has a merge commit, with other lines.
        for (by in HEAD) for (named in by.findAll(text)) commit(named.groupValues[1])?.let { return it }
        val number = Regex("""^\d+$""").find(target)?.value ?: Regex("""/(?:pull|merge_requests)/(\d+)""").find(target)?.groupValues?.get(1)
        if (number == null) return if (target.isEmpty()) null else commit(target)
        val fetched = git(root, "rev-parse", "--git-path", "FETCH_HEAD")?.trim()?.let(root::resolve)?.takeIf(Files::isRegularFile) ?: return null
        return Regex("""^([0-9a-f]{40})\t.*refs/(?:pull|merge-requests)/$number/head'""", RegexOption.MULTILINE).find(Files.readString(fetched))?.groupValues?.get(1)
    }

    /** The files a cited path can mean. Answers shorten paths, so files that end the same way count when the path itself is not there. */
    fun find(path: String, commit: String?): List<String> {
        if (".." in path.split('/')) return emptyList()
        if (commit != null && git(root, "cat-file", "-e", "$commit:$path") != null) return listOf(path)
        val all = if (commit != null) git(root, "ls-tree", "-r", "-z", "--name-only", "--full-tree", commit) else git(root, "ls-files", "-z")
        val files = all.orEmpty().split('\u0000')
        return if (path in files) listOf(path) else files.filter { it.endsWith("/$path") }.take(20)
    }

    companion object {
        private val HEAD = listOf(
            Regex("""^\W*Commit:\W*([0-9a-f]{7,40})\b""", setOf(RegexOption.IGNORE_CASE, RegexOption.MULTILINE)),
            Regex("""\bhead(?: commit)?\W{1,6}([0-9a-f]{7,40})\b""", RegexOption.IGNORE_CASE),
        )
        private val BASE = Regex("""\bbase(?: commit)?\W{1,6}([0-9a-f]{7,40})\b""", RegexOption.IGNORE_CASE)

        fun around(folder: Path) = git(folder, "rev-parse", "--show-toplevel")?.trim()?.ifEmpty { null }?.let { Repo(Path.of(it)) }

        /** What Git prints, or null when it fails or is not installed. */
        private fun git(folder: Path, vararg args: String): String? = try {
            val line = GeneralCommandLine("git", *args).withWorkingDirectory(folder).withCharset(Charsets.UTF_8).withEnvironment("GIT_OPTIONAL_LOCKS", "0")
            val output = CapturingProcessHandler(line).runProcess(20_000)
            if (output.isTimeout || output.exitCode != 0) null else output.stdout
        } catch (_: ExecutionException) { null }
    }
}
