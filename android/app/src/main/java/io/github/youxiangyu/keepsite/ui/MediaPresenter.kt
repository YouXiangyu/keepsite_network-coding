package io.github.youxiangyu.keepsite.ui

import android.graphics.BitmapFactory
import android.graphics.Bitmap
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
) : Closeable {
    private val main = Handler(Looper.getMainLooper())
    private var lease: Closeable? = null
    private var decode: Future<*>? = null
    private var generation = 0
    private var key: String? = null
    private var failed = false
    private var fallbackRef: MediaRef? = null
    private var fallbackMessage = ""
    fun bind(ref: MediaRef, fallback: MediaRef? = null) {
        val identity = ref.assetId + ref.sha256 + (fallback?.sha256 ?: "")
        if (key == identity) return
        close(); key = identity; fallbackRef = fallback?.takeIf { it.sha256 != ref.sha256 }
        load(ref)
    }
    private fun load(ref: MediaRef) {
        if (image.scaleType == ImageView.ScaleType.FIT_CENTER) (image as? TicketCoverView)?.setRatio(ref.width, ref.height)
        val expected = generation
        lease = controller.loadMedia(ref) { result ->
            if (generation != expected) return@loadMedia
            failed = result.status == "error"
            if (failed && fallbackRef != null) {
                fallBack(result.error.ifBlank { "海报读取失败" }); return@loadMedia
            }
            status(if (result.status == "error") result.error.ifBlank { Presentation.media(result.status, result.source) }
                else Presentation.media(result.status, result.source), compact && result.status == "cached")
            if (result.file != null) showFile(result.file, expected)
            else result.bytes?.let { bytes -> decodeImage(expected) { options -> BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options) } }
        }
    }
    private fun fallBack(reason: String) {
        val original = fallbackRef ?: return
        fallbackRef = null; fallbackMessage = "海报不可用，已回退原票：$reason"
        generation++; lease?.close(); lease = null; decode?.cancel(true); decode = null
        image.setImageDrawable(null)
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
                else { failed = false; image.setImageBitmap(bitmap) }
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
        generation++; key = null; failed = false; fallbackRef = null; fallbackMessage = ""; decode?.cancel(true); decode = null
        lease?.close(); lease = null; image.setImageDrawable(null)
        caption?.text = ""; caption?.visibility = android.view.View.GONE; onProblem?.invoke("")
    }
}
