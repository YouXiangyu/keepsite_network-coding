package io.github.youxiangyu.keepsite.ui

import android.content.Context
import android.graphics.Matrix
import android.view.GestureDetector
import android.view.MotionEvent
import android.view.ScaleGestureDetector
import androidx.appcompat.widget.AppCompatImageView
import kotlin.math.min

/** Shows the current decoded ticket only. No new network request or cache lease. */
class TicketZoomView(context: Context) : AppCompatImageView(context) {
    private var tapped = false
    private var zoom = 1f
    private var offsetX = 0f
    private var offsetY = 0f
    private val pinch = ScaleGestureDetector(context, object : ScaleGestureDetector.SimpleOnScaleGestureListener() {
        override fun onScale(detector: ScaleGestureDetector): Boolean {
            scaleBy(detector.scaleFactor)
            return true
        }
    })
    private val gestures = GestureDetector(context, object : GestureDetector.SimpleOnGestureListener() {
        override fun onDown(e: MotionEvent) = true
        override fun onSingleTapUp(e: MotionEvent): Boolean { tapped = true; return true }
        override fun onDoubleTap(e: MotionEvent): Boolean { reset(); return true }
        override fun onScroll(e1: MotionEvent?, e2: MotionEvent, dx: Float, dy: Float): Boolean {
            if (!pinch.isInProgress && e2.pointerCount == 1) {
                offsetX -= dx; offsetY -= dy
                place()
            }
            return true
        }
    })

    init { scaleType = ScaleType.MATRIX; isFocusable = true }
    fun scaleBy(multiplier: Float) { zoom = (zoom * multiplier).coerceIn(1f, 6f); place() }
    fun reset() { zoom = 1f; offsetX = 0f; offsetY = 0f; place() }

    private fun place() {
        val photo = drawable ?: return
        if (width == 0 || height == 0 || photo.intrinsicWidth <= 0 || photo.intrinsicHeight <= 0) return
        val factor = zoom * min(width.toFloat() / photo.intrinsicWidth, height.toFloat() / photo.intrinsicHeight)
        val left = (width - factor * photo.intrinsicWidth) / 2f
        val top = (height - factor * photo.intrinsicHeight) / 2f
        offsetX = offsetX.coerceIn(min(left, 0f), maxOf(-left, 0f))
        offsetY = offsetY.coerceIn(min(top, 0f), maxOf(-top, 0f))
        imageMatrix = Matrix().apply { setScale(factor, factor); postTranslate(left + offsetX, top + offsetY) }
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        place()
    }
    override fun onTouchEvent(event: MotionEvent): Boolean {
        pinch.onTouchEvent(event)
        gestures.onTouchEvent(event)
        if (tapped) { tapped = false; performClick() }
        return true
    }
    override fun performClick(): Boolean { super.performClick(); return true }
}
