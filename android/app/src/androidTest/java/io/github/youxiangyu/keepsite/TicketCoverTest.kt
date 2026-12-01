package io.github.youxiangyu.keepsite

import android.graphics.Bitmap
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.View
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.test.core.app.ActivityScenario
import androidx.test.espresso.Espresso.onView
import androidx.test.espresso.action.ViewActions.click
import androidx.test.espresso.assertion.ViewAssertions.matches
import androidx.test.espresso.matcher.ViewMatchers.*
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.runner.lifecycle.ActivityLifecycleCallback
import androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry
import androidx.test.runner.lifecycle.Stage
import io.github.youxiangyu.keepsite.core.*
import java.io.ByteArrayOutputStream
import java.io.Closeable
import java.lang.reflect.Proxy
import org.hamcrest.Matchers.containsString
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class TicketCoverTest {
    @Test fun preferenceFailurePreservesNavigationAndRetryUsesOriginalDimensions() {
        val photo = MediaRef("photo", "a".repeat(64), 1, "image/png", 4, 3)
        val poster = photo.copy(assetId = "poster", sha256 = "b".repeat(64), width = 1, height = 4)
        val ticket = Ticket("ticket", TicketFields(title = "封面测试"), emptyMap(), 1, 1, 1, 1,
            photo, poster, "ready", null, "operation")
        var state = AppState(session = Session(userId = "cover-test"), ready = true,
            tickets = listOf(ticket), coverPreferenceError = "封面设置未能读取")
        var publish: ((AppState) -> Unit)? = null
        val loaded = mutableListOf<MediaRef>()
        val originalBytes = ByteArrayOutputStream().use { output ->
            val bitmap = Bitmap.createBitmap(4, 3, Bitmap.Config.ARGB_8888)
            try { bitmap.compress(Bitmap.CompressFormat.PNG, 100, output); output.toByteArray() }
            finally { bitmap.recycle() }
        }
        val main = Handler(Looper.getMainLooper())
        @Suppress("UNCHECKED_CAST")
        val controller = Proxy.newProxyInstance(AppController::class.java.classLoader, arrayOf(AppController::class.java)) { _, method, args ->
            when (method.name) {
                "snapshot" -> state
                "subscribe" -> { publish = args[0] as (AppState) -> Unit; Closeable { publish = null } }
                "refreshCoverPreference" -> { state = state.copy(coverPreference = "poster", coverPreferenceError = ""); publish!!(state) }
                "loadMedia" -> {
                    val ref = args[0] as MediaRef
                    loaded += ref
                    val callback = args[1] as (MediaLoad) -> Unit
                    val notify = Runnable {
                        callback(if (ref == poster) MediaLoad(status = "error", error = "测试海报缺失")
                            else MediaLoad(status = "temporary", bytes = originalBytes))
                    }
                    main.post(notify)
                    Closeable { main.removeCallbacks(notify) }
                }
                "setForeground", "close" -> Unit
                else -> error("Unexpected cover controller call: ${method.name}")
            }
        } as AppController
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val monitor = ActivityLifecycleMonitorRegistry.getInstance()
        val inject = ActivityLifecycleCallback { activity, stage ->
            if (activity is MainActivity && stage == Stage.PRE_ON_CREATE) {
                ViewModelProvider(activity, object : ViewModelProvider.Factory {
                    @Suppress("UNCHECKED_CAST")
                    override fun <T : ViewModel> create(modelClass: Class<T>): T =
                        UiViewModel(activity.application, controller) as T
                })[UiViewModel::class.java]
            }
        }
        instrumentation.runOnMainSync { monitor.addLifecycleCallback(inject) }
        try {
            if (Build.VERSION.SDK_INT >= 29) instrumentation.uiAutomation.adoptShellPermissionIdentity("android.permission.START_ACTIVITIES_FROM_BACKGROUND")
            val scenario = try { ActivityScenario.launch(MainActivity::class.java) }
            finally { if (Build.VERSION.SDK_INT >= 29) instrumentation.uiAutomation.dropShellPermissionIdentity() }
            scenario.use {
                onView(withHint("搜索电影票")).check(matches(isDisplayed()))
                onView(withContentDescription("我的")).perform(click())
                onView(withText("账户与登录")).check(matches(withEffectiveVisibility(Visibility.VISIBLE)))
                onView(withContentDescription("票夹")).perform(click())
                onView(withContentDescription("打开封面测试详情")).perform(click())
                onView(withText("电影票信息")).check(matches(withEffectiveVisibility(Visibility.VISIBLE)))
                assertEquals(emptyList<MediaRef>(), loaded)
                onView(withText("重试封面设置")).perform(click())
                onView(withContentDescription("电影封面")).check { view, error ->
                    if (error != null) throw error
                    assertEquals(listOf(poster, photo), loaded)
                    val width = (200 * view.resources.displayMetrics.density).toInt()
                    view.measure(View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY), 0)
                    assertEquals(width * 3 / 4, view.measuredHeight)
                }
                onView(withContentDescription("我的")).perform(click())
                onView(withContentDescription(containsString("海报不可用，已回退原票：测试海报缺失")))
                    .check(matches(withEffectiveVisibility(Visibility.VISIBLE)))
            }
        } finally {
            instrumentation.runOnMainSync { monitor.removeLifecycleCallback(inject) }
        }
    }
}
