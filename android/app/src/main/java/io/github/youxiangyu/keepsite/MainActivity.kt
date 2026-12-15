package io.github.youxiangyu.keepsite

import android.app.DatePickerDialog
import android.app.TimePickerDialog
import android.content.Intent
import android.content.ClipData
import android.content.res.ColorStateList
import android.graphics.Rect
import android.graphics.drawable.LayerDrawable
import android.os.Bundle
import android.provider.Settings
import android.text.InputType
import android.text.TextUtils
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.*
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.appcompat.content.res.AppCompatResources
import androidx.core.view.isEmpty
import androidx.core.view.isNotEmpty
import androidx.core.view.isVisible
import androidx.core.net.toUri
import androidx.core.widget.doAfterTextChanged
import androidx.recyclerview.widget.RecyclerView
import androidx.recyclerview.widget.StaggeredGridLayoutManager
import com.google.android.material.button.MaterialButton
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import com.google.android.material.progressindicator.LinearProgressIndicator
import com.google.android.material.switchmaterial.SwitchMaterial
import io.github.youxiangyu.keepsite.core.*
import io.github.youxiangyu.keepsite.databinding.ActivityMainBinding
import io.github.youxiangyu.keepsite.updates.*
import io.github.youxiangyu.keepsite.ui.*
import io.github.youxiangyu.keepsite.ui.Design.Radius
import io.github.youxiangyu.keepsite.ui.Design.Size
import io.github.youxiangyu.keepsite.ui.Design.Space
import io.github.youxiangyu.keepsite.ui.Design.Type
import java.io.Closeable
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter
import java.util.concurrent.Executors

class MainActivity : AppCompatActivity() {
    private companion object {
        const val RECENT_LIMIT = 10
        const val MONTH_LIMIT = 6
        const val THUMBNAIL_EDGE = 640
    }
    private val model: UiViewModel by viewModels()
    private val controller get() = model.controller
    private lateinit var binding: ActivityMainBinding
    private val imageExecutor = Executors.newFixedThreadPool(2)
    private val media = mutableListOf<MediaPresenter>()
    private var subscription: Closeable? = null
    private var updateSubscription: Closeable? = null
    private val updatePanels = mutableListOf<UpdatePanel>()
    private var authInputs = listOf<EditText>()
    private var resumedForUpdates = false
    private var launchingUpdate: String? = null
    private val updateResults by lazy { UpdateResultRequests(activityResultRegistry, model.updateRequests) { token, kind ->
        if (launchingUpdate == token) launchingUpdate = null
        if (kind == HandoffKind.PERMISSION) model.updates.permissionReturned(token, packageManager.canRequestPackageInstalls())
        else model.updates.installerReturned(token)
    } }
    private var active = false
    private var account: String? = null
    private var screenKey: Any? = null
    private var networkScreen: NetworkMonitorScreen? = null
    private var networkExport: Closeable? = null
    private var adapter: TicketAdapter? = null
    private var libraryCount: TextView? = null
    private var libraryEmpty: TextView? = null
    private var updateCoverNotice: ((AppState) -> Unit)? = null
    private var libraryDraft: Button? = null
    private var editorFields = listOf<EditText>()
    private var editorDate: Button? = null
    private var editorPhoto: MediaPresenter? = null
    private var editorPhotoButton: Button? = null
    private var editorSave: Button? = null
    private var editorStatus: TextView? = null
    private var editorLayout: TicketEditorLayout? = null
    private var editorNoticePlacement: Closeable? = null
    private var updatingFields = false
    private var keyboardVisible = false
    private var accountDialog: androidx.appcompat.app.AlertDialog? = null
    private var editorDateValue = ""
    private val noticeSurface by lazy { rounded(R.color.mv_soft, Radius.CONTROL) }
    private val errorSurface by lazy { rounded(R.color.mv_error_soft, Radius.CONTROL) }
    private val picker = registerForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        model.updatePickerOpen = false
        if (uri != null && controller.snapshot().draft != null) controller.selectPhoto(uri)
        updateInstallGuard()
    }
    private val networkDocument = registerForActivityResult(ActivityResultContracts.CreateDocument("*/*")) { uri ->
        val pending = model.pendingNetworkReport
        model.pendingNetworkReport = null; model.networkDocumentRequested = false
        if (uri != null) {
            if (pending == null || !pending.first.current()) {
                // This URI belongs only to the just-completed CreateDocument request.
                imageExecutor.execute { runCatching { android.provider.DocumentsContract.deleteDocument(contentResolver, uri) } }
            } else {
                networkExport?.close()
                networkExport = controller.saveNetworkReport(pending.first, pending.second, uri) { saved ->
                    if (active && pending.first.current()) networkScreen?.takeIf { it.current() }?.message(if (saved) "诊断报告已保存。" else "未能保存报告，请重试。")
                }
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        model.updatePickerOpen = savedInstanceState?.getBoolean("updatePickerOpen") ?: model.updatePickerOpen
        if (!model.updateRequestsRestored) {
            model.updateRequestsRestored = true
            savedInstanceState?.getStringArrayList("updateRequests")?.forEach { saved ->
                try {
                    val kind = HandoffKind.valueOf(saved.substringBefore(':')); val token = saved.substringAfter(':')
                    if (kind in setOf(HandoffKind.PERMISSION, HandoffKind.INSTALL) && java.util.UUID.fromString(token).toString() == token)
                        model.updateRequests[token] = kind
                } catch (_: IllegalArgumentException) { }
            }
        }
        updateResults.restore()
        WindowCompat.setDecorFitsSystemWindows(window, false)
        binding = ActivityMainBinding.inflate(layoutInflater)
        account = controller.snapshot().session?.userId
        setContentView(binding.root)
        WindowCompat.getInsetsController(window, binding.root).isAppearanceLightNavigationBars = true
        binding.content.addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ ->
            if (keyboardVisible) currentFocus?.takeIf { it is EditText }?.let { focused ->
                focused.requestRectangleOnScreen(Rect(0, 0, focused.width, focused.height + dp(8)), true)
            }
        }
        styleChrome()
        ViewCompat.setOnApplyWindowInsetsListener(binding.root) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.ime())
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            keyboardVisible = insets.isVisible(WindowInsetsCompat.Type.ime())
            updateChromeVisibility()
            insets
        }
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                when {
                    model.route == "editor" -> leaveDraft()
                    model.route != "library" -> navigate(parentRoute(model.route))
                    controller.snapshot().session?.authenticated != true && model.authForm.mode != "login" -> setAuthMode("login")
                    else -> { isEnabled = false; onBackPressedDispatcher.onBackPressed(); isEnabled = true }
                }
            }
        })
        callback(intent)
    }
    override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); setIntent(intent); callback(intent) }
    private fun callback(intent: Intent?) {
        val uri = intent?.data ?: return
        if (Presentation.callback(uri.toString())) controller.handleGoogleCallback(uri)
        intent.data = null
    }
    override fun onStart() {
        super.onStart(); active = true; controller.setForeground(true)
        subscription = controller.subscribe(::render); render(controller.snapshot())
        updateSubscription = model.updates.subscribe(::renderUpdates)
        model.updates.setForeground(true)
    }
    override fun onResume() { super.onResume(); resumedForUpdates = true; updateInstallGuard(); considerUpdateInstall() }
    override fun onPause() { resumedForUpdates = false; updateInstallGuard(); super.onPause() }
    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (::binding.isInitialized) { updateInstallGuard(); considerUpdateInstall() }
    }
    override fun onSaveInstanceState(outState: Bundle) {
        outState.putBoolean("updatePickerOpen", model.updatePickerOpen)
        outState.putStringArrayList("updateRequests", ArrayList(model.updateRequests.map { (token, kind) -> "${kind.name}:$token" }))
        super.onSaveInstanceState(outState)
    }
    override fun onStop() {
        model.updates.setForeground(false); updateSubscription?.close(); updateSubscription = null
        accountDialog?.dismiss(); accountDialog = null
        active = false; subscription?.close(); subscription = null
        releaseScreen(); screenKey = null; controller.setForeground(false); super.onStop()
    }
    override fun onDestroy() { updateResults.close(); imageExecutor.shutdownNow(); super.onDestroy() }
    private fun releaseScreen() {
        updateCoverNotice = null
        updatePanels.clear(); authInputs = emptyList()
        editorNoticePlacement?.close(); editorNoticePlacement = null; editorLayout = null
        adapter?.close(); adapter = null; media.forEach { it.close() }; media.clear()
        editorPhoto = null; editorFields = emptyList(); editorDate = null
        editorSave = null; editorStatus = null; editorPhotoButton = null
        libraryCount = null; libraryEmpty = null; libraryDraft = null
    }
    private fun navigate(route: String) {
        model.route = route; screenKey = null; render(controller.snapshot())
        if (route == "account") controller.refreshAccountMethods()
    }
    private fun parentRoute(route: String): String = when (route) {
        "network" -> "sync"
        "detail" -> model.detailFrom
        "month", "account", "sync", "about" -> "mine"
        else -> "library"
    }
    private fun section(route: String): String = if (route in listOf("library", "editor", "mine")) route else section(parentRoute(route))
    private fun routeTitle(route: String): String = when (route) {
        "mine" -> "我的"
        "month" -> model.month?.let(Presentation::monthLabel) ?: "我的"
        else -> "票夹"
    }
    private fun redraw() { screenKey = null; render(controller.snapshot()) }
    private fun render(state: AppState) {
        if (!active) return
        val nextAccount = state.session?.userId
        if (model.libraryAccount != nextAccount) {
            model.libraryAccount = nextAccount; model.libraryQuery = ""; model.libraryOldestFirst = false
        }
        if (nextAccount != account) {
            model.pendingNetworkReport = null; model.networkView.reset()
            accountDialog?.dismiss(); accountDialog = null
            account = nextAccount; model.route = "library"; model.detailId = null; model.detailFrom = "library"; model.month = null; model.mineScroll = 0
            model.awaitingDraft = false; model.editorWasOpen = false; screenKey = null; releaseScreen()
        }
        if (model.awaitingDraft && state.draft != null) { model.awaitingDraft = false; model.route = "editor"; screenKey = null }
        if (model.route == "editor" && state.draft != null) model.editorWasOpen = true
        if (model.route == "editor" && state.draft == null && model.editorWasOpen) {
            model.route = model.afterDraftRoute; model.afterDraftRoute = "library"; model.editorWasOpen = false; screenKey = null
        }
        binding.progress.visibility = if (state.busy.isNotBlank() || state.session == null && state.error.isBlank()) View.VISIBLE else View.GONE
        val revealEditorError = state.error.isNotBlank() && binding.notice.text.toString() != state.error
        binding.notice.text = state.error.ifBlank { state.busy.ifBlank { state.message } }
        binding.notice.visibility = if (binding.notice.text.isBlank()) View.GONE else View.VISIBLE
        binding.notice.setTextColor(getColor(if (state.error.isBlank()) R.color.mv_muted else R.color.mv_error))
        binding.notice.background = if (state.error.isBlank()) noticeSurface else errorSurface
        val authenticated = state.session?.authenticated == true
        model.authForm.update(state)
        if (binding.navigation.isEmpty()) {
            listOf("票夹" to "library", "录入电影票" to "editor", "我的" to "mine").forEach { (label, route) ->
                binding.navigation.addView(navigationItem(label, route) {
                    if (route == "editor") {
                        if (controller.snapshot().draft != null) navigate("editor")
                        else { model.awaitingDraft = true; controller.newDraft() }
                    } else if (model.route == "editor") leaveDraft(route) else navigate(route)
                }, LinearLayout.LayoutParams(0, -2, 1f))
            }
        }
        for (index in 0 until binding.navigation.childCount) {
            val item = binding.navigation.getChildAt(index) as LinearLayout
            item.isSelected = item.tag == section(model.route)
            val color = getColor(if (item.isSelected || item.tag == "editor") R.color.mv_ink else R.color.mv_muted)
            (item.getChildAt(0) as ImageView).apply { setImageResource(navigationIcon(item.tag as String, item.isSelected)); setColorFilter(color) }
            (item.getChildAt(1) as TextView).apply {
                setTextColor(color); typeface = (if (item.isSelected) Design.Weight.Bold else Design.Weight.Medium).typeface
            }
        }
        updateChromeVisibility()
        val key: Any = when {
            state.session == null -> "boot"
            !authenticated -> listOf("auth", model.authForm.mode, state.session.configured, state.session.emailEnabled, state.session.googleEnabled)
            model.route == "editor" -> listOf("editor", state.draft?.operationId)
            model.route == "detail" -> listOf("detail", state.coverPreference, state.tickets.find { it.id == model.detailId })
            model.route == "mine" -> listOf("mine", state.session.name, state.session.email, state.ready, state.coverPreference,
                state.tickets.map { listOf(it.id, it.fields.title, it.fields.showtime, it.createdAt, it.cover.assetId, it.cover.sha256, it.original.assetId, it.original.sha256) })
            model.route == "month" -> listOf("month", model.month)
            model.route == "account" -> listOf("account", state.session.email, state.session.emailEnabled, state.session.googleEnabled, state.accountMethods, state.accountPasswordEmail, state.coverPreference, state.coverPreferenceError)
            model.route == "sync" -> listOf("sync", state.cache, state.peer)
            model.route == "network" -> "network"
            model.route == "about" -> "about"
            else -> "library"
        }
        if (key != screenKey) {
            val oldScroll = (binding.content.getChildAt(0) as? ScrollView)?.scrollY ?: 0
            val restoreScroll = when {
                model.route == "mine" -> model.mineScroll
                model.route in listOf("account", "sync") && (screenKey as? List<*>)?.firstOrNull() == model.route -> oldScroll
                else -> null
            }
            releaseScreen(); binding.content.removeAllViews(); screenKey = key
            when {
                state.session == null -> scrollColumn().apply {
                    gravity = Gravity.CENTER
                    add(label("正在载入账号…", color = R.color.mv_muted).apply { gravity = Gravity.CENTER })
                    add(action("重试连接", clicked = controller::refresh), Space.L)
                    addUpdatePanel(this)
                }
                !authenticated -> authScreen(state.session!!)
                model.route == "editor" -> editorScreen(state)
                model.route == "detail" -> detailScreen(state)
                model.route == "mine" -> mineScreen(state)
                model.route == "month" -> libraryScreen(model.month)
                model.route == "account" -> accountScreen(state)
                model.route == "sync" -> syncScreen(state)
                model.route == "network" -> {
                    val page = NetworkMonitorScreen(this, controller, model.networkView, { navigate("sync") }, ::exportNetwork)
                    networkScreen = page; binding.content.addView(page.view, ViewGroup.LayoutParams(-1, -1))
                }
                model.route == "about" -> aboutScreen()
                else -> libraryScreen()
            }
            restoreScroll?.let { y -> (binding.content.getChildAt(0) as? ScrollView)?.let { scroll -> scroll.post { scroll.scrollTo(0, y) } } }
        }
        if (model.route == "editor" && authenticated) {
            updateEditor(state)
            if (revealEditorError) editorLayout?.revealNotice()
        }
        updateCoverNotice?.invoke(state)
        if (model.route in listOf("library", "month") && authenticated) updateLibrary(state)
        updateInstallGuard(); considerUpdateInstall()
    }
    private fun navigationItem(title: String, route: String, clicked: () -> Unit): LinearLayout = column().apply {
        tag = route; gravity = Gravity.CENTER; isClickable = true; isFocusable = true
        contentDescription = title; minimumHeight = dp(Size.NAV_ITEM); background = ripple(borderless = true)
        setOnClickListener { clicked() }
        val add = route == "editor"
        addView(ImageView(this@MainActivity).apply {
            setImageResource(navigationIcon(route, false))
            importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
            if (add) { background = pill(R.color.mv_soft); scaleType = ImageView.ScaleType.CENTER }
        }, LinearLayout.LayoutParams(dp(if (add) Size.NAV_ADD else Size.ICON), dp(if (add) Size.NAV_ADD else Size.ICON)))
        addView(label(if (add) "录入" else title, Type.Nav).apply {
            gravity = Gravity.CENTER; setPadding(0, dp(Space.XS), 0, 0)
            importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO; isVisible = !add
        })
    }
    private fun navigationIcon(route: String, selected: Boolean): Int = when (route) {
        "editor" -> R.drawable.ic_add
        "mine" -> if (selected) R.drawable.ic_person_filled else R.drawable.ic_person
        else -> if (selected) R.drawable.ic_ticket_filled else R.drawable.ic_ticket
    }
    private fun styleChrome() {
        binding.brand.apply {
            text = "keepsite"; style(Type.Subtitle); setTextColor(getColor(R.color.mv_ink)); ViewCompat.setAccessibilityHeading(this, true)
            setCompoundDrawablesRelativeWithIntrinsicBounds(R.drawable.ic_ticket, 0, 0, 0); compoundDrawablePadding = dp(Space.S)
            setPadding(dp(Space.PAGE), dp(Space.L), dp(Space.PAGE), dp(Space.S))
        }
        listOf(binding.connection, binding.notice).forEach { banner ->
            banner.style(Type.Label); banner.setTextColor(getColor(R.color.mv_muted))
            banner.background = noticeSurface
            banner.setPadding(dp(Space.M), dp(Space.S), dp(Space.M), dp(Space.S))
            (banner.layoutParams as ViewGroup.MarginLayoutParams).setMargins(dp(Space.PAGE), dp(Space.S), dp(Space.PAGE), 0)
        }
        binding.connection.text = "连接暂不可用 · 已载入内容保留"
        binding.progress.indeterminateTintList = ColorStateList.valueOf(getColor(R.color.mv_ink))
    }
    private fun updateChromeVisibility() {
        val authenticated = controller.snapshot().session?.authenticated == true
        binding.brand.isVisible = !keyboardVisible && !authenticated
        binding.connection.isVisible = !keyboardVisible && authenticated && !controller.snapshot().connected
        binding.navigation.isVisible = !keyboardVisible && authenticated
    }
    private fun scrollColumn(): LinearLayout {
        val column = BoundedColumn(this).apply { maxWidth = dp(Size.CONTENT_MAX); setPadding(dp(Space.PAGE), dp(Space.S), dp(Space.PAGE), dp(Space.XXL)) }
        val scroll = ScrollView(this).apply { isFillViewport = true; addView(column, FrameLayout.LayoutParams(-1, -2, Gravity.CENTER_HORIZONTAL)) }
        binding.content.addView(scroll, ViewGroup.LayoutParams(-1, -1)); return column
    }
    private fun pageTitle(text: String): TextView = label(text, Type.Display, heading = true)
    private fun sectionTitle(text: String): TextView = label(text, Type.Title, heading = true)
    private fun setAuthMode(mode: String) { model.authForm.open(mode); redraw() }
    private fun LinearLayout.addWrapped(view: View, top: Int = 0, gravity: Int = Gravity.START) {
        addView(view, LinearLayout.LayoutParams(-2, -2).apply { topMargin = dp(top); this.gravity = gravity })
    }
    private fun authScreen(session: Session) {
        val body = scrollColumn()
        addUpdatePanel(body)
        val titles = mapOf("login" to "欢迎回来", "register" to "创建账号", "verify" to "验证邮箱", "forgot" to "找回密码", "reset" to "设置新密码")
        val hints = mapOf("login" to "登录后继续整理你的电影票。", "register" to "用邮箱创建账号，开始记录每一次观影。", "verify" to "输入邮件中的验证码，完成账户验证。",
            "forgot" to "填写注册邮箱，我们会发送密码重置验证码。", "reset" to "输入邮件验证码和新密码，重新登录你的票夹。")
        body.add(pageTitle(titles[model.authForm.mode] ?: "登录"), Space.L)
        if (!session.configured) {
            body.add(label("服务器尚未配置身份验证，请稍后重试。", color = R.color.mv_muted), Space.S)
            body.add(action("重新连接", clicked = controller::refresh), Space.XL); return
        }
        body.add(label(hints[model.authForm.mode].orEmpty(), color = R.color.mv_muted), Space.S)
        if (session.googleEnabled && model.authForm.mode in listOf("login", "register")) {
            body.add(action("使用 Google 继续") { controller.startGoogle(::openUrl) }, Space.XL)
            if (session.emailEnabled) body.add(row().apply {
                addView(divider(), LinearLayout.LayoutParams(0, 1, 1f))
                addView(label("或使用邮箱", Type.Caption, R.color.mv_muted).apply { setPadding(dp(Space.M), 0, dp(Space.M), 0) })
                addView(divider(), LinearLayout.LayoutParams(0, 1, 1f))
            }, Space.L)
        }
        val email = input("邮箱", 254).apply {
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS
            setText(model.authForm.email); doAfterTextChanged { model.authForm.email = it.toString() }
        }
        val password = input(if (model.authForm.mode == "reset") "设置密码" else "密码", 256).apply {
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
            importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_NO
        }
        val code = input("邮件验证码", 20)
        authInputs = if (session.emailEnabled) listOfNotNull(email,
            password.takeIf { model.authForm.mode in listOf("login", "register", "reset") },
            code.takeIf { model.authForm.mode in listOf("verify", "reset") }) else emptyList()
        authInputs.forEach { it.doAfterTextChanged { updateInstallGuard() } }
        if (session.emailEnabled) {
            body.add(email, if (session.googleEnabled && model.authForm.mode in listOf("login", "register")) Space.L else Space.XL)
            if (model.authForm.mode in listOf("verify", "reset")) body.add(code, Space.M)
            if (model.authForm.mode in listOf("login", "register", "reset")) body.add(password, Space.M)
            if (model.authForm.mode in listOf("register", "reset")) body.add(label("密码需为 8–128 个字符，不限制字符组合。", Type.Caption), Space.S)
            if (model.authForm.mode == "login") body.addWrapped(action("忘记密码？", ButtonKind.Quiet) { setAuthMode("forgot") }, gravity = Gravity.END)
            body.add(action(when (model.authForm.mode) { "register" -> "创建账户"; "verify" -> "验证邮箱"; "forgot" -> "发送重置验证码"; "reset" -> "更新密码"; else -> "登录" }, ButtonKind.Primary) {
                if (controller.snapshot().busy.isNotBlank()) return@action
                val address = email.text.toString().trim()
                if (address.isBlank()) { email.error = "请输入邮箱"; return@action }
                when (model.authForm.mode) {
                    "register" -> controller.register(model.authForm.begin(address, "verify"), password.text.toString())
                    "verify" -> controller.confirmEmail(address, code.text.toString().trim())
                    "forgot" -> controller.resetPassword(model.authForm.begin(address, "reset"))
                    "reset" -> controller.confirmPassword(address, code.text.toString().trim(), password.text.toString())
                    else -> controller.login(address, password.text.toString())
                }
            }, Space.XL)
            if (model.authForm.mode == "verify") body.add(action("重新发送验证码", ButtonKind.Text) { controller.resendEmail(email.text.toString().trim()) }, Space.S)
            when (model.authForm.mode) {
                "login" -> {
                    body.addWrapped(action("还没有账户？注册账户", ButtonKind.Quiet) { setAuthMode("register") }, Space.L, Gravity.CENTER_HORIZONTAL)
                    body.addWrapped(action("已有验证码", ButtonKind.Quiet) { setAuthMode("verify") }, gravity = Gravity.CENTER_HORIZONTAL)
                }
                "register" -> body.addWrapped(action("已经有账户？登录", ButtonKind.Quiet) { setAuthMode("login") }, Space.L, Gravity.CENTER_HORIZONTAL)
                "forgot" -> body.addWrapped(action("已有重置码", ButtonKind.Quiet) { setAuthMode("reset") }, Space.L, Gravity.CENTER_HORIZONTAL)
                else -> body.addWrapped(action("返回登录", ButtonKind.Quiet) { setAuthMode("login") }, Space.L, Gravity.CENTER_HORIZONTAL)
            }
        } else if (session.googleEnabled && model.authForm.mode !in listOf("login", "register")) {
            body.add(action("使用 Google 继续") { controller.startGoogle(::openUrl) }, Space.XL)
        }
        body.add(label("登录后，你的电影票只在自己的账户中保存与管理。", Type.Caption, R.color.mv_muted).apply { gravity = Gravity.CENTER_HORIZONTAL }, Space.XL)
    }
    private fun addCoverNotice(body: LinearLayout) {
        val text = label("", Type.Caption, R.color.mv_muted)
        val retry = action("重试封面设置", ButtonKind.Text, controller::refreshCoverPreference)
        val notice = column().apply { add(text); addWrapped(retry) }
        body.add(notice, Space.S)
        updateCoverNotice = { state ->
            notice.isVisible = state.coverPreference == null
            text.text = state.coverPreferenceError.ifBlank { "正在读取封面设置…" }
            retry.isVisible = state.coverPreferenceError.isNotBlank()
        }
    }
    private fun libraryScreen(month: String? = null) {
        val box = column().apply { setPadding(dp(Space.PAGE), dp(Space.S), dp(Space.PAGE), 0) }
        if (month != null) box.addWrapped(backAction("我的", "mine"))
        val heading = row().apply { gravity = Gravity.BOTTOM }
        heading.addView(pageTitle(month?.let(Presentation::monthLabel) ?: "电影"), LinearLayout.LayoutParams(0, -2, 1f))
        libraryCount = label("", color = R.color.mv_muted).apply { setPadding(0, 0, 0, dp(Space.XS)) }
        heading.addView(libraryCount); box.add(heading, if (month == null) 0 else Space.XS)
        if (month == null) libraryTools(box)
        addCoverNotice(box)
        libraryEmpty = label("", color = R.color.mv_muted).apply { gravity = Gravity.CENTER; setPadding(0, dp(Space.XXL), 0, dp(Space.L)) }.also(box::add)
        val grid = RecyclerView(this).apply { setPadding(0, dp(Space.L), 0, dp(Space.L)); clipToPadding = false; itemAnimator = null }
        val manager = StaggeredGridLayoutManager(2, StaggeredGridLayoutManager.VERTICAL); grid.layoutManager = manager
        grid.addItemDecoration(object : RecyclerView.ItemDecoration() {
            override fun getItemOffsets(outRect: Rect, view: View, parent: RecyclerView, state: RecyclerView.State) {
                val gap = dp(Space.M); val columns = manager.spanCount
                val span = ((view.layoutParams as? StaggeredGridLayoutManager.LayoutParams)?.spanIndex ?: 0).coerceIn(0, columns - 1)
                outRect.set(gap * span / columns, 0, gap - gap * (span + 1) / columns, dp(Space.L))
            }
        })
        grid.addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ ->
            val minimum = dp((156 * resources.configuration.fontScale.coerceAtLeast(1f)).toInt())
            val columns = (grid.width / minimum).coerceIn(1, 4)
            if (manager.spanCount != columns) { manager.spanCount = columns; grid.invalidateItemDecorations() }
        }
        adapter = TicketAdapter(); grid.adapter = adapter
        box.addView(grid, LinearLayout.LayoutParams(-1, 0, 1f)); binding.content.addView(box, ViewGroup.LayoutParams(-1, -1))
    }
    private fun libraryTools(box: LinearLayout) {
        val tools = row()
        fun sortLabel() = if (model.libraryOldestFirst) "最早添加" else "最近添加"
        val sort = action(sortLabel(), ButtonKind.Text) {}.apply {
            setPadding(0, 0, dp(Space.S), 0); contentDescription = "电影票排序"
            setIconResource(R.drawable.ic_chevron_down); iconGravity = MaterialButton.ICON_GRAVITY_END; iconPadding = dp(Space.XS)
            setOnClickListener {
                MaterialAlertDialogBuilder(this@MainActivity).setTitle("排序方式")
                    .setSingleChoiceItems(arrayOf("最近添加", "最早添加"), if (model.libraryOldestFirst) 1 else 0) { dialog, selected ->
                        model.libraryOldestFirst = selected == 1
                        text = sortLabel()
                        updateLibrary(controller.snapshot()); dialog.dismiss()
                    }.setNegativeButton("取消", null).show()
            }
        }
        tools.addView(sort, LinearLayout.LayoutParams(-2, dp(Size.TOUCH)))
        tools.addView(View(this), LinearLayout.LayoutParams(0, 0, 1f))
        tools.addView(iconAction(R.drawable.ic_refresh, "刷新票夹") { controller.refresh(); adapter?.retryFailedImages() },
            LinearLayout.LayoutParams(dp(Size.TOUCH), dp(Size.TOUCH)))
        box.add(tools, Space.XS)
        box.add(input("搜索电影票", 200).apply {
            setText(model.libraryQuery)
            background = pill(R.color.mv_soft); compoundDrawablePadding = dp(Space.S)
            setCompoundDrawablesRelativeWithIntrinsicBounds(R.drawable.ic_search, 0, 0, 0)
            inputType = InputType.TYPE_CLASS_TEXT; imeOptions = android.view.inputmethod.EditorInfo.IME_ACTION_SEARCH or android.view.inputmethod.EditorInfo.IME_FLAG_NO_EXTRACT_UI
            minHeight = dp(Size.SEARCH); minimumHeight = minHeight
            doAfterTextChanged { model.libraryQuery = it.toString(); updateLibrary(controller.snapshot()) }
        }, Space.XS)
        libraryDraft = action("继续未完成的录入") { navigate("editor") }.also { box.add(it, Space.M) }
    }
    private fun updateLibrary(state: AppState) {
        val month = model.month.takeIf { model.route == "month" }
        val query = if (month == null) model.libraryQuery.trim() else ""
        val filtered = state.tickets.filter {
            (month == null || Presentation.month(it.fields.showtime, it.createdAt) == month) &&
                (query.isBlank() || TicketSearch.matches(query, it.fields.title, it.fields.cinema))
        }
        val ordered = if (model.libraryOldestFirst && month == null) filtered.sortedWith(compareBy<Ticket> { it.createdAt }.thenBy { it.id })
            else filtered.sortedWith(compareByDescending<Ticket> { it.createdAt }.thenBy { it.id })
        libraryCount?.text = "${if (month == null) state.tickets.size else filtered.size} 张"
        libraryDraft?.isVisible = state.draft != null
        libraryEmpty?.apply {
            isVisible = ordered.isEmpty()
            text = when {
                !state.ready -> "正在同步票夹…"
                month != null -> "这个月份没有电影票"
                state.tickets.isEmpty() -> "还没有电影票。选择一张原票照片，记录这次观影。"
                else -> "没有匹配的电影票"
            }
        }
        adapter?.submitTickets(ordered, state.coverPreference)
    }
    private inner class TicketAdapter : RecyclerView.Adapter<TicketAdapter.Holder>(), Closeable {
        private var tickets = emptyList<Ticket>()
        private val bound = mutableSetOf<Holder>()
        private var coverPreference: String? = null
        fun submitTickets(value: List<Ticket>, preference: String?) {
            if (tickets == value && coverPreference == preference) return
            tickets = value; coverPreference = preference; notifyDataSetChanged()
        }
        fun retryFailedImages() {
            bound.filter { it.box.isAttachedToWindow }.forEach { holder ->
                tickets.getOrNull(holder.bindingAdapterPosition)?.let { ticket -> ticket.coverFor(coverPreference)?.let { holder.presenter.retryFailed(it, ticket.original.takeIf { coverPreference == "poster" }) } }
            }
        }
        inner class Holder(val box: LinearLayout, val image: ImageView, val title: TextView, val caption: TextView, val date: TextView, val meta: TextView) : RecyclerView.ViewHolder(box) {
            val presenter = MediaPresenter(controller, imageExecutor, image, caption, compact = true)
        }
        override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): Holder {
            val box = column().apply { isFocusable = true; isClickable = true; foreground = ripple() }
            val image = TicketCoverView(this@MainActivity).apply { scaleType = ImageView.ScaleType.FIT_CENTER
                background = rounded(R.color.mv_soft, Radius.IMAGE); clipToOutline = true }
            box.addView(image, LinearLayout.LayoutParams(-1, -2))
            val title = label("", Type.Subtitle).apply { maxLines = 2; ellipsize = TextUtils.TruncateAt.END }
            fun secondaryLabel() = label("", Type.Caption, R.color.mv_muted)
            val date = secondaryLabel(); val caption = secondaryLabel(); val meta = secondaryLabel()
            box.add(title, Space.S); box.add(date, Space.XS); box.add(meta, Space.XS); box.add(caption, Space.XS)
            box.layoutParams = RecyclerView.LayoutParams(-1, -2)
            return Holder(box, image, title, caption, date, meta)
        }
        override fun onBindViewHolder(holder: Holder, position: Int) {
            val ticket = tickets[position]; bound.add(holder)
            holder.title.text = ticket.fields.title.ifBlank { "待补充片名" }
            holder.image.contentDescription = "${holder.title.text}封面"
            val cover = ticket.coverFor(coverPreference)
            if (cover == null) (holder.image as TicketCoverView).setRatio(3, 4)
            holder.date.text = ticket.fields.showtime.take(10).replace('-', '.').ifBlank { "日期待补充" }
            holder.meta.text = listOf(
                if (ticket.processingStatus in listOf("ready", "not_started")) "" else Presentation.processing(ticket.processingStatus),
                if (ticket.original.cloudStatus == "saved") "" else "原票尚未云存",
                if (ticket.poster != null && ticket.poster.cloudStatus != "saved") "海报尚未云存" else "",
            ).filter { it.isNotBlank() }.joinToString(" · ")
            holder.meta.isVisible = holder.meta.text.isNotBlank()
            holder.box.contentDescription = "打开${holder.title.text}详情"
            holder.box.setOnClickListener { openDetail(ticket, model.route) }
            if (cover != null) holder.presenter.bind(cover, ticket.original.takeIf { coverPreference == "poster" }) else holder.presenter.close()
        }
        override fun getItemCount() = tickets.size
        override fun onViewRecycled(holder: Holder) { holder.presenter.close(); bound.remove(holder) }
        override fun onViewDetachedFromWindow(holder: Holder) { holder.presenter.close() }
        override fun onViewAttachedToWindow(holder: Holder) {
            val position = holder.bindingAdapterPosition
            if (position != RecyclerView.NO_POSITION) {
                val ticket = tickets[position]
                ticket.coverFor(coverPreference)?.let { holder.presenter.bind(it, ticket.original.takeIf { coverPreference == "poster" }) }
            }
        }
        override fun close() { bound.forEach { it.presenter.close() }; bound.clear() }
    }
    private fun picture(body: LinearLayout, description: String, ref: MediaRef? = null, top: Int = Space.L, size: MediaRef? = ref, fallback: MediaRef? = null): MediaPresenter {
        val surface = rounded(R.color.mv_soft, Radius.PANEL)
        val image = (if (size != null) TicketCoverView(this).apply { setRatio(size.width, size.height) } else ImageView(this)).apply {
            contentDescription = description; scaleType = ImageView.ScaleType.FIT_CENTER; clipToOutline = true
            background = if (size != null) surface else LayerDrawable(arrayOf(surface, AppCompatResources.getDrawable(this@MainActivity, R.drawable.ic_image)!!.mutate().apply {
                setTint(getColor(R.color.mv_muted))
            })).apply { setLayerGravity(1, Gravity.CENTER); setLayerSize(1, dp(Size.PLACEHOLDER_ICON), dp(Size.PLACEHOLDER_ICON)) }
        }
        body.addView(image, LinearLayout.LayoutParams(-1, if (size != null) -2 else dp(Size.PREVIEW)).apply { topMargin = dp(top) })
        val caption = label("", Type.Caption, R.color.mv_muted)
        val status = row().apply { addView(caption, LinearLayout.LayoutParams(0, -2, 1f)) }
        body.add(status, Space.XS)
        return MediaPresenter(controller, imageExecutor, image, caption).also { presenter ->
            media.add(presenter)
            if (ref != null) {
                presenter.bind(ref, fallback)
                status.addView(action("重新加载图片", ButtonKind.Text) { presenter.close(); presenter.bind(ref, fallback) }.apply {
                    style(Type.Label); setPadding(dp(Space.S), 0, 0, 0)
                })
            }
        }
    }
    private fun openDetail(ticket: Ticket, from: String) { model.detailFrom = from; model.detailId = ticket.id; navigate("detail") }
    private fun backAction(title: String, route: String): MaterialButton = action(title, ButtonKind.Quiet) { navigate(route) }.apply {
        contentDescription = "返回$title"; setIconResource(R.drawable.ic_chevron_left); iconPadding = dp(Space.XS)
        setPadding(0, 0, dp(Space.S), 0)
    }
    private fun infoPanel(body: LinearLayout, title: String, rows: List<Pair<String, String>>, top: Int = Space.XL): LinearLayout {
        body.add(sectionTitle(title), top)
        return panel().apply {
            rows.forEachIndexed { index, (name, value) ->
                if (index > 0) addDivider()
                add(infoRow(name, value.ifBlank { "未填写" }, if (value.isBlank()) R.color.mv_muted else R.color.mv_ink))
            }
        }.also { body.add(it, Space.M) }
    }
    private fun detailScreen(state: AppState) {
        val body = scrollColumn()
        body.addWrapped(backAction(routeTitle(model.detailFrom), model.detailFrom))
        val ticket = state.tickets.find { it.id == model.detailId }
        if (ticket == null) { body.add(label("这张电影票已不存在。", color = R.color.mv_muted), Space.XL); return }
        body.add(pageTitle(ticket.fields.title.ifBlank { "待补充片名" }), Space.XS)
        addCoverNotice(body)
        picture(body, "电影封面", ticket.coverFor(state.coverPreference), fallback = ticket.original.takeIf { state.coverPreference == "poster" })
        infoPanel(body, "电影票信息", listOf("片名", "影院", "影厅", "座位", "放映时间").zip(ticket.fields.copy(showtime = ticket.fields.showtime.replace('T', ' ')).values()))
        val saved = infoPanel(body, "保存状态", listOfNotNull("自动处理" to Presentation.processing(ticket.processingStatus),
            "原票" to Presentation.cloud(ticket.original.cloudStatus), ticket.poster?.let { "海报" to Presentation.cloud(it.cloudStatus) }))
        ticket.processingError?.takeIf { it.isNotBlank() }?.let { saved.addDivider(); saved.add(label(it, color = R.color.mv_error).apply { setPadding(0, dp(Space.M), 0, dp(Space.M)) }) }
        ticket.poster?.source?.takeIf { state.coverPreference == "poster" }?.let { source ->
            val facts = when (source) {
                is CommonsPosterSource -> listOf("作者" to source.author.ifBlank { "未提供" }, "许可" to source.licenseName)
                is TmdbPosterSource -> listOf("来源" to "TMDB", "版权" to "海报版权归原权利人所有")
            }
            val terms = when (source) { is CommonsPosterSource -> source.licenseUrl; is TmdbPosterSource -> source.termsUrl }
            val panel = infoPanel(body, "海报来源", facts)
            val links = row()
            if (Presentation.safeExternalUrl(source.sourcePage)) links.addView(action("查看来源页面", ButtonKind.Text) { openUrl(source.sourcePage) }.apply { setPadding(0, 0, dp(Space.L), 0) })
            if (Presentation.safeExternalUrl(terms)) links.addView(action("查看使用条款", ButtonKind.Text) { openUrl(terms) }.apply { setPadding(0, 0, dp(Space.L), 0) })
            if (links.isNotEmpty()) { panel.addDivider(); panel.add(links) }
        }
        if (ticket.poster != null && state.coverPreference == "poster") {
            val original = column(); original.visibility = View.GONE; var presenter: MediaPresenter? = null
            val toggle = action("查看原票照片", ButtonKind.Text) {}
            toggle.setOnClickListener {
                if (original.isVisible) { original.visibility = View.GONE; presenter?.close(); toggle.text = "查看原票照片" }
                else { original.visibility = View.VISIBLE; if (presenter == null) presenter = picture(original, "原票照片", top = Space.M, size = ticket.original); presenter?.bind(ticket.original); toggle.text = "收起原票照片" }
            }
            body.add(toggle, Space.XL); body.add(original)
        }
        body.add(action("编辑电影票", ButtonKind.Primary) { model.awaitingDraft = true; controller.editDraft(ticket.id) }, Space.XL)
        if (ticket.processingStatus in listOf("failed", "no_match")) body.add(action("重试自动处理") { controller.retryProcessing(ticket.id) }, Space.M)
        body.add(action("删除电影票", ButtonKind.Danger) {
            MaterialAlertDialogBuilder(this).setTitle("删除这张电影票？").setMessage("删除会同步到同账号的其他设备。").setNegativeButton("取消", null)
                .setPositiveButton("删除") { _, _ -> controller.deleteTicket(ticket.id) }.show()
        }, Space.M)
    }
    private fun editorScreen(state: AppState) {
        val layout = TicketEditorLayout(this).also { editorLayout = it }
        editorNoticePlacement = layout.attachNotice(binding.notice)
        binding.content.addView(layout.root, ViewGroup.LayoutParams(-1, -1))
        val body = layout.body; val draft = state.draft ?: run { body.add(label("正在准备录入…", color = R.color.mv_muted), Space.XL); return }
        body.add(pageTitle(if (draft.ticketId == null) "录入电影票" else "编辑电影票"), Space.S)
        body.add(label("原票照片为必需，其他信息可稍后填写；自动识别不会覆盖你的手动修改。", color = R.color.mv_muted), Space.S)
        editorPhoto = picture(body, "待保存的原票照片", top = Space.XL)
        editorPhotoButton = action("选择或替换原票照片") {
            model.updatePickerOpen = true; updateInstallGuard()
            picker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
        }
            .apply { setIconResource(R.drawable.ic_image); iconGravity = MaterialButton.ICON_GRAVITY_TEXT_START }.also { body.add(it, Space.M) }
        fun fieldName(name: String) = label(name, Type.Label, R.color.mv_muted)
        editorFields = listOf("片名", "影院", "影厅", "座位").mapIndexed { index, name ->
            body.add(fieldName(name), if (index == 0) Space.XL else Space.L)
            input(name, if (index == 0) 120 else 200).also { field -> body.add(field, Space.S); field.doAfterTextChanged { if (!updatingFields) saveFields() } }
        }
        val dateHeader = row().apply {
            addView(fieldName("放映时间"), LinearLayout.LayoutParams(0, -2, 1f))
            addView(action("清除放映时间", ButtonKind.Quiet) { if (controller.snapshot().draft?.pendingConfirmation != true) { editorDateValue = ""; saveFields() } }.apply {
                style(Type.Label); setPadding(dp(Space.S), 0, 0, 0)
            })
        }
        body.add(dateHeader, Space.S)
        editorDate = action("选择日期和时间", clicked = ::chooseDate).apply {
            style(Type.Body); gravity = Gravity.START or Gravity.CENTER_VERTICAL; textAlignment = View.TEXT_ALIGNMENT_VIEW_START
            setIconResource(R.drawable.ic_calendar); iconGravity = MaterialButton.ICON_GRAVITY_END
            iconTint = ColorStateList.valueOf(getColor(R.color.mv_muted)); minHeight = dp(Size.INPUT)
        }.also { body.add(it) }
        editorStatus = label("", Type.Caption, R.color.mv_muted).also { body.add(it, Space.XL) }
        editorSave = action("保存电影票", ButtonKind.Primary, controller::saveDraft).also {
            layout.addActions(it, action("取消", ButtonKind.Text) { leaveDraft() })
        }
    }
    private fun updateEditor(state: AppState) {
        val draft = state.draft ?: return
        updatingFields = true
        editorFields.zip(draft.fields.values()).forEach { (field, value) ->
            if (!field.hasFocus() && field.text.toString() != value) { field.setText(value); field.setSelection(field.text.length) }
            field.isEnabled = !draft.pendingConfirmation && state.busy.isBlank()
        }
        updatingFields = false; editorDateValue = draft.fields.showtime
        editorDate?.text = draft.fields.showtime.replace('T', ' ').ifBlank { "选择日期和时间" }
        editorDate?.isEnabled = !draft.pendingConfirmation && state.busy.isBlank()
        editorPhotoButton?.isEnabled = !draft.pendingConfirmation && state.busy.isBlank()
        editorSave?.isEnabled = state.busy.isBlank() && (draft.hasPhoto || draft.ticketId != null)
        editorSave?.text = if (draft.pendingConfirmation) "核对并重试保存" else "保存电影票"
        editorStatus?.text = when {
            draft.pendingConfirmation -> "保存结果尚未确认。请核对后重试，系统会先检查之前的提交，避免重复保存。"
            draft.hasPhoto -> "选中：${draft.photoName}"
            draft.ticketId != null -> "保留原票照片"
            else -> "请先选择一张原票照片"
        }
        if (draft.previewFile != null) editorPhoto?.local(draft.previewFile)
        else {
            val original = state.tickets.find { it.id == draft.ticketId }?.original
            if (original == null) editorPhoto?.local(null) else editorPhoto?.bind(original)
        }
    }
    private fun saveFields() {
        if (editorFields.size == 4) controller.setDraftFields(TicketFields(editorFields[0].text.toString(), editorFields[1].text.toString(), editorFields[2].text.toString(), editorFields[3].text.toString(), editorDateValue))
    }
    private fun chooseDate() {
        val date = runCatching { LocalDateTime.parse(editorDateValue) }.getOrElse { LocalDateTime.now() }
        DatePickerDialog(this, { _, year, month, day ->
            TimePickerDialog(this, { _, hour, minute ->
                editorDateValue = LocalDateTime.of(year, month + 1, day, hour, minute).format(DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm")); saveFields()
            }, date.hour, date.minute, true).show()
        }, date.year, date.monthValue - 1, date.dayOfMonth).show()
    }
    private fun leaveDraft(destination: String = "library") {
        if (controller.snapshot().draft?.pendingConfirmation == true) {
            MaterialAlertDialogBuilder(this).setTitle("请先核对保存结果").setMessage("上次提交可能已经保存。请使用“核对并重试保存”，确认结果后再离开。").setPositiveButton("继续核对", null).show()
            return
        }
        MaterialAlertDialogBuilder(this).setTitle("放弃未保存的修改？").setMessage("返回后，本次选择的原票照片和填写内容将被丢弃。").setNegativeButton("继续编辑", null)
            .setPositiveButton("放弃") { _, _ -> model.afterDraftRoute = destination; controller.discardDraft() }.show()
    }
    private fun mineScreen(state: AppState) {
        val body = scrollColumn().apply { clipToPadding = false }; body.add(pageTitle("我的"), Space.S)
        (body.parent as ScrollView).setOnScrollChangeListener { _, _, y, _, _ -> model.mineScroll = y }
        val email = state.session?.email.orEmpty()
        val name = state.session?.name.orEmpty().ifBlank { email.substringBefore('@') }.ifBlank { "当前账号" }
        val months = state.tickets.groupBy { Presentation.month(it.fields.showtime, it.createdAt) }.toSortedMap(compareByDescending { it })
        body.add(row().apply {
            addView(avatar(name).apply { style(Type.Display) }, LinearLayout.LayoutParams(dp(Size.PROFILE), dp(Size.PROFILE)))
            addView(column().apply {
                setPadding(dp(Space.L), 0, 0, 0)
                add(label(name, Type.Title).apply { singleLine() })
                if (email.isNotBlank() && email != name) add(label(email, Type.Label, R.color.mv_muted).apply { singleLine() }, Space.XS)
            }, LinearLayout.LayoutParams(0, -2, 1f))
        }, Space.L)
        body.add(label("${state.tickets.size} 张电影票 · ${months.size} 个观影月份", Type.Label, R.color.mv_muted), Space.M)

        addCoverNotice(body)
        if (state.tickets.isEmpty()) body.add(label(if (state.ready) "还没有电影票。录入后，这里会显示最近添加和按月回看。" else "正在同步票夹…", color = R.color.mv_muted), Space.XL)
        else {
            body.addWrapped(sectionLink("最近添加") { navigate("library") }, Space.L)
            val strip = row().apply { gravity = Gravity.TOP; setPadding(dp(Space.PAGE), 0, dp(Space.PAGE), 0) }
            val recent = state.tickets.take(RECENT_LIMIT)
            recent.forEachIndexed { index, ticket ->
                strip.addView(recentCard(ticket), LinearLayout.LayoutParams(dp(Size.RECENT_COVER), -2).apply { if (index < recent.lastIndex) marginEnd = dp(Space.M) })
            }
            body.addView(HorizontalScrollView(this).apply { isHorizontalScrollBarEnabled = false; addView(strip) },
                LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(Space.XS); marginStart = -dp(Space.PAGE); marginEnd = -dp(Space.PAGE) })

            body.add(sectionTitle("按月回看"), Space.XL)
            months.entries.take(MONTH_LIMIT).chunked(2).forEachIndexed { index, pair ->
                body.add(row().apply {
                    gravity = Gravity.TOP
                    pair.forEachIndexed { slot, (month, tickets) ->
                        addView(monthCard(month, tickets), LinearLayout.LayoutParams(0, -2, 1f).apply { if (slot == 1) marginStart = dp(Space.M) })
                    }
                    if (pair.size == 1) addView(View(this@MainActivity), LinearLayout.LayoutParams(0, 0, 1f).apply { marginStart = dp(Space.M) })
                }, if (index == 0) Space.M else Space.L)
            }
        }

        body.add(panel().apply {
            setPadding(dp(Space.L), dp(Space.XS), dp(Space.L), dp(Space.XS))
            add(listRow(R.drawable.ic_person, "账户与登录") { navigate("account") })
            addDivider()
            add(listRow(R.drawable.ic_devices, "同步与设备") { navigate("sync") })
            addDivider()
            add(listRow(R.drawable.ic_info, "关于与隐私") { navigate("about") })
        }, Space.XL)
    }
    private fun sectionLink(text: String, clicked: () -> Unit): LinearLayout = row().apply {
        isClickable = true; isFocusable = true; background = ripple(); minimumHeight = dp(Size.TOUCH)
        contentDescription = "$text，查看票夹"; setOnClickListener { clicked() }
        addView(sectionTitle(text).apply { importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO })
        addView(ImageView(this@MainActivity).apply {
            setImageResource(R.drawable.ic_chevron_right); setColorFilter(getColor(R.color.mv_ink)); importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
        }, LinearLayout.LayoutParams(dp(Size.INDICATOR), dp(Size.INDICATOR)).apply { marginStart = dp(Space.XS) })
    }
    private fun thumbnail(image: ImageView, ticket: Ticket, caption: TextView? = null, onProblem: ((String) -> Unit)? = null) {
        val presenter = MediaPresenter(controller, imageExecutor, image, caption, compact = true, maxEdge = THUMBNAIL_EDGE, onProblem = onProblem)
        media.add(presenter)
        val preference = controller.snapshot().coverPreference
        ticket.coverFor(preference)?.let { presenter.bind(it, ticket.original.takeIf { preference == "poster" }) }
    }
    private fun recentCard(ticket: Ticket): LinearLayout = column().apply {
        val title = ticket.fields.title.ifBlank { "待补充片名" }
        isClickable = true; isFocusable = true; foreground = ripple(); contentDescription = "打开${title}详情"
        setOnClickListener { openDetail(ticket, "mine") }
        val image = TicketCoverView(this@MainActivity).apply {
            setRatio(3, 4); scaleType = ImageView.ScaleType.CENTER_CROP; contentDescription = "${title}封面"
            background = rounded(R.color.mv_soft, Radius.IMAGE); clipToOutline = true
        }
        addView(image, LinearLayout.LayoutParams(-1, -2))
        add(label(title, Type.Label).apply { singleLine() }, Space.S)
        val caption = label("", Type.Caption, R.color.mv_muted).apply { singleLine() }.also { add(it, Space.XS) }
        thumbnail(image, ticket, caption)
    }
    private fun monthCard(month: String, tickets: List<Ticket>): LinearLayout = column().apply {
        val title = Presentation.monthLabel(month)
        isClickable = true; isFocusable = true; foreground = ripple(); contentDescription = "查看${title}的${tickets.size}张电影票"
        setOnClickListener { model.month = month; navigate("month") }
        val card = this
        val description = contentDescription
        val problems = mutableMapOf<String, String>()
        val feedback = label("", Type.Caption, R.color.mv_muted).apply { isVisible = false }
        fun photo(ticket: Ticket?, tilt: Float) = FrameLayout(this@MainActivity).apply {
            background = rounded(R.color.mv_background, Radius.PHOTO, R.color.mv_line); elevation = dp(Size.PHOTO_ELEVATION).toFloat()
            rotation = tilt; setPadding(dp(Space.S), dp(Space.S), dp(Space.S), dp(Space.S))
            importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
            if (ticket != null) addView(ImageView(this@MainActivity).apply {
                scaleType = ImageView.ScaleType.CENTER_CROP; background = rounded(R.color.mv_soft, Radius.PHOTO); clipToOutline = true
            }.also { image ->
                thumbnail(image, ticket) { problem ->
                    if (problem.isEmpty()) problems.remove(ticket.id) else problems[ticket.id] = problem
                    val message = problems.values.distinct().joinToString("；")
                    feedback.text = message
                    feedback.isVisible = message.isNotEmpty()
                    card.contentDescription = if (message.isEmpty()) description else "$description。$message"
                }
            }, FrameLayout.LayoutParams(-1, -1))
        }
        val inset = dp(Space.M)
        addView(FrameLayout(this@MainActivity).apply {
            addView(photo(tickets.getOrNull(1), Size.PHOTO_TILT), FrameLayout.LayoutParams(-1, -1).apply { setMargins(inset * 2, inset, inset / 2, inset) })
            addView(photo(tickets.first(), -Size.PHOTO_TILT / 2), FrameLayout.LayoutParams(-1, -1).apply { setMargins(inset / 2, inset, inset * 2, inset) })
        }, LinearLayout.LayoutParams(-1, dp(Size.MONTH_STACK)))
        add(label(title, Type.Subtitle), Space.XS)
        add(label("${tickets.size} 张", Type.Caption, R.color.mv_muted), Space.XS)
        add(feedback, Space.XS)
    }
    private fun subPage(title: String): LinearLayout = scrollColumn().apply {
        addWrapped(backAction("我的", "mine")); add(pageTitle(title), Space.XS)
    }
    private fun accountScreen(state: AppState) {
        val body = subPage("账户与登录")
        val email = state.session?.email.orEmpty()
        body.add(row().apply {
            addView(avatar(email), LinearLayout.LayoutParams(dp(Size.AVATAR), dp(Size.AVATAR)))
            addView(column().apply {
                setPadding(dp(Space.L), 0, 0, 0)
                add(label(email.ifBlank { "当前账号" }, Type.Subtitle).apply { singleLine() })
                add(label("同账号设备共享票夹与图片", Type.Caption, R.color.mv_muted), Space.XS)
            }, LinearLayout.LayoutParams(0, -2, 1f))
        }, Space.L)

        body.add(sectionTitle("封面显示"), Space.XL)
        body.add(panel().apply {
            add(label("同一账号的 Web 与 Android 共用此设置。"), Space.M)
            val preference = state.coverPreference
            if (preference == null) {
                add(label(state.coverPreferenceError.ifBlank { "正在读取封面设置…" }), Space.M)
                add(action("读取封面设置", clicked = controller::refreshCoverPreference), Space.M)
            } else {
                add(label(if (preference == "poster") "当前：展示电影海报" else "当前：仅展示原票照片"), Space.M)
                add(action(if (preference == "poster") "切换为仅展示原票照片" else "切换为展示电影海报") {
                    controller.setCoverPreference(if (preference == "poster") "original" else "poster")
                }, Space.M)
            }
        }, Space.M)
        body.add(sectionTitle("登录方式"), Space.XL)
        body.add(panel().apply {
            add(label("绑定后可使用任一方式独立登录当前票夹。其他票夹的登录方式不能合并到此账号。"), Space.M)
            val methods = state.accountMethods
            if (methods == null) add(action("读取登录方式", clicked = controller::refreshAccountMethods), Space.M)
            else {
                add(label("Google：" + if (methods.google.linked) "已绑定 · ${methods.google.email}" else "未绑定"), Space.M)
                if (!methods.google.linked && state.session?.googleEnabled == true) {
                    if (methods.password.linked) add(label("请绑定使用另一个邮箱的 Google 账号。", Type.Caption), Space.S)
                    add(action("绑定 Google") { controller.linkGoogle(::openUrl) }, Space.S)
                }
                add(label("邮箱密码：" + if (methods.password.linked) "已添加 · ${methods.password.email}" else "未添加"), Space.M)
                if (!methods.password.linked && state.session?.emailEnabled == true) {
                    if (methods.google.linked) add(label("Google 先登录时，请使用另一个可收验证码的邮箱设置密码。", Type.Caption), Space.S)
                    if (state.accountPasswordEmail != null) add(action("输入验证码并完成添加") { accountPasswordDialog("confirm", state.accountPasswordEmail) }, Space.S)
                    add(action("添加新邮箱密码") { accountPasswordDialog("register") }, Space.S)
                    add(action("绑定已有邮箱密码", ButtonKind.Text) { accountPasswordDialog("link") }, Space.S)
                    if (state.accountPasswordEmail == null) add(action("已有邮件验证码", ButtonKind.Text) { accountPasswordDialog("confirm") }, Space.S)
                }
            }
            setPadding(paddingLeft, paddingTop, paddingRight, dp(Space.L))
        }, Space.M)

        body.add(panel().apply {
            setPadding(dp(Space.L), dp(Space.XS), dp(Space.L), dp(Space.XS))
            add(listRow(R.drawable.ic_logout, "退出", danger = true) {
                MaterialAlertDialogBuilder(this@MainActivity).setTitle("退出登录？").setMessage("退出后停止同步与传输；云端记录和本机文件保留。").setNegativeButton("取消", null)
                    .setPositiveButton("退出") { _, _ -> controller.logout() }.show()
            })
        }, Space.XL)
    }
    private fun syncScreen(state: AppState) {
        val body = subPage("同步与设备")
        body.add(action("网络监控") { navigate("network") }, Space.L)
        body.add(sectionTitle("本机图片缓存"), Space.XL)
        body.add(panel().apply {
            setPadding(dp(Space.L), dp(Space.L), dp(Space.L), dp(Space.XS))
            if (state.cache.readable) {
                add(label("${state.cache.files} 个文件", Type.Subtitle))
                add(label("${Presentation.bytes(state.cache.bytes)} / ${Presentation.bytes(state.cache.limit)}", Type.Caption, R.color.mv_muted), Space.XS)
                add(LinearProgressIndicator(this@MainActivity).apply {
                    max = 1000; progress = if (state.cache.limit > 0) (state.cache.bytes * 1000 / state.cache.limit).toInt().coerceIn(0, 1000) else 0
                    trackThickness = dp(Size.PROGRESS); trackCornerRadius = dp(Size.PROGRESS) / 2
                    setIndicatorColor(getColor(R.color.mv_ink)); trackColor = getColor(R.color.mv_soft)
                    importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
                }, Space.M)
            } else add(label("文件数量与容量未知 · 缓存目录暂不可读", color = R.color.mv_muted))
            if (state.cache.error.isNotBlank()) add(label(state.cache.error, color = R.color.mv_error), Space.S)
            addDivider(Space.M)
            add(listRow(R.drawable.ic_trash, "清空本机图片缓存") {
                MaterialAlertDialogBuilder(this@MainActivity).setTitle("清空本机图片缓存？").setMessage("电影票记录会保留。再次查看图片时需要从服务器或同账号设备获取。").setNegativeButton("取消", null)
                    .setPositiveButton("清空") { _, _ -> controller.clearCache() }.show()
            })
        }, Space.M)

        body.add(sectionTitle("设备间传输"), Space.XL)
        body.add(panel().apply {
            add(SwitchMaterial(this@MainActivity).apply {
                text = "允许同账号设备传输图片"; style(Type.Subtitle); setTextColor(getColor(R.color.mv_ink))
                minHeight = dp(Size.BUTTON); isChecked = state.peer.enabled
                setOnCheckedChangeListener { _, enabled -> controller.setPeerEnabled(enabled) }
            })
            addDivider()
            add(label(when { !state.peer.enabled -> "设备间传输已关闭"; state.peer.registered -> "本机已在线，可与同账号设备交换图片"; else -> "等待连接" }), Space.M)
            add(label("发送中 ${state.peer.sending} · 接收中 ${state.peer.receiving}", Type.Caption, R.color.mv_muted), Space.XS)
            if (state.peer.error.isNotBlank()) add(label(state.peer.error, color = R.color.mv_error), Space.S)
            if (state.peer.devices.isEmpty()) add(label("暂无在线设备。", Type.Caption, R.color.mv_muted), Space.S)
            state.peer.devices.forEach { device ->
                addDivider(Space.M)
                add(label(device.label.ifBlank { device.peerId } + if (device.peerId == state.peer.peerId) "（本机）" else "", Type.Subtitle), Space.M)
                add(label("${device.platform ?: "平台未提供"} · ${device.cacheCount?.let { "$it 个可共享文件" } ?: "共享文件数未知"}", Type.Caption, R.color.mv_muted), Space.XS)
            }
            setPadding(paddingLeft, paddingTop, paddingRight, dp(Space.L))
        }, Space.M)

        if (state.peer.transfers.isNotEmpty()) {
            body.add(sectionTitle("最近传输"), Space.XL)
            body.add(panel().apply {
                state.peer.transfers.take(50).forEachIndexed { index, transfer ->
                    if (index > 0) addDivider()
                    add(column().apply {
                        setPadding(0, dp(Space.M), 0, dp(Space.M))
                        add(label("${if (transfer.direction == "send") "发送" else "接收"} · ${Presentation.transfer(transfer.status)} · ${Presentation.bytes(transfer.bytes)}"))
                        add(label(Presentation.route(transfer.route), Type.Caption, R.color.mv_muted), Space.XS)
                        if (transfer.error.isNotBlank()) add(label(transfer.error, Type.Caption, R.color.mv_error), Space.XS)
                    })
                }
            }, Space.M)
        }

        body.add(panel().apply {
            setPadding(dp(Space.L), dp(Space.XS), dp(Space.L), dp(Space.XS))
            add(listRow(R.drawable.ic_refresh, "刷新状态", clicked = controller::refresh))
        }, Space.XL)
    }
    private fun aboutScreen() {
        val body = subPage("关于与隐私")
        addUpdatePanel(body)
        body.add(sectionTitle("关于海报数据"), Space.XL)
        body.add(panel().apply {
            addView(ImageView(this@MainActivity).apply {
                setImageResource(R.drawable.tmdb_logo); contentDescription = "TMDB"
                scaleType = ImageView.ScaleType.FIT_START; adjustViewBounds = true
            }, LinearLayout.LayoutParams(dp(150), dp(65)).apply { topMargin = dp(Space.L) })
            add(label("This product uses the TMDB API but is not endorsed or certified by TMDB.", Type.Caption), Space.M)
            add(action("TMDB 数据与使用条款", ButtonKind.Text) { openUrl("https://www.themoviedb.org/api-terms-of-use") }, Space.S)
        }, Space.M)
    }
    private fun exportNetwork(page: NetworkMonitorScreen, report: NetworkReport, format: NetworkReportFormat, share: Boolean) {
        if (!active || networkScreen !== page || !page.current() || !report.current()) return
        if (!share) {
            if (model.networkDocumentRequested) { page.message("请先完成或取消上一次文件选择。"); return }
            model.pendingNetworkReport = report to format; model.networkDocumentRequested = true
            runCatching { networkDocument.launch("keepsite-network-${System.currentTimeMillis()}.${format.extension}") }.onFailure {
                model.pendingNetworkReport = null; model.networkDocumentRequested = false; page.message("当前设备无法选择保存位置。")
            }
            return
        }
        networkExport?.close(); page.message("正在生成报告…")
        networkExport = controller.renderNetworkReport(report, format) { text ->
            if (!active || isFinishing || isDestroyed || networkScreen !== page || !page.current() || !report.current()) return@renderNetworkReport
            if (text == null) { page.message("报告已失效或暂不可用，请重新生成。"); return@renderNetworkReport }
            if (text.length > 120 * 1024) { page.message("报告较大，请使用保存文件以保留完整内容。"); return@renderNetworkReport }
            val intent = Intent(Intent.ACTION_SEND).apply { type = format.mime; putExtra(Intent.EXTRA_TEXT, text); putExtra(Intent.EXTRA_TITLE, "Keepsite 网络诊断") }
            if (active && networkScreen === page && page.current() && report.current()) {
                runCatching { startActivity(Intent.createChooser(intent, "分享诊断报告")) }.onFailure { page.message("当前设备没有可用的分享应用。") }
            }
        }
    }
    private fun addUpdatePanel(body: LinearLayout) {
        val panel = UpdatePanel(this) { action, identity ->
            when (action) {
                UpdateAction.CHECK -> model.updates.check()
                UpdateAction.RETRY -> model.updates.retryFresh()
                UpdateAction.CANCEL -> model.updates.cancel()
                UpdateAction.MOBILE -> model.updates.retryFresh(metered = true, expectedIdentity = identity)
                UpdateAction.INSTALL -> {
                    if (!updateInstallGuard().allows(manual = true)) Toast.makeText(this, "请先完成当前编辑或账号输入，再安装更新。", Toast.LENGTH_SHORT).show()
                    else model.updates.requestInstall(manual = true, sourceAllowed = packageManager.canRequestPackageInstalls())
                }
            }
        }
        updatePanels += panel; panel.render(model.updates.state); body.add(panel, Space.M)
    }
    private fun updateInstallGuard(): UpdateInstallGuard {
        val state = controller.snapshot()
        val value = UpdateInstallGuard(resumedForUpdates, ::binding.isInitialized && window.decorView.hasWindowFocus(), state.draft != null,
            model.awaitingDraft, state.busy.isNotBlank(), model.route == "account" || accountDialog?.isShowing == true ||
                UpdateInstallGuard.accountInputsActive(authInputs.map { it.isShown to it.text.isNotBlank() }),
            model.updatePickerOpen, state.session?.authenticated == true,
            diagnosticsInteraction = model.route == "network" || model.networkDocumentRequested)
        model.updates.updateGuard(value); return value
    }
    private fun renderUpdates(state: UpdateUiState) {
        updatePanels.forEach { it.render(state) }
        val outgoing = state.command
        if (outgoing != null && launchingUpdate != outgoing.token) {
            launchingUpdate = outgoing.token
            model.updates.issue(outgoing.token) { command ->
                if (command == null) { if (launchingUpdate == outgoing.token) launchingUpdate = null; return@issue }
                if (!updateInstallGuard().allows(command.manual)) {
                    if (launchingUpdate == command.token) launchingUpdate = null
                    model.updates.notLaunched(command.token); return@issue
                }
                try {
                    if (command.kind == HandoffKind.PERMISSION) {
                        updateResults.launch(command.token, command.kind, Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, "package:$packageName".toUri()))
                    }
                    else {
                        val uri = command.contentUri.toUri()
                        updateResults.launch(command.token, command.kind, Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
                            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION).apply { clipData = ClipData.newRawUri("应用更新", uri) })
                    }
                } catch (_: RuntimeException) {
                    if (launchingUpdate == command.token) launchingUpdate = null
                    updateResults.failed(command.token)
                    model.updates.launchFailed(command.token)
                }
            }
        } else considerUpdateInstall()
    }
    private fun considerUpdateInstall() {
        if (!::binding.isInitialized) return
        val update = model.updates.state
        val explicitContinuation = update.continuePermission
        if (updateInstallGuard().shouldRequest(update.status is UpdateStatus.Ready, update.busy, update.command != null,
                update.automaticAllowed, explicitContinuation, update.error.isNotBlank()))
            model.updates.requestInstall(manual = explicitContinuation, sourceAllowed = packageManager.canRequestPackageInstalls())
    }
    private fun accountPasswordDialog(mode: String, fixedEmail: String? = null) {
        val fields = column().apply { setPadding(dp(Space.L), dp(Space.S), dp(Space.L), 0) }
        val email = input("邮箱", 254).apply { inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS; setText(fixedEmail.orEmpty()); isEnabled = fixedEmail == null }
        val code = input("邮件验证码", 100)
        val password = input(if (mode == "link") "已有邮箱密码" else if (mode == "confirm") "刚设置的密码" else "设置密码", 128).apply {
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
            setAutofillHints(if (mode == "link") View.AUTOFILL_HINT_PASSWORD else "newPassword")
        }
        fields.add(label("邮箱", Type.Label)); fields.add(email, Space.S)
        if (mode == "confirm") { fields.add(label("邮件验证码", Type.Label), Space.M); fields.add(code, Space.S) }
        fields.add(label(password.hint.toString(), Type.Label), Space.M); fields.add(password, Space.S)
        fields.add(label(if (mode == "register") "密码需为 8–128 个字符，不限制字符组合。" else if (mode == "confirm") "请输入刚设置的密码。" else "请输入已有邮箱密码。", Type.Caption), Space.S)
        accountDialog?.dismiss()
        val builder = MaterialAlertDialogBuilder(this).setTitle(if (mode == "confirm") "验证并添加邮箱密码" else if (mode == "link") "绑定已有邮箱密码" else "添加新邮箱密码")
            .setView(fields).setNegativeButton("取消", null).setPositiveButton(if (mode == "register") "发送验证邮件" else "验证并绑定", null)
        if (mode == "confirm") builder.setNeutralButton("重发验证码", null)
        val dialog = builder.create()
        accountDialog = dialog
        dialog.setOnShowListener {
            if (mode == "confirm") dialog.getButton(androidx.appcompat.app.AlertDialog.BUTTON_NEUTRAL).setOnClickListener {
                if (email.text.isNullOrBlank()) email.error = "请填写邮箱" else controller.resendEmail(email.text.toString())
            }
            dialog.getButton(androidx.appcompat.app.AlertDialog.BUTTON_POSITIVE).setOnClickListener {
                if (email.text.isNullOrBlank()) { email.error = "请填写邮箱"; return@setOnClickListener }
                if (mode == "confirm" && code.text.isNullOrBlank()) { code.error = "请填写邮件验证码"; return@setOnClickListener }
                if (password.text.isNullOrEmpty()) { password.error = "请填写密码"; return@setOnClickListener }
                controller.addAccountPassword(mode, email.text.toString(), password.text.toString(), code.text.toString())
                password.text?.clear(); dialog.dismiss()
            }
        }
        dialog.setOnDismissListener { password.text?.clear(); if (accountDialog === dialog) accountDialog = null }
        dialog.show()
    }
    private fun openUrl(url: String) {
        if (!Presentation.safeExternalUrl(url)) return
        runCatching { startActivity(Intent(Intent.ACTION_VIEW, url.toUri())) }.onFailure {
            MaterialAlertDialogBuilder(this).setMessage("当前设备没有可打开此链接的浏览器。").setPositiveButton("知道了", null).show()
        }
    }
}
