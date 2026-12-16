package io.github.youxiangyu.keepsite.ui

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorFilter
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.RadialGradient
import android.graphics.Shader
import android.graphics.drawable.Drawable
import android.widget.FrameLayout
import android.widget.ImageView
import androidx.core.graphics.ColorUtils
import androidx.core.graphics.createBitmap
import androidx.core.graphics.get
import androidx.core.graphics.set
import io.github.youxiangyu.keepsite.R
import io.github.youxiangyu.keepsite.artwork
import io.github.youxiangyu.keepsite.core.AppController
import io.github.youxiangyu.keepsite.core.Ticket
import java.io.Closeable
import java.util.concurrent.ExecutorService

/** Decoration never uses the original-photo fallback of the regular cover presenter. */
internal class PosterBackdrop(
    private val parent: FrameLayout, controller: AppController, executor: ExecutorService,
    private val detail: Boolean, private val onFailure: () -> Unit,
) : Closeable {
    private var hash: String? = null
    private val presenter = MediaPresenter(controller, executor, ImageView(parent.context), null,
        maxEdge = Design.Size.BACKDROP_EDGE, onProblem = {
            if (it.isNotBlank()) { parent.background = null; onFailure() }
        }, onDisplayed = ::paint)

    fun bind(ticket: Ticket, useDisplayedCover: Boolean) {
        val ref = ticket.artwork() ?: return close()
        if (ref.sha256 == hash) return
        parent.background = null
        hash = ref.sha256
        if (!useDisplayedCover) presenter.bind(ref)
    }
    fun paint(image: MediaPresenter.Displayed) {
        if (image.hash != hash || image.bitmap.isRecycled) return
        parent.background = Atmosphere(image.bitmap, parent.context.getColor(R.color.mv_background), detail)
    }
    override fun close() {
        hash = null
        presenter.close()
        parent.background = null
    }
}

/** A tiny colour map preserves the light and dark masses without reproducing poster lettering. */
private class Atmosphere(source: Bitmap, private val paper: Int, private val detail: Boolean) : Drawable() {
    private val paint = Paint(Paint.FILTER_BITMAP_FLAG)
    private val sample = createBitmap(16, 20)
    private var light = paper
    private var glow: Shader? = null
    private var fade: Shader? = null

    init {
        var best = -1f
        val hsv = FloatArray(3)
        for (y in 0 until sample.height) for (x in 0 until sample.width) {
            val color = source[x * source.width / sample.width, y * source.height / sample.height]
            Color.colorToHSV(color, hsv)
            val score = hsv[1] * hsv[2] * (1f - hsv[2] * .65f) * Color.alpha(color) / 255f
            if (score > best) { light = color; best = score }
            sample[x, y] = ColorUtils.blendARGB(paper, color, if (detail) .12f else .16f)
        }
    }
    override fun onBoundsChange(bounds: android.graphics.Rect) {
        val w = bounds.width().toFloat()
        val h = bounds.height().toFloat()
        if (w == 0f || h == 0f) return
        glow = RadialGradient(w * .75f, h * .12f, w * .92f,
            ColorUtils.setAlphaComponent(light, 32), Color.TRANSPARENT, Shader.TileMode.CLAMP)
        fade = LinearGradient(0f, 0f, 0f, h * .97f, ColorUtils.setAlphaComponent(paper, 15), paper, Shader.TileMode.CLAMP)
    }
    override fun draw(canvas: Canvas) {
        paint.shader = null
        canvas.drawBitmap(sample, null, bounds, paint)
        paint.shader = glow
        canvas.drawRect(bounds, paint)
        paint.shader = fade
        canvas.drawRect(bounds, paint)
    }
    override fun setAlpha(alpha: Int) { paint.alpha = alpha }
    override fun setColorFilter(colorFilter: ColorFilter?) { paint.colorFilter = colorFilter }
    @Deprecated("Drawable opacity is no longer used")
    override fun getOpacity() = PixelFormat.TRANSLUCENT
}
