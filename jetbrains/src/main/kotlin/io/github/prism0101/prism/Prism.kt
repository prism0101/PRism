package io.github.prism0101.prism

import com.intellij.ide.trustedProjects.TrustedProjects
import com.intellij.ide.util.PropertiesComponent
import com.intellij.notification.Notification
import com.intellij.notification.NotificationAction
import com.intellij.notification.NotificationGroupManager
import com.intellij.notification.NotificationType
import com.intellij.openapi.application.EDT
import com.intellij.openapi.application.PathManager
import com.intellij.openapi.components.Service
import com.intellij.openapi.fileEditor.FileEditorManager
import com.intellij.openapi.fileEditor.OpenFileDescriptor
import com.intellij.openapi.ide.CopyPasteManager
import com.intellij.openapi.project.Project
import com.intellij.openapi.project.guessProjectDir
import com.intellij.openapi.ui.popup.JBPopupFactory
import com.intellij.openapi.vfs.LocalFileSystem
import com.intellij.openapi.vfs.VirtualFile
import com.intellij.testFramework.LightVirtualFile
import com.intellij.terminal.frontend.toolwindow.TerminalToolWindowTabsManager
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.awt.datatransfer.DataFlavor
import java.awt.datatransfer.StringSelection
import java.nio.file.Files
import java.nio.file.Path

/** What PRism does in one project window. */
@Service(Service.Level.PROJECT)
class Prism(private val project: Project, private val scope: CoroutineScope) {
    /** The newest explanation that Claude Code handed over, and what was on the clipboard then. */
    private class Handed(val text: String, val target: String, val clipboard: String)
    private var latest: Handed? = null

    // --- Explain

    fun explain() {
        scope.launch(Dispatchers.IO) {
            val repo = repo() ?: return@launch
            val branch = repo.branch().takeUnless { it in MAIN_BRANCHES || !isPlain(it) }.orEmpty()
            withContext(Dispatchers.EDT) {
                val memory = PropertiesComponent.getInstance()
                val dialog = ExplainDialog(project, branch, Tool.entries.find { it.name == memory.getValue(TOOL) } ?: Tool.CLAUDE)
                if (!dialog.showAndGet()) return@withContext
                memory.setValue(TOOL, dialog.tool.name)
                start(repo, dialog.tool, dialog.target)
            }
        }
    }

    private suspend fun start(repo: Repo, tool: Tool, target: String) {
        val folder = skillFolder()
        if (tool.run == null) {
            val skill = withContext(Dispatchers.IO) { Files.readString(folder.resolve("skills/understand-pr/SKILL.md")) }
            CopyPasteManager.getInstance().setContents(StringSelection(promptFor(target, skill)))
            return say("Prompt copied. Paste it into a chat that can read this repository. Then copy the answer and choose Tools | PRism | Read an Explanation.")
        }
        val mail = if (tool == Tool.CLAUDE) withContext(Dispatchers.IO) { Mailbox(PathManager.getSystemDir().resolve("prism-answers")) } else null
        // Git Bash on Windows would otherwise turn /prism: into a Windows path.
        val environment = if (mail == null) emptyMap() else mapOf("PRISM_ANSWER" to mail.file.toString(), "MSYS2_ARG_CONV_EXCL" to "/prism:")
        val tab = TerminalToolWindowTabsManager.getInstance(project).createTabBuilder()
            .workingDirectory(repo.root.toString()).tabName("PRism · $target").envVariables(environment).createTab()
        tab.view.createSendTextBuilder().shouldExecute().send(commandFor(tool, target, folder.toString()))
        if (mail != null) scope.launch(Dispatchers.IO) {
            try {
                // Follow-up questions are asked in the same terminal, so it listens until the project is closed.
                while (true) { delay(1000); mail.take()?.let { arrived(it, target) } }
            } finally { mail.close() }
        }
    }

    private suspend fun arrived(text: String, target: String) = withContext(Dispatchers.EDT) {
        latest = Handed(text, target, clipboard())
        say("The explanation of ${nameOf(target)} is ready.", "Open the page") { read(text, target) }
    }

    // --- Read

    /** Something copied since, or else the newest explanation that was handed over. */
    fun read() {
        val copy = clipboard()
        val handed = latest
        when {
            // A single point copied from the page is not a new explanation.
            handed != null && (copy == handed.clipboard || !isExplanation(copy)) -> read(handed.text, handed.target)
            canRead(copy) -> read(copy, "")
            else -> say("There is no explanation on the clipboard. Copy a whole answer, with lines such as src/cart.py:42, then try again. In a terminal, /copy may first ask which part: choose the full response.")
        }
    }

    private fun read(text: String, target: String) {
        scope.launch(Dispatchers.IO) {
            val repo = repo() ?: return@launch
            val about = repo.about(text, target)
            withContext(Dispatchers.EDT) {
                Reader.show(project, text, about) { click ->
                    when (click) {
                        is Click.Copy -> CopyPasteManager.getInstance().setContents(StringSelection(click.text))
                        is Click.Open -> scope.launch(Dispatchers.IO) { open(repo, about, click) }
                    }
                }
            }
        }
    }

    /** Opens a cited line as it is in its commit, which is often not checked out. */
    private suspend fun open(repo: Repo, about: About, to: Click.Open) {
        val commit = about.at(to.side)
        val found = repo.find(to.path, commit)
        if (found.isEmpty()) return withContext(Dispatchers.EDT) { say("${to.path} was not found" + (commit?.let { " in ${it.take(7)}" } ?: "") + ".") }
        if (found.size == 1) return show(repo, commit, found.single(), to.line)
        withContext(Dispatchers.EDT) {
            JBPopupFactory.getInstance().createPopupChooserBuilder(found).setTitle("Which ${to.path}?")
                .setItemChosenCallback { scope.launch(Dispatchers.IO) { show(repo, commit, it, to.line) } }
                .createPopup().showCenteredInCurrentWindow(project)
        }
    }

    private val opened = mutableMapOf<String, VirtualFile>() // one tab for each file of a commit
    private suspend fun show(repo: Repo, commit: String?, path: String, line: Int) {
        val here = if (commit == null || commit == repo.commit("HEAD")) LocalFileSystem.getInstance().refreshAndFindFileByNioFile(repo.root.resolve(path)) else null
        val text = if (here == null && commit != null) repo.text(commit, path) else null
        withContext(Dispatchers.EDT) {
            val file = here ?: text?.let { opened.getOrPut("$commit:$path") { CommitFile(path.substringAfterLast('/'), it, commit!!.take(7)) } }
                ?: return@withContext say("$path could not be opened.")
            if (commit == null) say("PRism does not know the commit of this explanation, so this is your own copy. Its lines can differ from the pull request.")
            OpenFileDescriptor(project, file, maxOf(line - 1, 0), 0).navigate(true)
        }
    }

    // --- Shared

    /** The repository of the project, or of the open file. Says why when there is none. */
    private suspend fun repo(): Repo? {
        if (!TrustedProjects.isProjectTrusted(project)) return null.also { withContext(Dispatchers.EDT) { say("Trust this project first. PRism does not work in Safe Mode.") } }
        val open = withContext(Dispatchers.EDT) { FileEditorManager.getInstance(project).selectedFiles.firstOrNull()?.takeIf { it.isInLocalFileSystem }?.parent }
        return listOfNotNull(project.guessProjectDir(), open).filter { it.isInLocalFileSystem }.firstNotNullOfOrNull { Repo.around(it.toNioPath()) }
            ?: null.also { withContext(Dispatchers.EDT) { say("PRism needs a clone of the repository, and the git command. Open one, then try again.") } }
    }

    private fun skillFolder(): Path = checkNotNull(PathManager.getJarForClass(Prism::class.java)).parent.resolveSibling("claude") // next to lib/
    private fun clipboard(): String = CopyPasteManager.getInstance().getContents<String>(DataFlavor.stringFlavor).orEmpty()

    private var said: Notification? = null
    private fun say(text: String, button: String? = null, run: () -> Unit = {}) {
        said?.expire()
        said = NotificationGroupManager.getInstance().getNotificationGroup("PRism").createNotification("PRism", text, NotificationType.INFORMATION).apply {
            if (button != null) addAction(NotificationAction.createSimpleExpiring(button, run))
            notify(project)
        }
    }

    private companion object {
        const val TOOL = "prism.tool"
        val MAIN_BRANCHES = setOf("", "main", "master", "develop", "trunk")
    }
}

/** A file as it was in a commit. */
private class CommitFile(name: String, text: String, private val commit: String) : LightVirtualFile(name, text) {
    init { isWritable = false }
    override fun getPresentableName() = "$name ($commit)"
}
