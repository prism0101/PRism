import io.github.prism0101.prism.*
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.nio.file.Files
import java.nio.file.Path

class PrismTest {
    @get:Rule val folder = TemporaryFolder()

    @Test fun `only text that means nothing to a shell is accepted`() {
        for (good in listOf("128", "feature/a-b", "POST /pay", "https://github.com/o/r/pull/3")) assertTrue(good, isPlain(good))
        for (bad in listOf("", "-x", "1; rm", "a\"b", "\$(id)", "`id`", "a\nb", "%PATH%", "a|b", "a&b", "!!", "a\\")) assertFalse(bad, isPlain(bad))
    }

    @Test fun `each tool gets one command`() {
        assertEquals("""claude --plugin-dir "/p/claude" "/prism:understand-pr PR 128"""", commandFor(Tool.CLAUDE, "128", "/p/claude"))
        assertEquals("""codex "Use the understand-pr skill to explain feature/x. If it is not installed, follow /p/claude/skills/understand-pr/SKILL.md"""", commandFor(Tool.CODEX, "feature/x", "/p/claude"))
        // A folder that a shell could act on is left out.
        assertEquals("""claude "Use the understand-pr skill to explain PR 1."""", commandFor(Tool.CLAUDE, "1", "/p/\$(id)"))
        assertThrows(IllegalArgumentException::class.java) { commandFor(Tool.CODEX, "\"; id", "/p") }
    }

    @Test fun `the copied prompt has the instructions without their header`() =
        assertEquals("Explain PR 7 by following these instructions.\n\n# Do this", promptFor("7", "---\nname: x\n---\n\n# Do this\n"))

    @Test fun `an explanation is told from other text`() {
        assertTrue(isExplanation("## In one line\nIt retries."))
        assertTrue(canRead("Look at src/a.py:3"))
        assertTrue(canRead("Look at [a.py:3](src/a.py#L3)"))
        for (other in listOf("", "hello", "12:30", "https://example.com:8080")) assertFalse(other, canRead(other))
    }

    @Test fun `a click names a place inside the repository or a text`() {
        assertEquals(Click.Open("src/a.py", 4, Side.BASE), Click.parse("open BASE 4 src/a.py"))
        assertEquals(Click.Copy("two\nlines"), Click.parse("copy two\nlines"))
        for (bad in listOf("open HEAD 4 ../a.py", "open HEAD 4 /etc/passwd", "open HEAD x a.py", "open HEAD 4 a.py\nb", "run id")) assertNull(bad, Click.parse(bad))
    }

    @Test fun `text cannot leave the script it is put in`() {
        val html = Page.html("</script><script>alert(1)</script> /*SEND*/ \"\\", About("abc", null, null), "n", "", "S")
        assertFalse(html.contains("<script>alert"))
        assertTrue(html.contains("\\u003c/script>\\u003cscript>alert(1)"))
        assertEquals(1, Regex("</script").findAll(html).count())
    }

    @Test fun `the mailbox hands over an explanation once and drops the rest`() {
        val mail = Mailbox(folder.root.toPath().resolve("mail"))
        assertNull(mail.take())
        Files.writeString(mail.file, """{"last_assistant_message":"In one line: it retries."}""")
        assertEquals("In one line: it retries.", mail.take())
        for (other in listOf("""{"last_assistant_message":"Done."}""", """{"last_assistant_message":null}""", "{}", "[]", "not json {")) {
            Files.writeString(mail.file, other)
            assertNull(other, mail.take())
            assertFalse(Files.exists(mail.file))
        }
        Files.writeString(mail.file, "left")
        mail.close()
        assertFalse(Files.exists(mail.file))
    }

    @Test fun `lines are found in the commit of the change`() {
        val root = folder.newFolder("repo").toPath()
        fun write(path: String, text: String) { root.resolve(path).also { Files.createDirectories(it.parent) }.let { Files.writeString(it, text) } }
        git(root, "init", "-q", "-b", "main")
        write("src/a.py", "old\n"); write("one/same.py", "1\n"); write("two/same.py", "2\n")
        val base = save(root)
        git(root, "checkout", "-q", "-b", "change")
        write("src/a.py", "né\n"); write("src/new.py", "new\n")
        val head = save(root)
        git(root, "checkout", "-q", "main")

        val repo = checkNotNull(Repo.around(root.resolve("src")))
        assertEquals("main", repo.branch())
        assertEquals(About(head, base, null), repo.about("In one line\nCommit: ${head.take(10)} (base ${base.take(10)})", ""))
        assertEquals("the branch", head, repo.about("no commit", "change").head)
        assertNull("not fetched", repo.about("no commit", "12").head)
        Files.writeString(root.resolve(".git/FETCH_HEAD"), "$head\t\t'refs/pull/12/head' of https://github.com/o/r\n")
        assertEquals("just fetched", head, repo.about("no commit", "https://github.com/o/r/pull/12").head)
        assertNull("another number", repo.about("no commit", "1").head)

        assertEquals("né\n", repo.text(head, "src/a.py"))
        assertEquals("old\n", repo.text(base, "src/a.py"))
        assertEquals(listOf("src/new.py"), repo.find("new.py", head))
        assertEquals(emptyList<String>(), repo.find("new.py", base))
        assertEquals(listOf("one/same.py", "two/same.py"), repo.find("same.py", head))
        assertEquals(listOf("src/a.py"), repo.find("src/a.py", null))
        assertEquals(emptyList<String>(), repo.find("../repo/src/a.py", null))
        assertNull(Repo.around(folder.newFolder("plain").toPath()))
    }

    private fun save(root: Path): String {
        git(root, "add", ".")
        git(root, "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", "commit", "-q", "-m", "x")
        return git(root, "rev-parse", "HEAD").trim()
    }
    private fun git(root: Path, vararg args: String): String {
        val process = ProcessBuilder("git", *args).directory(root.toFile()).redirectErrorStream(true).start()
        val out = process.inputStream.bufferedReader().readText()
        check(process.waitFor() == 0) { out }
        return out
    }
}
