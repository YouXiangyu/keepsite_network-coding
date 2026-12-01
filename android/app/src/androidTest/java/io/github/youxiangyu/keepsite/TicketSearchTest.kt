package io.github.youxiangyu.keepsite

import android.os.Build
import androidx.recyclerview.widget.RecyclerView
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.test.core.app.ActivityScenario
import androidx.test.espresso.Espresso.onView
import androidx.test.espresso.action.ViewActions.closeSoftKeyboard
import androidx.test.espresso.action.ViewActions.swipeUp
import androidx.test.espresso.action.ViewActions.replaceText
import androidx.test.espresso.assertion.ViewAssertions.doesNotExist
import androidx.test.espresso.assertion.ViewAssertions.matches
import androidx.test.espresso.matcher.ViewMatchers.isAssignableFrom
import androidx.test.espresso.matcher.ViewMatchers.isDisplayed
import androidx.test.espresso.matcher.ViewMatchers.withHint
import androidx.test.espresso.matcher.ViewMatchers.withText
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.runner.lifecycle.ActivityLifecycleCallback
import androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry
import androidx.test.runner.lifecycle.Stage
import io.github.youxiangyu.keepsite.core.*
import java.io.Closeable
import java.lang.reflect.Proxy
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class TicketSearchTest {
    private fun ticket(title: String, cinema: String) = Ticket(
        id = title, fields = TicketFields(title = title, cinema = cinema), fieldSources = emptyMap(),
        createdAt = 1, updatedAt = 1, version = 1, inputVersion = 1,
        original = MediaRef("photo", "a".repeat(64), 1, "image/png", 1, 1),
        poster = null, processingStatus = "complete", processingError = null, operationId = title,
    )

    @Test fun filtersMainActivityLibraryWithAnInMemoryAccount() {
        val state = AppState(session = Session(userId = "search-test"), ready = true, tickets = listOf(
            ticket("沙丘Ⅱ", "万达 IMAX"), ticket("星际穿越", "重庆影院"),
        ))
        // Deny unexpected controller operations. No repository, account credentials or network is used for tickets.
        val controller = Proxy.newProxyInstance(AppController::class.java.classLoader, arrayOf(AppController::class.java)) { _, method, _ ->
            when (method.name) {
                "snapshot" -> state
                "subscribe", "loadMedia" -> Closeable {}
                "setForeground", "close" -> Unit
                else -> error("Unexpected search controller call: ${method.name}")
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
                val search = onView(withHint("搜索电影票"))
                val list = onView(isAssignableFrom(RecyclerView::class.java))
                fun assertCount(expected: Int) {
                    list.check { view, error ->
                        if (error != null) throw error
                        assertEquals(expected, (view as RecyclerView).adapter?.itemCount)
                    }
                }
                for (query in listOf("星穿", "xingjichuanyue", "xjcy", "cqyy", "穿越 重庆")) {
                    search.perform(replaceText(query), closeSoftKeyboard())
                    assertCount(1)
                    onView(withText("星际穿越")).check(matches(isDisplayed()))
                    onView(withText("沙丘Ⅱ")).check(doesNotExist())
                }
                for (query in listOf("Ⅱ", "wd-IMAX")) {
                    search.perform(replaceText(query), closeSoftKeyboard())
                    assertCount(1)
                    onView(withText("沙丘Ⅱ")).check(matches(isDisplayed()))
                    onView(withText("星际穿越")).check(doesNotExist())
                }
                search.perform(replaceText("不存在"), closeSoftKeyboard())
                assertCount(0)
                onView(withText("没有匹配的电影票")).check(matches(isDisplayed()))
                search.perform(replaceText(""), closeSoftKeyboard())
                assertCount(2)
                onView(withText("星际穿越")).check(matches(isDisplayed()))
                list.perform(swipeUp())
                onView(withText("沙丘Ⅱ")).check(matches(isDisplayed()))
            }
        } finally {
            instrumentation.runOnMainSync { monitor.removeLifecycleCallback(inject) }
        }
    }
}
