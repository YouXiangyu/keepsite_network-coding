package io.github.youxiangyu.keepsite.updates

import android.content.Context
import android.view.View
import androidx.core.view.isVisible
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.app.DownloadManager
import java.util.Locale
import io.github.youxiangyu.keepsite.R
import io.github.youxiangyu.keepsite.ui.*
import io.github.youxiangyu.keepsite.ui.Design.Radius
import io.github.youxiangyu.keepsite.ui.Design.Space
import io.github.youxiangyu.keepsite.ui.Design.Type

internal fun updateSize(bytes: Long): String = when {
    bytes < 0 -> "大小未知"
    bytes < 1024 -> "$bytes B"
    bytes < 1024 * 1024 -> String.format(Locale.ROOT, "%.1f KiB", bytes / 1024.0)
    else -> String.format(Locale.ROOT, "%.1f MiB", bytes / 1048576.0)
}

internal fun updateHighlights(notes: String) = notes.lineSequence()
    .map { it.trim().trimStart('-', '*', '•', ' ') }
    .filter { it.isNotBlank() && !it.startsWith('#') && !it.contains("sha256", ignoreCase = true) }
    .take(2).joinToString("\n") { "· " + it.take(96) }

internal fun updatePercent(downloaded: Long, total: Long): Int? =
    if (total <= 0) null else (100.0 * downloaded.coerceIn(0, total) / total).toInt()

enum class UpdateAction { CHECK, RETRY, CANCEL, MOBILE, INSTALL }

/** Updates only its own text/buttons; never rebuilds the enclosing auth form. */
class UpdatePanel(context: Context, private val action: (UpdateAction, String?) -> Unit) : LinearLayout(context) {
    private val version = context.label("", Type.Caption, R.color.mv_muted)
    private val detail = context.label("", Type.Label)
    private val progress = ProgressBar(context, null, android.R.attr.progressBarStyleHorizontal)
    private val summary = context.label("", Type.Caption)
    private val full = context.label("", Type.Caption)
    private val expand = context.action("完整说明", ButtonKind.Text) {
        full.isVisible = !full.isVisible
        updateNotesLabel()
    }
    private var identity: String? = null
    private var heldIdentity: String? = null
    private var primaryAction = UpdateAction.CHECK
    private var secondaryAction = UpdateAction.MOBILE
    private val primary = context.action("检查更新", ButtonKind.Text) { action(primaryAction, identity) }
    private val secondary = context.action("本次使用移动网络", ButtonKind.Text) { action(secondaryAction, if (secondaryAction == UpdateAction.INSTALL) heldIdentity else identity) }
    private fun updateNotesLabel() {
        expand.text = if (full.isVisible) "收起说明" else "完整说明"
    }
    init {
        orientation = VERTICAL; background = context.rounded(R.color.mv_soft, Radius.CONTROL)
        setPadding(context.dp(Space.M), context.dp(Space.S), context.dp(Space.M), context.dp(Space.S))
        addView(version); addView(detail)
        addView(progress, LayoutParams(-1, context.dp(10)))
        addView(summary); addView(expand); addView(full)
        full.visibility = View.GONE
        addView(context.row().apply {
            addView(primary, LayoutParams(0, -2, 1f)); addView(secondary, LayoutParams(0, -2, 1f))
        })
    }
    fun render(state: UpdateUiState) {
        val next = state.candidateIdentity ?: state.heldIdentity
        if (identity != next || state.notes != full.text.toString()) {
            full.visibility = View.GONE
            full.text = state.notes
            updateNotesLabel()
        }
        identity = next
        heldIdentity = state.heldIdentity
        version.text = if (state.target.isBlank()) context.getString(R.string.update_current, state.version)
            else context.getString(R.string.update_target, state.version, state.target, updateSize(state.candidateBytes))
        summary.text = updateHighlights(state.notes)
        summary.visibility = if (summary.text.isBlank()) View.GONE else View.VISIBLE
        expand.visibility = if (state.notes.isBlank()) View.GONE else View.VISIBLE
        progress.visibility = View.GONE
        var alternate = false
        secondaryAction = UpdateAction.MOBILE; secondary.text = context.getString(R.string.update_metered, updateSize(state.candidateBytes))
        val sameHeld = state.held != null && (state.candidateIdentity == null || state.candidateIdentity == state.heldIdentity)
        when {
            state.verifying -> {
                detail.text = "下载完成，正在核验安装包…"
                progress.visibility = View.VISIBLE; progress.isIndeterminate = true
                primary.text = "正在核验"
            }
            state.error.isNotBlank() -> {
                detail.text = state.error; primaryAction = if (state.installationFailure) UpdateAction.INSTALL else UpdateAction.RETRY
                primary.text = if (primaryAction == UpdateAction.INSTALL) "再次安装" else "重新检查"
                if (primaryAction == UpdateAction.INSTALL && state.status !is UpdateStatus.Ready) {
                    identity = heldIdentity
                    primary.text = context.getString(R.string.update_retry_install, state.heldVersion)
                }
                if (state.held != null && !state.installationFailure &&
                    (sameHeld || state.status !is UpdateStatus.Ready)) {
                    alternate = true; secondaryAction = UpdateAction.INSTALL
                    secondary.text = context.getString(R.string.update_resume_install, state.heldVersion)
                }
            }
            state.status is UpdateStatus.Ready || sameHeld && state.status !is UpdateStatus.Transferring -> {
                detail.text = if (sameHeld && state.installNotice.isNotBlank()) state.installNotice else "安装包已就绪，可由系统完成安装。"
                primaryAction = UpdateAction.INSTALL; primary.text = if (sameHeld) "继续安装" else "安装更新"
                alternate = true; secondaryAction = UpdateAction.CHECK; secondary.text = "检查更新"
            }
            state.status is UpdateStatus.Transferring -> {
                val task = state.status.task
                val waiting = task.phase == DownloadPhase.PAUSED || task.phase == DownloadPhase.PENDING
                val percent = updatePercent(task.downloaded, task.total)
                progress.visibility = View.VISIBLE
                progress.isIndeterminate = percent == null
                percent?.let { progress.setProgress(it, true) }
                val total = if (task.total > 0) " / ${updateSize(task.total)}" else ""
                val label = if (waiting) "等待可用网络" else "后台下载中"
                detail.text = context.getString(R.string.update_progress, label, updateSize(task.downloaded.coerceAtLeast(0)),
                    total, percent?.let { " · $it%" }.orEmpty())
                primaryAction = UpdateAction.CANCEL; primary.text = "取消下载"
                alternate = !state.metered && task.phase == DownloadPhase.PAUSED &&
                    task.reason == DownloadManager.PAUSED_QUEUED_FOR_WIFI
            }
            state.status == UpdateStatus.AwaitingOwnership -> {
                detail.text = "正在核对已有下载，请稍后重试。"
                primaryAction = UpdateAction.RETRY; primary.text = "重试"
            }
            state.status is UpdateStatus.Failed -> {
                detail.text = "下载失败，请重试。"
                primaryAction = UpdateAction.RETRY; primary.text = "重试"
            }
            state.status == UpdateStatus.Cancelled -> {
                detail.text = "下载已取消。"
                primaryAction = UpdateAction.RETRY; primary.text = "重试"
            }
            state.status is UpdateStatus.Available -> {
                detail.setText(if (state.knownUpdate) R.string.update_available else R.string.update_candidate)
                primaryAction = UpdateAction.RETRY; primary.text = "下载更新"
            }
            else -> {
                detail.text = if (state.busy) "正在检查应用更新…" else if (state.checked) "当前没有可用更新。" else "检查应用更新。"
                primaryAction = UpdateAction.CHECK; primary.text = "检查更新"
            }
        }
        secondary.visibility = if (alternate && (secondaryAction != UpdateAction.MOBILE || identity != null)) View.VISIBLE else View.GONE
        primary.isEnabled = !state.busy; secondary.isEnabled = !state.busy
    }
}
