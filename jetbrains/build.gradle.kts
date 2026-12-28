import org.jetbrains.intellij.platform.gradle.TestFrameworkType
import org.jetbrains.intellij.platform.gradle.tasks.PrepareSandboxTask
import org.jetbrains.kotlin.gradle.dsl.JvmDefaultMode
import org.jetbrains.kotlin.gradle.dsl.KotlinVersion

plugins {
    id("org.jetbrains.kotlin.jvm") version "2.4.21"
    id("org.jetbrains.intellij.platform") version "2.20.1"
}

repositories {
    intellijPlatform { defaultRepositories() }
    mavenCentral()
}

// The oldest and the newest IDE this is checked against. Another one to try: ./gradlew runIde -Pide=2026.3.2
val oldest = "2026.1"
val newest = "2026.3.2"

dependencies {
    testImplementation("junit:junit:4.13.2")
    intellijPlatform {
        intellijIdea(providers.gradleProperty("ide").orElse(oldest))
        bundledPlugin("org.jetbrains.plugins.terminal")
        testFramework(TestFrameworkType.Platform)
    }
}

kotlin {
    jvmToolchain(21)
    compilerOptions {
        apiVersion = KotlinVersion.KOTLIN_2_3 // what the oldest IDE has
        jvmDefault = JvmDefaultMode.NO_COMPATIBILITY // no copies of the IDE's own interface methods
    }
}

intellijPlatform {
    buildSearchableOptions = false // there is no settings page
    pluginConfiguration {
        ideaVersion {
            sinceBuild = "261"
            untilBuild = provider { null }
        }
    }
    // Skipped while these are not set. JetBrains also signs what it hands out.
    signing {
        certificateChain = providers.environmentVariable("JETBRAINS_CERTIFICATE_CHAIN")
        privateKey = providers.environmentVariable("JETBRAINS_PRIVATE_KEY")
        password = providers.environmentVariable("JETBRAINS_PRIVATE_KEY_PASSWORD")
    }
    publishing { token = providers.environmentVariable("JETBRAINS_MARKETPLACE_TOKEN") }
    pluginVerification {
        ides {
            create("IU", oldest)
            create("IU", newest)
        }
    }
}

// The reading view and the instructions are shared with the VS Code extension. The repository keeps one copy of each.
val repository = layout.projectDirectory.dir("..")
tasks.processResources {
    from(repository.dir("vscode")) { include("reader.js", "cards.js"); into("page") }
}
tasks.withType<PrepareSandboxTask>().configureEach {
    // Files, not resources: AI tools read them from disk. Claude Code loads the folder as a plugin.
    from(repository.dir("plugins/prism")) { include("skills/understand-pr/**", ".claude-plugin/plugin.json"); into(pluginName.map { "$it/claude" }) }
    from(repository.dir("vscode")) { include("hooks/hooks.json"); into(pluginName.map { "$it/claude" }) }
    from(repository) { include("LICENSE"); into(pluginName) }
}
