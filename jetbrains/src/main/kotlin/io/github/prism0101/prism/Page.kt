package io.github.prism0101.prism

/**
 * The reading view. vscode/reader.js turns the explanation into a page, here inside the IDE's own browser. The text comes
 * from an AI that read somebody's change: reader.js escapes all of it, and the page may load nothing and run no other script.
 */
object Page {
    fun html(text: String, about: About, nonce: String, theme: String, send: String) = resource("page.html")
        .replace("/*CARDS*/", script("cards.js"))
        .replace("/*READER*/", script("reader.js"))
        .replace("/*SEND*/", send)
        // Last, so that nothing in the text is taken for one of the marks above.
        .replace("/*GIVEN*/", "text:${quote(text)},commit:${quote(about.head.orEmpty())},nonce:${quote(nonce)},theme:${quote(theme)}")

    private fun resource(name: String) = checkNotNull(Page::class.java.getResource("/page/$name")) { name }.readText()
    private fun script(name: String) = resource(name).replace("</script", "<\\/script")

    /** A JavaScript string that cannot end the script element it is in. */
    fun quote(text: String) = buildString {
        append('"')
        for (c in text) if (c < ' ' || c in "\"\\<\u2028\u2029") append("\\u%04x".format(c.code)) else append(c)
        append('"')
    }
}

/** What a click on the page asks for. */
sealed interface Click {
    data class Open(val path: String, val line: Int, val side: Side) : Click
    data class Copy(val text: String) : Click

    companion object {
        private val OPEN = Regex("""open (HEAD|BASE|MAIN) (\d{1,7}) ([\w.@+/-]+)""")
        fun parse(message: String): Click? {
            if (message.startsWith("copy ")) return Copy(message.removePrefix("copy "))
            val (side, line, path) = OPEN.matchEntire(message)?.destructured ?: return null
            return if (path.startsWith("/") || ".." in path.split('/')) null else Open(path, line.toInt(), Side.valueOf(side))
        }
    }
}
