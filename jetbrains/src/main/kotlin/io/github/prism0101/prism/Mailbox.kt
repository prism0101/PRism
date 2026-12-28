package io.github.prism0101.prism

import com.google.gson.JsonParseException
import com.google.gson.JsonParser
import java.io.IOException
import java.nio.file.Files
import java.nio.file.Path
import java.nio.file.attribute.PosixFilePermissions
import java.util.UUID

/**
 * Takes finished explanations from Claude Code, in a terminal that PRism opened. See vscode/hooks/hooks.json: Claude Code
 * runs it when an answer is complete. The answer goes through one private file, which is deleted once read.
 */
class Mailbox(folder: Path) {
    val file: Path

    init {
        Files.createDirectories(folder)
        if ("posix" in folder.fileSystem.supportedFileAttributeViews()) Files.setPosixFilePermissions(folder, PosixFilePermissions.fromString("rwx------"))
        file = folder.resolve("${UUID.randomUUID()}.json")
    }

    /** An explanation that arrived since the last call, if any. Other answers are dropped. */
    fun take(): String? = try {
        if (!Files.exists(file)) null else {
            val text = Files.readString(file)
            Files.delete(file)
            JsonParser.parseString(text).asJsonObject.get("last_assistant_message")?.asString?.takeIf(::isExplanation)
        }
    } catch (_: IOException) { null } catch (_: JsonParseException) { null } catch (_: IllegalStateException) { null } catch (_: UnsupportedOperationException) { null }

    fun close() {
        for (left in listOf(file, file.resolveSibling("${file.fileName}.part"))) try { Files.deleteIfExists(left) } catch (_: IOException) {}
    }
}
