package io.github.youxiangyu.keepsite

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.View
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.test.core.app.ActivityScenario
import androidx.test.espresso.Espresso.onView
import androidx.test.espresso.Espresso.pressBack
import androidx.test.espresso.action.ViewActions.*
import androidx.test.espresso.assertion.ViewAssertions.matches
import androidx.test.espresso.matcher.ViewMatchers.*
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.runner.lifecycle.ActivityLifecycleCallback
import androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry
import androidx.test.runner.lifecycle.Stage
import io.github.youxiangyu.keepsite.core.*
import java.io.Closeable
import java.io.File
import java.lang.reflect.Proxy
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith

/** Exercise the shipped native views with an in-memory controller, never an alternate server. */
@RunWith(AndroidJUnit4::class)
class JournalFlowTest {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val main = Handler(Looper.getMainLooper())
    private val images = mutableMapOf<String, ByteArray>()
    private val visitor = Session(userId = "journal-test-" + System.nanoTime(), name = "游客",
        configured = true, emailEnabled = true, googleEnabled = true, guestExpiresAt = System.currentTimeMillis() + 604800000L)
    private val signedOut = AppState(session = Session(configured = true, emailEnabled = true, googleEnabled = true))
    @Volatile private var state = signedOut
    private var deferNote = false
    private var publish: ((AppState) -> Unit)? = null
    @Volatile private var loads = 0

    private fun examples(): List<Ticket> {
        val titles = listOf("海边来信", "雨夜列车", "一张旧票", "春日放映", "散场之后", "光影之间")
        val cinemas = listOf("海岸影城", "百老汇电影中心", "光明电影院", "露天电影公园", "中央影城", "时光电影院")
        val dates = listOf("10-12", "10-05", "10-01", "09-28", "09-20", "09-15")
        return titles.mapIndexed { i, title ->
            val bytes = instrumentation.context.assets.open("${i + 1}.png").use { it.readBytes() }
            val sha = sha256(bytes)
            images[sha] = bytes
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
            val ref = MediaRef(sha, sha, bytes.size.toLong(), "image/png", bounds.outWidth, bounds.outHeight, "saved")
            val fields = TicketFields(title, cinemas[i], "${i + 1} 号厅", "${7 + i} 排 8 座", "2026-${dates[i]}T19:30")
            Ticket("example-$i", fields, FIELD_NAMES.associateWith { "migration" }, 10L - i, 10L, 1, 1,
                ref, null, "not_started", null, "op-$i")
        }
    }
    private fun update(next: AppState) { state = next; publish?.invoke(state) }
    @Suppress("UNCHECKED_CAST")
    private fun fake(tickets: List<Ticket>) = Proxy.newProxyInstance(
        AppController::class.java.classLoader, arrayOf(AppController::class.java)
    ) { _, fn, args ->
        when (fn.name) {
            "snapshot" -> state
            "subscribe" -> { publish = args!![0] as (AppState) -> Unit; Closeable { publish = null } }
            "startGuest" -> update(AppState(session = visitor, ready = true, connected = true, tickets = tickets,
                capabilities = Capabilities(true, true, null), coverPreference = "poster"))
            "loadMedia" -> {
                loads++
                val ref = args!![0] as MediaRef
                val notify = args[1] as (MediaLoad) -> Unit
                val result = Runnable { notify(MediaLoad(status = "cached", source = "cache", bytes = images.getValue(ref.sha256))) }
                main.post(result)
                Closeable { main.removeCallbacks(result) }
            }
            "setCoverPreference" -> update(state.copy(coverPreference = args!![0] as String))
            "editDraft" -> {
                val ticket = state.tickets.single { it.id == args!![0] }
                update(state.copy(draft = DraftView(ticket.id, ticket.fields, false, "", "edit-op", "upload",
                    note = ticket.note, initialNote = ticket.note)))
            }
            "setDraftNote" -> {
                if (!deferNote) update(state.copy(draft = state.draft!!.copy(note = args!![0] as String)))
            }
            "newDraft" -> update(state.copy(draft = DraftView(null, TicketFields(), false, "", "new-op", "upload")))
            "resolveNoteConflict" -> {
                val latest = args!![0] as String
                val draft = state.draft!!
                update(state.copy(draft = draft.copy(initialNote = latest, note = if (args[1] as Boolean) draft.note else latest,
                    needsNoteReview = false)))
            }
            "discardDraft" -> update(state.copy(draft = null))
            "saveDraft" -> {
                val draft = state.draft!!
                update(state.copy(draft = null, tickets = state.tickets.map {
                    if (it.id == draft.ticketId) it.copy(note = draft.note, version = it.version + 1) else it
                }))
            }
            "deleteTickets" -> {
                val targets = args!![0] as List<Ticket>
                for (ticket in targets) assertEquals(ticket.version, state.tickets.single { it.id == ticket.id }.version)
                val ids = targets.map(Ticket::id).toSet()
                update(state.copy(tickets = state.tickets.filterNot { it.id in ids }))
            }
            "setForeground", "close", "clearNotice" -> Unit
            else -> error("Unexpected journal action ${fn.name}")
        }
    } as AppController

    private fun render(name: String) {
        instrumentation.waitForIdleSync()
        if (InstrumentationRegistry.getArguments().getString("capture") != "1") return
        SystemClock.sleep(430)
        instrumentation.waitForIdleSync()
        val bitmap = checkNotNull(instrumentation.uiAutomation.takeScreenshot())
        try {
            val dir = File(instrumentation.targetContext.filesDir, "afterglow-qa").apply { mkdirs() }
            File(dir, "$name.png").outputStream().use { check(bitmap.compress(Bitmap.CompressFormat.PNG, 100, it)) }
        } finally { bitmap.recycle() }
    }

    private fun withJournal(block: (ActivityScenario<MainActivity>) -> Unit) {
        val connectivity = instrumentation.targetContext.getSystemService(android.net.ConnectivityManager::class.java)
        check(Build.FINGERPRINT.contains("emulator") || Build.MODEL.startsWith("sdk_") || Build.PRODUCT.startsWith("sdk_")) {
            "Run this suite only on an isolated emulator"
        }
        check(connectivity.activeNetwork == null) { "Keep the test emulator offline to prevent the real update checker from connecting" }
        val controller = fake(examples())
        val monitor = ActivityLifecycleMonitorRegistry.getInstance()
        val inject = ActivityLifecycleCallback { activity, stage ->
            if (activity is MainActivity && stage == Stage.PRE_ON_CREATE) {
                ViewModelProvider(activity, object : ViewModelProvider.Factory {
                    @Suppress("UNCHECKED_CAST")
                    override fun <T : ViewModel> create(modelClass: Class<T>): T = UiViewModel(activity.application, controller) as T
                })[UiViewModel::class.java]
            }
        }
        instrumentation.runOnMainSync { monitor.addLifecycleCallback(inject) }
        try {
            if (Build.VERSION.SDK_INT >= 29) instrumentation.uiAutomation.adoptShellPermissionIdentity("android.permission.START_ACTIVITIES_FROM_BACKGROUND")
            val scenario = try { ActivityScenario.launch(MainActivity::class.java) }
            finally { if (Build.VERSION.SDK_INT >= 29) instrumentation.uiAutomation.dropShellPermissionIdentity() }
            scenario.use(block)
        } finally { instrumentation.runOnMainSync { monitor.removeLifecycleCallback(inject) } }
    }

    private fun tap(value: String) = onView(withText(value)).perform(click())
    private fun icon(value: String) = onView(withContentDescription(value)).perform(click())
    private fun guest() {
        onView(withText("以游客身份体验")).perform(scrollTo(), click())
        onView(withText("跳过教学")).check(matches(isDisplayed()))
    }

    @Test fun viewportRemainsNavigable() = withJournal { scenario ->
        guest()
        render("compact-guide")
        onView(withText("下一步 →")).perform(scrollTo(), click())
        render("compact-covers")
        onView(withText("跳过教学")).perform(scrollTo(), click())
        onView(withText("选择")).perform(scrollTo()).check(matches(isDisplayed()))
        onView(withHint("搜索电影票")).perform(scrollTo()).check(matches(isDisplayed()))
        scenario.onActivity { activity ->
            val content = activity.findViewById<android.widget.FrameLayout>(R.id.content)
            val grid = (content.getChildAt(0) as android.widget.LinearLayout).let { it.getChildAt(it.childCount - 1) }
            assertTrue("The list must have a visible area", grid.height > 0 && grid.height * 3 >= content.height)
        }
        render("compact")
    }

    @Test fun aDelayedNoteSurvivesRecreationAndRemoteEditsRequireConfirmation() = withJournal { scene ->
        guest(); tap("跳过教学")
        icon("打开海边来信详情")
        tap("添加备注")
        deferNote = true
        onView(withContentDescription("备注")).perform(replaceText("本地的最后一个字"), closeSoftKeyboard())
        scene.recreate()
        onView(withContentDescription("备注")).check(matches(withText("本地的最后一个字")))
        onView(withText("保存备注")).check(matches(org.hamcrest.Matchers.not(isEnabled())))
        scene.onActivity {
            deferNote = false
            update(state.copy(draft = state.draft!!.copy(note = "本地的最后一个字"),
                tickets = state.tickets.map { ticket ->
                    if (ticket.id == "example-0") ticket.copy(note = "另一端已保存") else ticket
                }))
        }
        onView(withText("保存备注")).check(matches(org.hamcrest.Matchers.not(isEnabled())))
        tap("保留我的草稿")
        assertEquals("另一端已保存", state.draft?.initialNote)
        // A saved draft can still need review when the server has since restored the original value.
        scene.onActivity { update(state.copy(draft = state.draft!!.copy(needsNoteReview = true))) }
        scene.recreate()
        onView(withText("保存备注")).check(matches(org.hamcrest.Matchers.not(isEnabled())))
        tap("保留我的草稿")
        assertFalse(state.draft!!.needsNoteReview)
        tap("保存备注")
        assertEquals("本地的最后一个字", state.tickets.first().note)
    }

    @Test fun memoryOnlyNoteIsVisibleAndAccountSwitchDropsIt() = withJournal { scene ->
        guest(); tap("跳过教学"); icon("打开海边来信详情"); tap("添加备注")
        scene.onActivity {
            update(state.copy(draft = state.draft!!.copy(note = "本机尚未落盘", memoryOnly = true)))
        }
        onView(withContentDescription("备注")).check(matches(withText("本机尚未落盘")))
        onView(withText(org.hamcrest.Matchers.containsString("草稿暂时只在内存中"))).check(matches(isDisplayed()))
        scene.onActivity {
            update(state.copy(session = visitor.copy(userId = "other-" + visitor.userId), draft = null, tickets = emptyList()))
        }
        onView(withText("本机尚未落盘")).check(androidx.test.espresso.assertion.ViewAssertions.doesNotExist())
        onView(withText("电影")).check(matches(isDisplayed()))
        onView(withText("跳过教学")).check(matches(isDisplayed()))
    }

    @Test fun selectionEndsOnNewDraftAndReviewRestoresItsSource() = withJournal {
        guest(); tap("跳过教学")
        tap("选择"); icon("选择海边来信"); icon("录入电影票")
        render("editor")
        pressBack()
        onView(withText("选择")).check(matches(isDisplayed()))
        icon("我的"); icon("观影回顾")
        pressBack()
        onView(withText("按月回看")).check(matches(isDisplayed()))
    }

    @Test fun guestLibraryAndNotes() = withJournal { scene ->
        render("login")
        guest()
        assertEquals(6, state.tickets.size)
        render("guide")
        tap("下一步 →")
        tap("原票照片")
        assertEquals("original", state.coverPreference)
        tap("电影海报")
        tap("跳过教学")
        render("library")
        icon("打开海边来信详情")
        render("detail")
        tap("添加备注")
        onView(withContentDescription("备注")).perform(replaceText("散场时，窗外也在下雨。"), closeSoftKeyboard())
        scene.recreate()
        onView(withContentDescription("备注")).check(matches(withText("散场时，窗外也在下雨。")))
        render("note")
        tap("保存备注")
        onView(withText("散场时，窗外也在下雨。")).check(matches(isDisplayed()))
        icon("设为票夹背景")
        pressBack()
        render("pinned")
        icon("我的")
        if (InstrumentationRegistry.getArguments().getString("capture") == "1") SystemClock.sleep(1700)
        render("mine")
        icon("观影回顾")
        render("review")
        icon("2026年10月 · 3 张")
        tap("选择日期")
        tap("12 日 · 1 场")
        onView(withText("海边来信")).check(matches(isDisplayed()))
        render("month")
    }

    @Test fun selectionDoesNotReloadAndRequiresConfirmation() = withJournal {
        guest(); tap("跳过教学")
        render("before-selection")
        val before = loads
        tap("选择")
        icon("选择海边来信")
        onView(withContentDescription("选择雨夜列车")).perform(longClick())
        assertEquals(before, loads)
        render("selected")
        tap("删除")
        onView(withId(android.R.id.button2)).perform(click())
        assertEquals(6, state.tickets.size)
        tap("删除")
        onView(withId(android.R.id.button1)).perform(click())
        assertEquals(4, state.tickets.size)
        icon("切换为列表")
        render("list")
        icon("切换到夜场")
        render("night")
        icon("切换到日场")
        assertEquals(4, state.tickets.size)
    }
}
