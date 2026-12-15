package io.github.youxiangyu.keepsite.ui

import android.graphics.BitmapFactory
import android.graphics.Bitmap
import androidx.core.graphics.drawable.toDrawable
import android.os.Handler
import android.os.Looper
import android.widget.ImageView
import android.widget.TextView
import io.github.youxiangyu.keepsite.core.AppController
import io.github.youxiangyu.keepsite.core.MediaRef
import java.io.Closeable
import java.io.File
import java.util.concurrent.ExecutorService
import java.util.concurrent.Future

/** Owns one displayed image and its repository lease; a detached screen releases both. */
class MediaPresenter(
    private val controller: AppController,
    private val executor: ExecutorService,
    private val image: ImageView,
    private val caption: TextView?,
    private val compact: Boolean = false,
    private val maxEdge: Int = 1600,
    private val onProblem: ((String) -> Unit)? = null,
    private val onDisplayed: ((Displayed) -> Unit)? = null,
) : Closeable {
    private val main = Handler(Looper.getMainLooper())
    private var lease: Closeable? = null
    private var decode: Future<*>? = null
    private var generation = 0
    private var key: String? = null
    private var failed = false
    private var fallbackRef: MediaRef? = null
    private var fallbackMessage = ""
    data class Displayed(val hash: String, val bitmap: Bitmap)
    var displayed: Displayed? = null
        private set
    private val visibleHash get() = displayed?.hash
    private var loading: MediaRef? = null
    fun bind(ref: MediaRef, fallback: MediaRef? = null, retained: Displayed? = null) {
        val identity = ref.assetId + ref.sha256 + (fallback?.sha256 ?: "")
        if (key == identity) return
        // Only an already displayed original of this exact ticket can bridge a poster decode.
        val previous = (retained ?: displayed)?.takeIf { it.hash == fallback?.sha256 || it.hash == ref.sha256 }
        close()
        if (previous != null) {
            displayed = previous
            image.setImageBitmap(previous.bitmap)
            onDisplayed?.invoke(previous)
            if (image.scaleType == ImageView.ScaleType.FIT_CENTER)
                (image as? TicketCoverView)?.setRatio(previous.bitmap.width, previous.bitmap.height)
        }
        key = identity; fallbackRef = fallback?.takeIf { it.sha256 != ref.sha256 }
        load(ref)
    }
    private fun load(ref: MediaRef) {
        loading = ref
        if (image.drawable == null && image.scaleType == ImageView.ScaleType.FIT_CENTER) (image as? TicketCoverView)?.setRatio(ref.width, ref.height)
        val expected = generation
        lease = controller.loadMedia(ref) { result ->
            if (generation != expected) return@loadMedia
            failed = result.status == "error"
            if (failed && fallbackRef != null) {
                fallBack(result.error.ifBlank { "海报读取失败" }); return@loadMedia
            }
            status(if (result.status == "error") result.error.ifBlank { Presentation.media(result.status, result.source) }
                else Presentation.media(result.status, result.source), compact && result.status in setOf("cached", "loading"))
            if (result.file != null) showFile(result.file, expected)
            else result.bytes?.let { bytes -> decodeImage(expected) { options -> BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options) } }
        }
    }
    private fun fallBack(reason: String) {
        val original = fallbackRef ?: return
        fallbackRef = null; fallbackMessage = "海报不可用，已回退原票：$reason"
        generation++; lease?.close(); lease = null; decode?.cancel(true); decode = null
        if (visibleHash != original.sha256) { image.setImageDrawable(null); displayed = null }
        load(original)
    }
    fun retryFailed(ref: MediaRef, fallback: MediaRef? = null) {
        if (!failed && fallbackMessage.isEmpty()) return
        close(); bind(ref, fallback)
    }
    fun local(file: File?) {
        if (file == null) { close(); status("尚未选择原票照片"); return }
        if (key == file.absolutePath) return
        close(); key = file.absolutePath
        status("已选择原票照片，尚未保存")
        showFile(file, generation)
    }
    private fun showFile(file: File, expected: Int) {
        decodeImage(expected) { options -> BitmapFactory.decodeFile(file.absolutePath, options) }
    }
    private fun decodeImage(expected: Int, read: (BitmapFactory.Options) -> Bitmap?) {
        decode?.cancel(true)
        decode = executor.submit {
            val bitmap = runCatching {
                val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                read(options)
                require(options.outWidth > 0 && options.outHeight > 0 && options.outWidth.toLong() * options.outHeight <= 40_000_000)
                var sample = 1
                while (options.outWidth / sample > maxEdge || options.outHeight / sample > maxEdge) sample *= 2
                read(BitmapFactory.Options().apply { inSampleSize = sample })
            }.getOrNull()
            main.post {
                if (generation != expected) { bitmap?.recycle(); return@post }
                if (bitmap == null) { failed = true; if (fallbackRef != null) fallBack("图片无法解码") else status("图片无法解码") }
                else {
                    failed = false
                    val transition = image.drawable != null && visibleHash != loading?.sha256
                    val prior = image.drawable
                    loading?.let { if (image.scaleType == ImageView.ScaleType.FIT_CENTER) (image as? TicketCoverView)?.setRatio(it.width, it.height) }
                    displayed = loading?.let { Displayed(it.sha256, bitmap) }
                    displayed?.let { onDisplayed?.invoke(it) }
                    if (transition && android.animation.ValueAnimator.areAnimatorsEnabled()) {
                        val fade = android.graphics.drawable.TransitionDrawable(arrayOf(prior, bitmap.toDrawable(image.resources)))
                        fade.isCrossFadeEnabled = true
                        image.setImageDrawable(fade)
                        fade.startTransition(200)
                        image.postDelayed({ if (generation == expected && image.drawable === fade) image.setImageBitmap(bitmap) }, 210)
                    } else image.setImageBitmap(bitmap)
                }
            }
        }
    }
    private fun status(text: String, hidden: Boolean = false) {
        val message = listOf(fallbackMessage, text).filter { it.isNotEmpty() }.joinToString(" · ")
        onProblem?.invoke(if (failed) message else fallbackMessage)
        caption?.text = message
        caption?.visibility = if (hidden && fallbackMessage.isEmpty()) android.view.View.GONE else android.view.View.VISIBLE
    }
    override fun close() {
        displayed = null; loading = null
        generation++; key = null; failed = false; fallbackRef = null; fallbackMessage = ""; decode?.cancel(true); decode = null
        lease?.close(); lease = null; image.setImageDrawable(null)
        caption?.text = ""; caption?.visibility = android.view.View.GONE; onProblem?.invoke("")
    }
}
