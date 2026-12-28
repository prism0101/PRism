package io.github.prism0101.prism

import com.intellij.openapi.components.service
import com.intellij.openapi.editor.colors.EditorColorsManager
import com.intellij.openapi.project.DumbAware
import com.intellij.openapi.project.Project
import com.intellij.openapi.util.Disposer
import com.intellij.openapi.wm.ToolWindow
import com.intellij.openapi.wm.ToolWindowFactory
import com.intellij.openapi.wm.ToolWindowManager
import com.intellij.ui.ColorUtil
import com.intellij.ui.JBColor
import com.intellij.ui.SimpleTextAttributes
import com.intellij.ui.components.JBPanelWithEmptyText
import com.intellij.ui.content.ContentFactory
import com.intellij.ui.jcef.JBCefApp
import com.intellij.ui.jcef.JBCefBrowser
import com.intellij.ui.jcef.JBCefBrowserBase
import com.intellij.ui.jcef.JBCefJSQuery
import com.intellij.util.ui.JBUI
import com.intellij.util.ui.UIUtil
import java.awt.Color
import java.util.UUID

/** The PRism tool window. Until there is an explanation, it says how to get one. */
class ReaderFactory : ToolWindowFactory, DumbAware {
    override fun createToolWindowContent(project: Project, toolWindow: ToolWindow) {
        val empty = JBPanelWithEmptyText()
        empty.emptyText.setText("No explanation yet")
            .appendLine("Explain a pull request…", SimpleTextAttributes.LINK_PLAIN_ATTRIBUTES) { project.service<Prism>().explain() }
            .appendLine("Read the explanation you copied", SimpleTextAttributes.LINK_PLAIN_ATTRIBUTES) { project.service<Prism>().read() }
        toolWindow.contentManager.addContent(ContentFactory.getInstance().createContent(empty, null, false))
    }
}

object Reader {
    fun show(project: Project, text: String, about: About, clicked: (Click) -> Unit) {
        val window = ToolWindowManager.getInstance(project).getToolWindow("PRism") ?: return
        val contents = window.contentManager // creates the empty page first, if the window was never open
        if (!JBCefApp.isSupported()) {
            contents.removeAllContents(true)
            val sorry = JBPanelWithEmptyText().withEmptyText("This IDE runs without its built-in browser, which PRism needs to show the page")
            contents.addContent(ContentFactory.getInstance().createContent(sorry, null, false))
            return window.activate(null)
        }
        val browser = JBCefBrowser.createBuilder().setEnableOpenDevToolsMenuItem(false).build()
        val query = JBCefJSQuery.create(browser as JBCefBrowserBase)
        query.addHandler { message -> Click.parse(message)?.let(clicked); null }
        Disposer.register(browser, query)
        val content = ContentFactory.getInstance().createContent(browser.component, null, false)
        content.setDisposer(browser)
        contents.removeAllContents(true)
        contents.addContent(content)
        browser.loadHTML(Page.html(text, about, UUID.randomUUID().toString().replace("-", ""), theme(), query.inject("message")))
        window.activate(null)
    }

    /** The IDE's colors and fonts, under the names that the page uses. */
    private fun theme(): String {
        val label = JBUI.Fonts.label()
        val scheme = EditorColorsManager.getInstance().globalScheme
        val colors = mapOf(
            "foreground" to UIUtil.getLabelForeground(),
            "descriptionForeground" to UIUtil.getContextHelpForeground(),
            "editor-background" to scheme.defaultBackground,
            "textCodeBlock-background" to ColorUtil.mix(UIUtil.getPanelBackground(), UIUtil.getLabelForeground(), 0.06),
            "textLink-foreground" to JBUI.CurrentTheme.Link.Foreground.ENABLED,
            "panel-border" to JBColor.border(),
            "focusBorder" to JBUI.CurrentTheme.Focus.focusColor(),
            "button-background" to JBColor.namedColor("Button.default.startBackground", JBColor(0x3574F0, 0x3574F0)),
            "button-hoverBackground" to JBColor.namedColor("Button.default.endBackground", JBColor(0x3574F0, 0x3574F0)),
            "button-foreground" to JBColor.namedColor("Button.default.foreground", JBColor.WHITE),
            "button-secondaryBackground" to UIUtil.getPanelBackground(),
            "button-secondaryHoverBackground" to ColorUtil.mix(UIUtil.getPanelBackground(), UIUtil.getLabelForeground(), 0.12),
            "button-secondaryForeground" to UIUtil.getLabelForeground(),
            "badge-background" to ColorUtil.mix(UIUtil.getPanelBackground(), UIUtil.getLabelForeground(), 0.15),
            "badge-foreground" to UIUtil.getLabelForeground(),
        )
        val fonts = mapOf("font-size" to "${label.size}px", "font-family" to family(label.family, "sans-serif"), "editor-font-family" to family(scheme.editorFontName, "monospace"))
        return ":root{" + (colors.mapValues { hex(it.value) } + fonts).entries.joinToString("") { "--vscode-${it.key}:${it.value};" } +
            "color-scheme:${if (ColorUtil.isDark(UIUtil.getPanelBackground())) "dark" else "light"}}body{background:${hex(UIUtil.getPanelBackground())}}"
    }
    private fun hex(color: Color) = "#" + ColorUtil.toHex(color)
    private fun family(name: String, other: String) = "'${name.filter { it.isLetterOrDigit() || it in " -_" }}',$other"
}
