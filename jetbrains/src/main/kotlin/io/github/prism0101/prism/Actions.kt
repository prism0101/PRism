package io.github.prism0101.prism

import com.intellij.openapi.actionSystem.ActionUpdateThread
import com.intellij.openapi.actionSystem.AnActionEvent
import com.intellij.openapi.components.service
import com.intellij.openapi.project.DumbAwareAction
import com.intellij.openapi.project.Project
import com.intellij.openapi.ui.DialogWrapper
import com.intellij.openapi.ui.ValidationInfo
import com.intellij.ui.dsl.builder.AlignX
import com.intellij.ui.dsl.builder.panel
import com.intellij.openapi.ui.ComboBox
import com.intellij.ui.components.JBTextField

abstract class ProjectAction(private val run: Prism.() -> Unit) : DumbAwareAction() {
    override fun getActionUpdateThread() = ActionUpdateThread.BGT
    override fun update(e: AnActionEvent) { e.presentation.isEnabled = e.project != null }
    override fun actionPerformed(e: AnActionEvent) { e.project?.service<Prism>()?.run() }
}
class ExplainAction : ProjectAction(Prism::explain)
class ReadAction : ProjectAction(Prism::read)

/** Asks which change, starting from the current branch, so that Enter is often enough. */
class ExplainDialog(project: Project, branch: String, last: Tool) : DialogWrapper(project) {
    private val change = JBTextField(branch, 32)
    private val with = ComboBox(Tool.entries.toTypedArray()).apply { selectedItem = last }
    val target get() = change.text.trim()
    val tool get() = with.selectedItem as Tool

    init {
        title = "Explain a Pull Request"
        setOKButtonText("Explain")
        init()
    }

    override fun createCenterPanel() = panel {
        row("Change:") { cell(change).align(AlignX.FILL).comment("PR or MR number, link, branch, or a route such as POST /pay") }
        row("Explain with:") { cell(with).align(AlignX.FILL).comment("It must be installed. It reads the code under its own data policy and may cost money.") }
    }

    override fun getPreferredFocusedComponent() = change
    override fun doValidate() = when {
        target.isEmpty() -> ValidationInfo("Type a number, a link or a branch", change)
        !isPlain(target) -> ValidationInfo("Use letters, numbers, spaces and . / : # @ + = , ? ~ - _", change)
        else -> null
    }
}
