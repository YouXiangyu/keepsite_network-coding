package io.github.youxiangyu.keepsite

import android.content.Context
import android.content.res.ColorStateList
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.view.inputmethod.EditorInfo
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.view.isVisible
import androidx.core.widget.doAfterTextChanged
import com.google.android.material.button.MaterialButton
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import io.github.youxiangyu.keepsite.core.AppState
import io.github.youxiangyu.keepsite.core.Ticket
import io.github.youxiangyu.keepsite.ui.*
import io.github.youxiangyu.keepsite.ui.Design.Radius
import io.github.youxiangyu.keepsite.ui.Design.Size
import io.github.youxiangyu.keepsite.ui.Design.Space
import io.github.youxiangyu.keepsite.ui.Design.Type

/** Header state stays separate from the recycler so entering selection leaves media leases intact. */
internal class LibraryActions(
    private val context: Context,
    private val model: UiViewModel,
    private val month: String?,
    private val update: () -> Unit,
    private val show: (MaterialAlertDialogBuilder) -> Unit,
) {
    private val journal = model.journal
    private val selection = model.selection
    private val normal = context.row()
    private val adjusting = context.row()
    private val searchBox = FrameLayout(context)
    private val heading = context.row()
    private val count = context.label("", Type.Label, R.color.mv_muted)
    private val selected = context.label("", Type.Label, R.color.mv_accent)
    private val guide = context.panel()
    private var lessonState: List<Any?>? = null
    private var keyboard = false
    private var guideReady = false
    private val filter = context.iconAction(R.drawable.ic_sliders, "筛选电影票", ::chooseFilter)
    private val layout = context.iconAction(R.drawable.ic_list, "切换为列表") {
        journal.changeLayout()
        update()
    }
    val reviewDay = compact("选择日期")
    val pin = context.iconAction(R.drawable.ic_image, "票夹背景") {}
    val shuffle = compact("随机回看").apply {
        setIconResource(R.drawable.ic_shuffle)
        backgroundTintList = ColorStateList.valueOf(context.getColor(R.color.mv_panel))
        strokeColor = ColorStateList.valueOf(context.getColor(R.color.mv_line))
        strokeWidth = context.dp(1)
        cornerRadius = context.dp(Size.TOUCH / 2)
    }
    val guest = compact("").apply { isVisible = false; gravity = Gravity.START or Gravity.CENTER_VERTICAL }
    val refresh = context.iconAction(R.drawable.ic_refresh, "刷新票夹") {}
    val begin = compact("选择")
    val cancel = compact("取消")
    val all = compact("全选")
    val delete = compact("删除").apply { setTextColor(context.getColor(R.color.mv_error)) }
    private val orders = arrayOf("最近添加", "最早添加", "最近观影")
    private val sort = compact(orders[model.librarySort]).apply {
        setIconResource(R.drawable.ic_chevron_down)
        iconGravity = MaterialButton.ICON_GRAVITY_TEXT_END
        iconSize = context.dp(Size.INDICATOR)
        contentDescription = "电影票排序"
        setOnClickListener {
            show(MaterialAlertDialogBuilder(context).setTitle("排序方式")
                .setSingleChoiceItems(orders, model.librarySort) { dialog, index ->
                    model.librarySort = index
                    text = orders[index]
                    dialog.dismiss()
                    update()
                }.setNegativeButton("取消", null))
        }
    }
    private fun compact(title: String) = context.action(title, ButtonKind.Text) {}.apply {
        style(Type.Label); iconPadding = context.dp(Space.XS)
        setPadding(context.dp(Space.S), 0, context.dp(Space.S), 0)
    }
    private fun LinearLayout.flex(view: View) = addView(view, LinearLayout.LayoutParams(0, -2, 1f))
    private fun LinearLayout.tool(view: View) = addView(view, LinearLayout.LayoutParams(context.dp(Size.TOUCH), context.dp(Size.TOUCH)))
    private fun chooseFilter() {
        val items = JournalFilter.entries
        show(MaterialAlertDialogBuilder(context).setTitle("筛选电影票")
            .setSingleChoiceItems(items.map { it.label }.toTypedArray(), model.filter.ordinal) { dialog, index ->
                model.filter = items[index]; dialog.dismiss(); update()
            }.setNegativeButton("取消", null))
    }
    fun attach(parent: LinearLayout) = with(context) {
        val title = column().apply {
            add(label(month?.let(Presentation::monthLabel) ?: "电影", Type.Display, heading = true))
            add(count)
        }
        heading.flex(title)
        if (month == null) {
            heading.tool(pin)
            heading.addView(shuffle)
        } else heading.addView(reviewDay)
        parent.add(heading)
        if (month == null) {
            if (resources.configuration.screenHeightDp < 500) parent.addView(guide, 0, LinearLayout.LayoutParams(-1, -2))
            parent.add(guest)
            if (guide.parent == null) parent.add(guide, Space.S)
            val clear = iconAction(R.drawable.ic_close, "清除搜索") {}
            val search = input("搜索电影票", 200).apply {
                setText(model.libraryQuery)
                contentDescription = "搜索片名、影院或拼音"
                compoundDrawablePadding = dp(Space.S)
                setCompoundDrawablesRelativeWithIntrinsicBounds(R.drawable.ic_search, 0, 0, 0)
                background = pill(R.color.mv_panel, R.color.mv_line)
                setPadding(dp(Space.L), 0, dp(Size.TOUCH), 0)
                inputType = InputType.TYPE_CLASS_TEXT
                imeOptions = EditorInfo.IME_ACTION_SEARCH or EditorInfo.IME_FLAG_NO_EXTRACT_UI
                minimumHeight = dp(Size.SEARCH); minHeight = minimumHeight
                doAfterTextChanged {
                    selection.cancel()
                    model.libraryQuery = it.toString()
                    clear.isVisible = !it.isNullOrEmpty()
                    update()
                }
            }
            clear.isVisible = model.libraryQuery.isNotEmpty()
            clear.setOnClickListener { search.text.clear(); search.requestFocus() }
            searchBox.addView(search, FrameLayout.LayoutParams(-1, -2))
            searchBox.addView(clear, FrameLayout.LayoutParams(dp(Size.TOUCH), dp(Size.TOUCH), Gravity.END or Gravity.CENTER_VERTICAL))
            parent.add(searchBox, Space.M)
            normal.flex(sort.apply { gravity = Gravity.START or Gravity.CENTER_VERTICAL; setPadding(0, 0, 0, 0) })
            normal.tool(filter)
        } else normal.flex(View(this))
        normal.tool(refresh); normal.tool(layout); normal.addView(begin)
        adjusting.flex(selected); adjusting.addView(all); adjusting.addView(delete); adjusting.addView(cancel)
        parent.add(normal, Space.XS); parent.add(adjusting, Space.XS)
    }
    fun updateVisibility(ime: Boolean = keyboard) {
        keyboard = ime
        heading.isVisible = !ime
        guide.isVisible = guideReady && month == null && journal.step != null && !ime
        guest.isVisible = guest.text.isNotEmpty() && !ime
        normal.isVisible = !selection.active
        adjusting.isVisible = selection.active
        searchBox.isVisible = month == null
    }
    fun update(state: AppState, visible: List<Ticket>) {
        val activeFilter = model.filter != JournalFilter.ALL && month == null
        count.text = when {
            month != null -> "${visible.size} 张"
            model.libraryQuery.isNotBlank() -> (if (activeFilter) "${model.filter.label} · " else "找到 ") +
                "${visible.size} 张 · 共 ${state.tickets.size} 张"
            activeFilter -> "${model.filter.label} · ${visible.size} 张"
            else -> "${visible.size} 张"
        }
        filter.setColorFilter(context.getColor(if (activeFilter) R.color.mv_accent else R.color.mv_ink))
        filter.background = if (activeFilter) context.pill(R.color.mv_tint) else context.ripple(true)
        pin.isSelected = journal.pinned != null && state.tickets.any { it.id == journal.pinned && it.artwork() != null }
        pin.background = if (pin.isSelected) context.pill(R.color.mv_tint) else context.ripple(true)
        shuffle.isEnabled = visible.isNotEmpty()
        begin.isEnabled = visible.isNotEmpty()
        layout.setImageResource(if (journal.list) R.drawable.ic_grid else R.drawable.ic_list)
        layout.contentDescription = if (journal.list) "切换为票根墙" else "切换为列表"
        reviewDay.text = model.day?.let { "${it.toInt()} 日 · 整月" } ?: "选择日期"
        guideReady = state.ready && state.coverPreference != null
        if (month == null) updateGuide(state)
        updateSelection(visible.size, state.busy.isNotEmpty())
    }
    fun updateSelection(size: Int, busy: Boolean) {
        selected.text = context.getString(R.string.journal_selection, selection.ids.size)
        all.text = if (size != 0 && selection.ids.size == size) "全不选" else "全选"
        delete.isEnabled = selection.ids.isNotEmpty() && !busy
        updateVisibility()
    }
    private fun updateGuide(state: AppState) {
        val current = listOf(journal.step, state.coverPreference, state.coverPreferenceError, state.session?.guestExpiresAt)
        if (lessonState == current) return
        lessonState = current
        guide.removeAllViews()
        val step = journal.step ?: return
        with(context) {
            val guestAccount = state.session?.guestExpiresAt != null
            val lessons = listOf(
                if (guestAccount) "已放入 6 张示例票。点底部 ＋，选一张原票照片保存。" else "点底部 ＋，选一张原票照片保存。片名和座位可以稍后补充。",
                "选择封面显示方式，原票会一直保留。",
                "输入片名、影院或拼音搜索。点随机回看，从当前结果里翻一张。",
                "长按票根可快速删除。点选择，再点第一张并长按最后一张可连续多选。删除前会请你确认。"
            )
            guide.add(row().apply {
                flex(label("新手教学 · ${step + 1} / 4", Type.Label, R.color.mv_accent))
                addView(compact("跳过教学").apply { setOnClickListener { journal.finishGuide(); update() } })
            })
            guide.add(label(lessons[step], Type.Label))
            if (step == 1) {
                guide.add(row().apply {
                    listOf("poster" to "电影海报", "original" to "原票照片").forEach { (key, title) ->
                        flex(action(title, if (key == state.coverPreference) ButtonKind.Primary else ButtonKind.Secondary) {
                            if (key != model.controller.snapshot().coverPreference) model.controller.setCoverPreference(key)
                        }.apply { isSelected = key == state.coverPreference; isEnabled = state.coverPreference != null; style(Type.Label) })
                    }
                }, Space.S)
            }
            guide.add(row().apply {
                if (step > 0) addView(compact("上一步").apply { setOnClickListener { journal.step = step - 1; update() } })
                flex(View(context))
                addView(compact(if (step == lessons.lastIndex) "完成教学" else "下一步 →").apply {
                    setOnClickListener {
                        if (step == lessons.lastIndex) journal.finishGuide() else journal.step = step + 1
                        update()
                    }
                })
            })
        }
    }
}
