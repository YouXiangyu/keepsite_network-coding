package io.github.youxiangyu.keepsite.ui

import android.content.Context
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.view.Gravity
import android.view.View
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import androidx.core.view.isVisible
import io.github.youxiangyu.keepsite.R
import io.github.youxiangyu.keepsite.core.Ticket
import io.github.youxiangyu.keepsite.ui.Design.Radius
import io.github.youxiangyu.keepsite.ui.Design.Size
import io.github.youxiangyu.keepsite.ui.Design.Space
import io.github.youxiangyu.keepsite.ui.Design.Type

internal fun Context.yearChart(counts: List<Int>): View = row().apply {
    gravity = Gravity.BOTTOM
    contentDescription = counts.mapIndexedNotNull { index, count ->
        if (count == 0) null else "${index + 1} 月 $count 张"
    }.joinToString("，")
    val maximum = counts.maxOrNull()?.coerceAtLeast(1) ?: 1
    counts.forEachIndexed { index, count ->
        addView(column().apply {
            importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
            gravity = Gravity.CENTER_HORIZONTAL
            if (count > 0) addView(label(count.toString(), Type.Caption).apply { gravity = Gravity.CENTER })
            addView(View(context).apply {
                background = rounded(if (count > 0) R.color.mv_accent else R.color.mv_line, Radius.PHOTO)
            }, LinearLayout.LayoutParams(dp(Space.L), dp((Size.CHART * count / maximum).coerceAtLeast(3))))
            addView(label((index + 1).toString(), Type.Caption, R.color.mv_muted).apply { gravity = Gravity.CENTER })
        }, LinearLayout.LayoutParams(0, -2, 1f))
    }
}

internal fun Context.monthCover(key: String, pair: List<Ticket>, bind: (ImageView, Ticket) -> Unit) =
    FrameLayout(this).apply {
        background = rounded(R.color.mv_soft, Radius.IMAGE)
        clipToOutline = true
        val strip = row()
        pair.forEach { ticket ->
            val image = ImageView(context).apply { scaleType = ImageView.ScaleType.CENTER_CROP }
            strip.addView(image, LinearLayout.LayoutParams(0, -1, 1f))
            bind(image, ticket)
        }
        addView(strip, FrameLayout.LayoutParams(-1, -1))
        addView(label(key.takeLast(2), Type.Display, R.color.mv_photo).apply {
            gravity = Gravity.BOTTOM or Gravity.START
            setPadding(dp(Space.M), 0, 0, dp(Space.XS))
            typeface = Typeface.create(Typeface.SERIF, Typeface.BOLD_ITALIC)
            background = GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM,
                intArrayOf(android.graphics.Color.TRANSPARENT, context.getColor(R.color.mv_shade)))
        }, FrameLayout.LayoutParams(-1, -1))
    }

/** Surface partial failures on both month designs without hiding the remaining good cover. */
internal class CoverFeedback(private val card: View) {
    private val label = card.contentDescription
    private val messages = mutableMapOf<String, String>()
    val text = card.context.label("", Type.Caption, R.color.mv_muted).apply { isVisible = false }

    fun update(ticketId: String, problem: String) {
        if (problem.isEmpty()) messages.remove(ticketId) else messages[ticketId] = problem
        val message = messages.values.distinct().joinToString("；")
        text.text = message
        text.isVisible = message.isNotEmpty()
        card.contentDescription = if (message.isEmpty()) label else "$label。$message"
    }
}
