package com.spacesarmat.omp

import android.app.Application
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import java.io.File
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Writes a scrubbed native crash or ANR into filesDir/crash-queue.txt.
 * The page reads it (take()) and splits it into one report per "kind\nbody\n---" block. The file never keeps a token or a magnet.
 */
object CrashWatch {
    private const val FILE = "crash-queue.txt"
    private const val ANR_DEDUPE_MS = 60_000L
    private var installed = false
    private var lastAnrSig = 0
    private var lastAnr = 0L

    fun install(app: Application) {
        if (installed) return
        installed = true
        val prev = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { _, error ->
            write(app, "crash", error)
            prev?.uncaughtException(Thread.currentThread(), error)
        }
        val main = Handler(Looper.getMainLooper())
        Thread({
            while (!Thread.currentThread().isInterrupted) {
                val ping = AtomicBoolean(false)
                main.post { ping.set(true) }
                try {
                    Thread.sleep(5000)
                } catch (e: InterruptedException) {
                    return@Thread
                }
                if (!ping.get()) {
                    val stack = Looper.getMainLooper().thread.stackTrace.joinToString("\n") { it.toString() }
                    writeAnr(app, stack)
                }
            }
        }, "omp-anr").apply { isDaemon = true }.start()
    }

    fun take(app: Application): String {
        val file = File(app.filesDir, FILE)
        if (!file.exists()) return ""
        val text = file.readText()
        file.delete()
        return text
    }

    fun scrub(text: String): String {
        return text
            .replace(Regex("magnet:\\?\\S+", RegexOption.IGNORE_CASE), "magnet:[скрыто]")
            .replace(Regex("\\b(Bearer|Basic)\\s+\\S+"), "$1 [скрыто]")
            .replace(Regex("\\b(?:\\d{1,3}\\.){3}\\d{1,3}\\b"), "[ip]")
            .take(4000)
    }

    private fun write(app: Application, kind: String, error: Throwable) {
        writeText(app, kind, scrub(error.javaClass.simpleName + ": " + (error.message ?: "")) + "\n" + scrub(error.stackTraceToString()))
    }

    /** ANR: deduped by stack signature (a different hang is always kept), with an uptime/memory context line. */
    private fun writeAnr(app: Application, stack: String) {
        val sig = stack.hashCode()
        val now = System.currentTimeMillis()
        if (sig == lastAnrSig && now - lastAnr < ANR_DEDUPE_MS) return
        lastAnrSig = sig
        lastAnr = now
        val rt = Runtime.getRuntime()
        val context = "uptime=" + SystemClock.elapsedRealtime() + "ms free=" + (rt.freeMemory() / 1048576) + "/" + (rt.maxMemory() / 1048576) + "MB"
        writeText(app, "anr", context + "\n" + stack)
    }

    private fun writeText(app: Application, kind: String, body: String) {
        try {
            File(app.filesDir, FILE).appendText(kind + "\n" + scrub(body) + "\n---\n")
        } catch (_: Exception) {
            /* a crash report must not crash again */
        }
    }
}
