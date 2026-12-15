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
import android.view.inputmethod.EditorInfo
import android.widget.*
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.appcompat.app.AppCompatActivity
import androidx.appcompat.app.AppCompatDelegate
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
    private val journal get() = model.journal
    private val selection get() = model.selection
    private var toolsDialog: android.app.Dialog? = null
    private var libraryActions: LibraryActions? = null
    private var backdrop: PosterBackdrop? = null
    private var editorNote: EditText? = null
    private var editorConflict: LinearLayout? = null
    private var editorCounter: TextView? = null
    private lateinit var binding: ActivityMainBinding
    private val imageExecutor = Executors.newFixedThreadPool(2)
    private val media = mutableListOf<MediaPresenter>()
    private var subscription: Closeable? = null
    private var updateSubscription: Closeable? = null
    private var pendingPermission: String? = null
    private var offeredUpdate: String? = null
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
    private var adapter: TicketAdapter? = null
    private var ticketGrid: RecyclerView? = null
    private var arrivals: MaterialButton? = null
    private var detailCover: MediaPresenter? = null
    private var deleteDialog: android.app.Dialog? = null
    private var zoomHash: String? = null
    private var zoomDialog: android.app.Dialog? = null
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

    override fun onCreate(savedInstanceState: Bundle?) {
        delegate.localNightMode = if (JournalSettings(application).night) AppCompatDelegate.MODE_NIGHT_YES else AppCompatDelegate.MODE_NIGHT_NO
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
        WindowCompat.getInsetsController(window, binding.root).apply {
            isAppearanceLightNavigationBars = !journal.night
            isAppearanceLightStatusBars = !journal.night
        }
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
                    selection.active -> endSelection()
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
    override fun onPause() { pendingPermission = null; resumedForUpdates = false; updateInstallGuard(); super.onPause() }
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
        if (model.route == "detail") model.detailScroll = (binding.content.getChildAt(0) as? ScrollView)?.scrollY ?: 0
        if (model.route in listOf("library", "month")) model.listPosition = adapter?.position()
        releaseScreen(); screenKey = null; controller.setForeground(false); super.onStop()
    }
    override fun onDestroy() { updateResults.close(); imageExecutor.shutdownNow(); super.onDestroy() }
    private fun releaseScreen(keepZoom: Boolean = false) {
        deleteDialog?.dismiss(); deleteDialog = null; detailCover = null
        toolsDialog?.dismiss(); toolsDialog = null
        libraryActions = null; backdrop?.close(); backdrop = null
        editorNote = null; editorCounter = null; editorConflict = null
        if (!keepZoom) { zoomDialog?.dismiss(); zoomDialog = null; zoomHash = null }
        ticketGrid = null; arrivals = null
        updateCoverNotice = null
        updatePanels.clear(); authInputs = emptyList()
        editorNoticePlacement?.close(); editorNoticePlacement = null; editorLayout = null
        adapter?.close(); adapter = null; media.forEach { it.close() }; media.clear()
        editorPhoto = null; editorFields = emptyList(); editorDate = null
        editorSave = null; editorStatus = null; editorPhotoButton = null
        libraryEmpty = null; libraryDraft = null
    }
    private fun navigate(route: String) {
        if (route != model.route) selection.cancel()
        if (model.route == "detail") model.detailScroll = (binding.content.getChildAt(0) as? ScrollView)?.scrollY ?: 0
        model.route = route; screenKey = null; render(controller.snapshot())
        if (route == "account") controller.refreshAccountMethods()
    }
    private fun parentRoute(route: String): String = when (route) {
        "detail" -> model.detailFrom
        "month" -> model.monthFrom
        "review" -> model.reviewFrom
        "account", "sync", "about" -> "mine"
        else -> "library"
    }
    private fun section(route: String): String = if (route in listOf("library", "editor", "mine")) route else section(parentRoute(route))
    private fun routeTitle(route: String): String = when (route) {
        "mine" -> "我的"
        "review" -> "观影回顾"
        "month" -> model.month?.let(Presentation::monthLabel) ?: "我的"
        else -> "票夹"
    }
    private fun redraw() { screenKey = null; render(controller.snapshot()) }
    private fun render(state: AppState) {
        if (!active) return
        val nextAccount = state.session?.userId
        val changedAccount = model.libraryAccount != nextAccount
        if (changedAccount) {
            journal.bind(nextAccount)
            model.filter = JournalFilter.ALL; selection.cancel(); model.day = null
            model.monthFrom = "mine"; model.noteOnly = false; model.detailExpanded = false
            model.reviewFrom = "library"; model.reviewScroll = 0; model.reviewYear = null; model.typedNote = null
            model.libraryAccount = nextAccount; model.libraryQuery = ""; model.librarySort = 0
            model.allMonths = false; model.transferDetails = false; model.originalExpanded = false; model.detailScroll = 0; model.listPosition = null
            model.feedback = null; model.afterDraftRoute = "library"
        }
        if (nextAccount != account || changedAccount) {
            accountDialog?.dismiss(); accountDialog = null
            account = nextAccount; model.route = "library"; model.detailId = null; model.detailFrom = "library"; model.month = null; model.mineScroll = 0
            model.awaitingDraft = false; model.editorWasOpen = false; screenKey = null; releaseScreen()
        }
        if (state.feedback != null && model.feedback !== state.feedback) {
            model.feedback = state.feedback
            Toast.makeText(this, state.feedback.text, Toast.LENGTH_SHORT).show()
        }
        if (model.awaitingDraft && state.draft != null) {
            if (model.route == "detail") model.detailScroll = (binding.content.getChildAt(0) as? ScrollView)?.scrollY ?: 0
            selection.cancel()
            model.awaitingDraft = false; model.route = "editor"; screenKey = null
        }
        if (model.route == "editor" && state.draft != null) model.editorWasOpen = true
        if (model.route == "editor" && state.draft == null && model.editorWasOpen) {
            model.typedNote = null; model.noteOnly = false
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
                        else { model.noteOnly = false; model.afterDraftRoute = "library"; model.awaitingDraft = true; controller.newDraft() }
                    } else if (model.route == "editor") leaveDraft(route) else navigate(route)
                }, LinearLayout.LayoutParams(0, -2, 1f))
            }
        }
        for (index in 0 until binding.navigation.childCount) {
            val item = binding.navigation.getChildAt(index) as LinearLayout
            item.isSelected = item.tag == section(model.route)
            val color = getColor(when {
                item.tag == "editor" -> R.color.mv_on_primary
                item.isSelected -> R.color.mv_accent
                else -> R.color.mv_muted
            })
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
            model.route == "detail" -> listOf("detail", state.coverPreference, state.capabilities, state.tickets.find { it.id == model.detailId })
            model.route == "mine" -> listOf("mine", state.session.name, state.session.email, state.ready, state.coverPreference,
                state.tickets.map { listOf(it.id, it.note, it.fields.title, it.fields.showtime, it.createdAt, it.cover.assetId, it.cover.sha256, it.original.assetId, it.original.sha256) })
            model.route == "review" -> listOf("review", state.ready, state.tickets, state.coverPreference)
            model.route == "month" -> listOf("month", model.month)
            model.route == "account" -> listOf("account", state.session.email, state.session.emailEnabled, state.session.googleEnabled, state.accountMethods, state.accountPasswordEmail, state.coverPreference, state.coverPreferenceError)
            model.route == "sync" -> listOf("sync", state.cache, state.peer, state.lastSyncMillis)
            model.route == "about" -> "about"
            else -> "library"
        }
        if (key != screenKey) {
            val oldScroll = (binding.content.getChildAt(0) as? ScrollView)?.scrollY ?: 0
            val restoreScroll = when {
                model.route == "mine" -> model.mineScroll
                model.route == "review" -> model.reviewScroll
                model.route == "detail" -> if ((screenKey as? List<*>)?.firstOrNull() == "detail") oldScroll else model.detailScroll
                model.route in listOf("account", "sync") && (screenKey as? List<*>)?.firstOrNull() == model.route -> oldScroll
                else -> null
            }
            val sameDetail = model.route == "detail" && (screenKey as? List<*>)?.firstOrNull() == "detail"
            val current = if (sameDetail) state.tickets.find { it.id == model.detailId } else null
            val keepZoom = current != null && zoomHash != null &&
                (zoomHash == current.original.sha256 || zoomHash == current.poster?.sha256)
            val retain = detailCover?.displayed.takeIf { current != null }
            releaseScreen(keepZoom); binding.content.removeAllViews(); screenKey = key
            when {
                state.session == null -> scrollColumn().apply {
                    gravity = Gravity.CENTER
                    add(label("正在载入账号…", color = R.color.mv_muted).apply { gravity = Gravity.CENTER })
                    add(action("重试连接", clicked = controller::refresh), Space.L)
                    addUpdatePanel(this)
                }
                !authenticated -> authScreen(state.session!!)
                model.route == "editor" -> editorScreen(state)
                model.route == "detail" -> detailScreen(state, retain)
                model.route == "mine" -> mineScreen(state)
                model.route == "month" -> libraryScreen(model.month)
                model.route == "review" -> reviewScreen(state)
                model.route == "account" -> accountScreen(state)
                model.route == "sync" -> syncScreen(state)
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
            if (add) { background = rounded(R.color.mv_primary, Radius.PANEL); scaleType = ImageView.ScaleType.CENTER }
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
        ViewCompat.setAccessibilityHeading(binding.brand, true)
        binding.review.setOnClickListener {
            model.reviewFrom = model.route; model.reviewScroll = 0
            model.listPosition = adapter?.position() ?: model.listPosition
            navigate("review")
        }
        binding.themeToggle.apply {
            contentDescription = getString(if (journal.night) R.string.journal_day else R.string.journal_night)
            setImageResource(if (journal.night) R.drawable.ic_sun else R.drawable.ic_moon)
            setOnClickListener {
                journal.night = !journal.night
                delegate.localNightMode = if (journal.night) AppCompatDelegate.MODE_NIGHT_YES else AppCompatDelegate.MODE_NIGHT_NO
            }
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
        binding.root.setBackgroundColor(getColor(if (authenticated) R.color.mv_background else R.color.mv_auth))
        binding.header.isVisible = !keyboardVisible && (!authenticated || model.route != "editor")
        binding.review.isVisible = authenticated && model.route in setOf("library", "mine")
        binding.themeToggle.isVisible = authenticated
        libraryActions?.updateVisibility(keyboardVisible)
        binding.connection.isVisible = !keyboardVisible && authenticated && !controller.snapshot().connected
        binding.navigation.isVisible = !keyboardVisible && authenticated
    }
    private fun scrollColumn(): LinearLayout {
        val column = BoundedColumn(this).apply { maxWidth = dp(Size.CONTENT_MAX); setPadding(dp(Space.PAGE), dp(Space.S), dp(Space.PAGE), dp(Space.XXL)) }
        val scroll = ScrollView(this).apply { isFillViewport = true; isVerticalScrollBarEnabled = false; addView(column, FrameLayout.LayoutParams(-1, -2, Gravity.CENTER_HORIZONTAL)) }
        binding.content.addView(scroll, ViewGroup.LayoutParams(-1, -1)); return column
    }
    private fun pageTitle(text: String): TextView = label(text, Type.Display, heading = true)
    private fun sectionTitle(text: String): TextView = label(text, Type.Title, heading = true)
    private fun setAuthMode(mode: String) { model.authForm.open(mode); redraw() }
    private fun LinearLayout.addWrapped(view: View, top: Int = 0, gravity: Int = Gravity.START) {
        addView(view, LinearLayout.LayoutParams(-2, -2).apply { topMargin = dp(top); this.gravity = gravity })
    }
    private fun authScreen(session: Session) {
        val shell = scrollColumn()
        val body = panel().apply { setPadding(dp(Space.L), dp(Space.XS), dp(Space.L), dp(Space.XL)) }
        shell.add(body, Space.S)
        addUpdatePanel(shell)
        val titles = mapOf("login" to "欢迎回来", "register" to "创建账号", "verify" to "验证邮箱", "forgot" to "找回密码", "reset" to "设置新密码")
        val hints = mapOf("login" to "登录后继续整理你的电影票。", "register" to "用邮箱创建账号，开始记录每一次观影。", "verify" to "输入邮件中的验证码，完成账户验证。",
            "forgot" to "填写注册邮箱，我们会发送密码重置验证码。", "reset" to "输入邮件验证码和新密码，重新登录你的票夹。")
        body.add(pageTitle(titles[model.authForm.mode] ?: "登录"), Space.L)
        if (!session.configured) {
            body.add(label("服务器尚未配置身份验证，请稍后重试。", color = R.color.mv_muted), Space.S)
            body.add(action("重新连接", clicked = controller::refresh), Space.XL); return
        }
        body.add(label(hints[model.authForm.mode].orEmpty(), color = R.color.mv_muted), Space.S)
        if (model.authForm.mode == "login") {
            body.add(action("以游客身份体验", clicked = controller::startGuest).apply {
                backgroundTintList = ColorStateList.valueOf(getColor(R.color.mv_tint))
                setTextColor(getColor(R.color.mv_accent))
                setIconResource(R.drawable.ic_person)
            }, Space.XL)
            body.add(label("自带 6 张示例票，保留 7 天。绑定登录方式后可长期保留，未绑定就退出将无法找回。",
                Type.Caption, R.color.mv_muted).apply { gravity = Gravity.CENTER }, Space.S)
        }
        if (session.googleEnabled && model.authForm.mode in listOf("login", "register")) {
            body.add(action("使用 Google 继续") { controller.startGoogle(::openUrl) }, Space.M)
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
            if (model.authForm.mode in listOf("login", "register", "reset")) {
                body.add(password, Space.M)
                body.add(row().apply {
                    gravity = Gravity.END
                    if (model.authForm.mode == "login") {
                        addView(action("忘记密码？", ButtonKind.Quiet) { setAuthMode("forgot") }.apply { style(Type.Label) })
                        addView(View(this@MainActivity), LinearLayout.LayoutParams(0, 0, 1f))
                    }
                    addView(passwordToggle(password))
                })
            }
            if (model.authForm.mode in listOf("register", "reset")) body.add(label("密码需为 8–128 个字符，不限制字符组合。", Type.Caption), Space.S)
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
    private fun guestDate(expiresAt: Long): String =
        java.text.SimpleDateFormat("MM/dd HH:mm", java.util.Locale.CHINA).format(java.util.Date(expiresAt))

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
        val split = resources.configuration.run { screenHeightDp < 500 && screenWidthDp >= 540 }
        val box = (if (split) row() else column()).apply { setPadding(dp(Space.PAGE), dp(Space.S), dp(Space.PAGE), 0) }
        val header = column()
        val top = JournalHeaderScroll(this).apply { addView(header, FrameLayout.LayoutParams(-1, -2)) }
        if (split) box.addView(top, LinearLayout.LayoutParams(dp(Size.CONTROLS), -1).apply { marginEnd = dp(Space.L) })
        else box.add(top)
        if (month != null) header.addWrapped(backAction(routeTitle(model.monthFrom), model.monthFrom))
        val controls = LibraryActions(this, model, month, { updateLibrary(controller.snapshot()) }, ::showTools)
        libraryActions = controls
        controls.attach(header)
        controls.pin.setOnClickListener { chooseBackground() }
        controls.shuffle.setOnClickListener { adapter?.visible?.randomOrNull()?.let { openDetail(it, model.route) } }
        controls.refresh.setOnClickListener { controller.refreshLibrary(); adapter?.retryFailedImages() }
        controls.reviewDay.setOnClickListener { if (month != null) chooseDay(month) }
        controls.begin.setOnClickListener {
            currentFocus?.clearFocus()
            WindowCompat.getInsetsController(window, binding.root).hide(WindowInsetsCompat.Type.ime())
            selection.start(); updateSelection()
        }
        controls.cancel.setOnClickListener { endSelection() }
        controls.all.setOnClickListener {
            val visible = adapter?.visible ?: return@setOnClickListener
            if (selection.ids.size == visible.size) { selection.cancel(); selection.start() }
            else if (!selection.include(visible)) selectionLimit()
            updateSelection()
        }
        controls.delete.setOnClickListener {
            confirmDeletion(adapter?.visible.orEmpty().filter { it.id in selection.ids })
        }
        val expiry = controller.snapshot().session?.guestExpiresAt
        if (month == null && expiry != null) {
            val brief = split || resources.configuration.run { screenWidthDp < 360 || fontScale > 1.1f }
            controls.guest.text = getString(if (brief) R.string.journal_expiry_short else R.string.journal_expiry, guestDate(expiry))
            controls.guest.setOnClickListener { navigate("account") }
        }
        controls.updateVisibility(keyboardVisible)
        libraryDraft = action("继续未完成的录入") { navigate("editor") }.also { header.add(it, Space.S) }
        addCoverNotice(header)
        libraryEmpty = label("", color = R.color.mv_muted).apply {
            gravity = Gravity.CENTER; setPadding(0, dp(Space.L), 0, dp(Space.L))
        }
        val grid = RecyclerView(this).apply { setPadding(0, dp(Space.L), 0, dp(Space.L)); clipToPadding = false; itemAnimator = null }
        val manager = StaggeredGridLayoutManager(if (journal.list) 1 else 2, StaggeredGridLayoutManager.VERTICAL)
        grid.layoutManager = manager
        grid.addItemDecoration(object : RecyclerView.ItemDecoration() {
            override fun getItemOffsets(outRect: Rect, view: View, parent: RecyclerView, state: RecyclerView.State) {
                val gap = dp(Space.M); val columns = manager.spanCount
                val span = ((view.layoutParams as? StaggeredGridLayoutManager.LayoutParams)?.spanIndex ?: 0).coerceIn(0, columns - 1)
                outRect.set(gap * span / columns, 0, gap - gap * (span + 1) / columns, dp(Space.L))
            }
        })
        grid.addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ ->
            val minimum = dp((156 * resources.configuration.fontScale.coerceAtLeast(1f)).toInt())
            val columns = if (journal.list) 1 else (grid.width / minimum).coerceIn(1, 4)
            if (manager.spanCount != columns) { manager.spanCount = columns; grid.invalidateItemDecorations() }
        }
        ticketGrid = grid
        adapter = TicketAdapter(); grid.adapter = adapter
        val surface = FrameLayout(this)
        surface.addView(grid, FrameLayout.LayoutParams(-1, -1))
        arrivals = action("") { adapter?.revealIncoming() }.also {
            it.isVisible = false
            it.accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
            surface.addView(it, FrameLayout.LayoutParams(-2, -2, Gravity.CENTER_HORIZONTAL or Gravity.TOP))
        }
        surface.addView(libraryEmpty, FrameLayout.LayoutParams(-1, -2, Gravity.CENTER))
        box.addView(surface, if (split) LinearLayout.LayoutParams(0, -1, 1f) else LinearLayout.LayoutParams(-1, 0, 1f))
        binding.content.addView(box, ViewGroup.LayoutParams(-1, -1))
    }
    private fun applyBackdrop(ticket: Ticket?, detail: Boolean) {
        val poster = ticket?.artwork()
        val preference = controller.snapshot().coverPreference
        if (poster == null || preference == null || detail && (!journal.follow || preference != "poster")) {
            backdrop?.close(); backdrop = null
            return
        }
        val layer = backdrop ?: PosterBackdrop(binding.content, controller, imageExecutor, detail) {
            if (!detail) Toast.makeText(this, "背景暂不可用，已显示纯色。", Toast.LENGTH_SHORT).show()
        }.also { backdrop = it }
        layer.bind(ticket, detail)
    }

    private fun chooseBackground() {
        val owner = account ?: return
        val options = controller.snapshot().tickets.filter { it.artwork() != null }
        val body = column().apply { setPadding(dp(Space.L), 0, dp(Space.L), 0) }
        val follow = SwitchMaterial(this).apply {
            text = "详情页跟随海报配色"
            isChecked = journal.follow
            setOnCheckedChangeListener { _, value -> if (account == owner) journal.followPoster(value) }
        }
        body.add(follow)
        body.add(label("只在本机生效。私人原票照片不会用作背景。", Type.Caption, R.color.mv_muted))
        val search = input("搜索背景海报")
        if (options.size > 6) body.add(search, Space.M)
        val choices = ListView(this)
        val titles = ArrayAdapter<String>(this, android.R.layout.simple_list_item_single_choice)
        choices.choiceMode = ListView.CHOICE_MODE_SINGLE
        choices.adapter = titles
        var visible = options
        fun showResults(text: String) {
            visible = options.filter { text.isBlank() || TicketSearch.matches(text, it.fields.title, it.fields.cinema) }
            titles.clear()
            titles.add("不使用背景")
            titles.addAll(visible.map { it.fields.title.ifBlank { "待补充片名" } +
                it.fields.showtime.take(10).let { date -> if (date.isBlank()) "" else " · $date" } })
            val index = visible.indexOfFirst { it.id == journal.pinned }
            choices.clearChoices()
            if (index >= 0 || options.none { it.id == journal.pinned }) choices.setItemChecked(index + 1, true)
        }
        showResults("")
        search.doAfterTextChanged { showResults(it.toString().trim()) }
        choices.setOnItemClickListener { _, _, position, _ ->
            if (owner != controller.snapshot().session?.userId) return@setOnItemClickListener
            val selected = visible.getOrNull(position - 1)
            val latest = controller.snapshot().tickets.find { it.id == selected?.id }
            if (position > 0 && latest?.artwork() == null) {
                Toast.makeText(this, "这张海报已不可用，请重新选择。", Toast.LENGTH_SHORT).show()
            } else {
                journal.setBackground(latest)
                backdrop?.close(); backdrop = null
                updateLibrary(controller.snapshot())
            }
            toolsDialog?.dismiss()
        }
        body.addView(choices, LinearLayout.LayoutParams(-1, dp(Size.TOUCH * (options.size + 1).coerceIn(2, 5))))
        showTools(MaterialAlertDialogBuilder(this).setTitle("票夹背景").setView(body).setNegativeButton("关闭", null))
    }

    private fun chooseDay(month: String) {
        val days = screeningDays(controller.snapshot().tickets, month).toSortedMap()
        val names = listOf("整月") + days.map { (day, count) -> "${day.toInt()} 日 · $count 场" }
        val index = days.keys.indexOf(model.day) + 1
        showTools(MaterialAlertDialogBuilder(this).setTitle(Presentation.monthLabel(month))
            .setSingleChoiceItems(names.toTypedArray(), index) { dialog, chosen ->
                selection.cancel()
                model.day = days.keys.elementAtOrNull(chosen - 1)
                model.listPosition = null
                dialog.dismiss()
                updateLibrary(controller.snapshot())
            }.setNegativeButton("取消", null))
    }

    private fun showTools(builder: MaterialAlertDialogBuilder) {
        toolsDialog?.dismiss()
        toolsDialog = builder.show()
    }

    private fun selectionLimit() {
        Toast.makeText(this, "一次最多选择 $MAX_SELECTION 张电影票。", Toast.LENGTH_SHORT).show()
    }
    private fun updateSelection() {
        val items = adapter?.visible.orEmpty()
        libraryActions?.updateSelection(items.size, controller.snapshot().busy.isNotBlank())
        adapter?.paintSelection()
    }
    private fun endSelection() { selection.cancel(); updateSelection() }

    private fun confirmDeletion(tickets: List<Ticket>) {
        val owner = account ?: return
        if (tickets.isEmpty() || tickets.size > MAX_SELECTION) return
        val first = tickets.first()
        val message = if (tickets.size == 1) {
            "将删除《" + first.fields.title.ifBlank { "待补充片名" } + "》" + first.fields.showtime.replace('T', ' ') +
                " " + first.fields.cinema + "。同一账号的其他设备也将移除这张票，无法撤销。"
        } else {
            tickets.joinToString("\n") { ticket ->
                "《" + ticket.fields.title.ifBlank { "待补充片名" } + "》 " +
                    ticket.fields.showtime.replace('T', ' ').ifBlank { "时间未填写" } + " " + ticket.fields.cinema
            } + "\n\n以上电影票将从所有设备移除，无法撤销。"
        }
        deleteDialog?.dismiss()
        deleteDialog = MaterialAlertDialogBuilder(this)
            .setTitle(if (tickets.size == 1) "删除这张电影票？" else "删除选中的 " + tickets.size + " 张电影票？")
            .setMessage(message).setNegativeButton("取消", null)
            .setPositiveButton("删除") { _, _ ->
                val live = controller.snapshot()
                if (live.session?.userId != owner || live.busy.isNotEmpty()) return@setPositiveButton
                val latest = live.tickets.associateBy { it.id }
                if (tickets.any { latest[it.id]?.version != it.version }) {
                    Toast.makeText(this, "票夹已变化，请重新确认。", Toast.LENGTH_SHORT).show()
                } else if (tickets.size == 1) controller.deleteTicket(first.id)
                else controller.deleteTickets(tickets.map(Ticket::id))
            }.show()
    }
    private fun updateLibrary(state: AppState) {
        val month = model.month.takeIf { model.route == "month" }
        val query = JournalQuery(month, model.day, model.libraryQuery.trim(), model.librarySort, model.filter)
        val ordered = query.results(state.tickets)
        if (selection.active) {
            val hadSelection = selection.ids.isNotEmpty()
            selection.retain(ordered)
            if (ordered.isEmpty() || hadSelection && selection.ids.isEmpty()) selection.cancel()
        }
        libraryActions?.update(state, ordered)
        if (month == null) applyBackdrop(state.tickets.find { it.id == journal.pinned }, detail = false)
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
        adapter?.submitTickets(ordered, state.coverPreference, query)
    }
    private inner class TicketAdapter : RecyclerView.Adapter<TicketAdapter.Holder>(), Closeable {
        private var tickets = emptyList<Ticket>()
        private val bound = mutableSetOf<Holder>()
        private var coverPreference: String? = null
        private var filter: JournalQuery? = null
        private var list = journal.list
        val visible: List<Ticket> get() = tickets
        private val incoming = mutableSetOf<String>()
        private var fadeIn = emptySet<String>()
        private val manager get() = ticketGrid?.layoutManager as? StaggeredGridLayoutManager

        fun position(): ListPosition? {
            val layout = manager ?: return null
            val first = layout.findFirstVisibleItemPositions(null).filter { it >= 0 }.minOrNull() ?: return null
            val card = layout.findViewByPosition(first) ?: return null
            val ticket = tickets.getOrNull(first) ?: return null
            return ListPosition(model.month.takeIf { model.route == "month" }, ticket.id, first, layout.getDecoratedTop(card) - layout.paddingTop)
        }
        fun revealIncoming() {
            val index = tickets.indexOfFirst { it.id in incoming }
            incoming.clear()
            arrivals?.isVisible = false
            if (index >= 0) manager?.scrollToPositionWithOffset(index, 0)
        }
        fun submitTickets(value: List<Ticket>, preference: String?, options: JournalQuery) {
            if (tickets == value && coverPreference == preference && options == filter && list == journal.list) {
                paintSelection()
                return
            }
            val sameFilter = options == filter
            val month = model.month.takeIf { model.route == "month" }
            val anchor = model.listPosition?.takeIf { it.month == month } ?: if (sameFilter) position() else null
            val previous = tickets.mapTo(mutableSetOf()) { it.id }
            val ids = value.mapTo(mutableSetOf()) { it.id }
            val added = if (sameFilter && previous.isNotEmpty()) ids - previous else emptySet()
            if (!sameFilter) incoming.clear()
            incoming.retainAll(ids)
            val reading = anchor != null && (anchor.index > 0 || anchor.offset < -dp(80))
            if (reading) incoming.addAll(added)
            fadeIn = if (reading) emptySet() else added
            arrivals?.apply { isVisible = incoming.isNotEmpty(); text = getString(R.string.incoming_tickets, incoming.size) }
            if (list != journal.list) {
                list = journal.list
                val width = ticketGrid?.width ?: 0
                val minimum = dp((156 * resources.configuration.fontScale.coerceAtLeast(1f)).toInt())
                manager?.spanCount = if (list) 1 else (width / minimum).coerceIn(1, 4)
                ticketGrid?.invalidateItemDecorations()
            }
            tickets = value; coverPreference = preference; filter = options
            notifyDataSetChanged()
            if (anchor != null && tickets.isNotEmpty() && (reading || model.listPosition != null)) {
                val index = tickets.indexOfFirst { it.id == anchor.id }
                manager?.scrollToPositionWithOffset(if (index < 0) minOf(anchor.index, tickets.lastIndex) else index, anchor.offset)
            } else if (!sameFilter) manager?.scrollToPositionWithOffset(0, 0)
            if (tickets.isNotEmpty()) model.listPosition = null
        }
        fun retryFailedImages() {
            bound.filter { it.box.isAttachedToWindow }.forEach { holder ->
                tickets.getOrNull(holder.bindingAdapterPosition)?.let { ticket -> ticket.coverFor(coverPreference)?.let { holder.presenter.retryFailed(it, ticket.original.takeIf { coverPreference == "poster" }) } }
            }
        }
        inner class Holder(
            val box: LinearLayout, val image: ImageView, val title: TextView, val caption: TextView,
            val date: TextView, val meta: TextView, val badge: ImageView,
        ) : RecyclerView.ViewHolder(box) {
            var ticketId: String? = null
            var description = ""
            val presenter = MediaPresenter(controller, imageExecutor, image, caption, compact = true)
            fun paint() {
                val selected = ticketId in selection.ids
                if (badge.isVisible != selection.active || box.isSelected != selected) {
                    box.isSelected = selected
                    badge.isVisible = selection.active
                    badge.background = pill(if (selected) R.color.mv_primary else R.color.mv_panel, R.color.mv_line)
                    badge.setImageResource(if (selected) R.drawable.ic_check else 0)
                    box.background = rounded(if (selected) R.color.mv_tint else R.color.mv_panel, Radius.IMAGE,
                        if (selected) R.color.mv_primary else R.color.mv_line)
                }
                box.contentDescription = if (selection.active) {
                    (if (selected) "取消选择" else "选择") + title.text
                } else description
            }
        }
        fun paintSelection() = bound.forEach { it.paint() }
        override fun getItemViewType(position: Int) = if (list) 1 else 0
        override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): Holder {
            val line = viewType == 1
            val box = (if (line) row() else column()).apply {
                isFocusable = true; isClickable = true; foreground = ripple()
                background = rounded(R.color.mv_panel, Radius.IMAGE, R.color.mv_line)
                clipToOutline = true
            }
            val image = if (line) ImageView(this@MainActivity).apply { scaleType = ImageView.ScaleType.CENTER_CROP }
                else TicketCoverView(this@MainActivity).apply { scaleType = ImageView.ScaleType.FIT_CENTER }
            image.setBackgroundColor(getColor(R.color.mv_soft))
            val badge = ImageView(this@MainActivity).apply {
                isVisible = false; importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
                setColorFilter(getColor(R.color.mv_on_primary))
                setPadding(dp(Space.XS), dp(Space.XS), dp(Space.XS), dp(Space.XS))
            }
            val cover = FrameLayout(this@MainActivity).apply {
                addView(image, FrameLayout.LayoutParams(-1, if (line) -1 else -2))
                addView(badge, FrameLayout.LayoutParams(dp(Size.ICON), dp(Size.ICON), Gravity.TOP or Gravity.END)
                    .apply { marginEnd = dp(Space.S); topMargin = dp(Space.S) })
            }
            box.addView(cover, if (line) LinearLayout.LayoutParams(dp(Size.LIST_COVER), dp(Size.LIST_HEIGHT))
                else LinearLayout.LayoutParams(-1, -2))
            val title = label("", Type.Subtitle).apply { maxLines = 2; ellipsize = TextUtils.TruncateAt.END }
            fun secondaryLabel() = label("", Type.Caption, R.color.mv_muted)
            val date = secondaryLabel(); val caption = secondaryLabel(); val meta = secondaryLabel()
            val data = column().apply {
                setPadding(dp(Space.M), dp(Space.S), dp(Space.M), dp(Space.M))
                add(title); add(meta, Space.XS); add(date, Space.XS); add(caption, Space.XS)
            }
            box.addView(data, if (line) LinearLayout.LayoutParams(0, -2, 1f) else LinearLayout.LayoutParams(-1, -2))
            box.layoutParams = RecyclerView.LayoutParams(-1, -2)
            return Holder(box, image, title, caption, date, meta, badge)
        }
        override fun onBindViewHolder(holder: Holder, position: Int) {
            val ticket = tickets[position]; bound.add(holder)
            if (holder.ticketId != ticket.id) {
                holder.presenter.close()
                holder.ticketId = ticket.id
                holder.box.animate().cancel()
                holder.box.alpha = 1f
                if (ticket.id in fadeIn && android.animation.ValueAnimator.areAnimatorsEnabled()) {
                    holder.box.alpha = 0.6f
                    holder.box.animate().alpha(1f).setDuration(180).start()
                    fadeIn = fadeIn - ticket.id
                }
            }
            holder.title.text = ticket.fields.title.ifBlank { "待补充片名" }
            holder.image.contentDescription = holder.title.text.toString() + "封面"
            val cover = ticket.coverFor(coverPreference)
            if (cover == null) (holder.image as? TicketCoverView)?.setRatio(3, 4)
            holder.date.text = ticket.fields.showtime.take(10).replace('-', '.').ifBlank { "日期待补充" }
            holder.meta.text = listOf(
                ticket.fields.cinema,
                if (ticket.note.isBlank()) "" else "有备注",
                if (ticket.processingStatus in listOf("ready", "not_started")) "" else Presentation.processing(ticket.processingStatus),
                if (ticket.original.cloudStatus == "saved") "" else "原票尚未云存",
                if (ticket.poster != null && ticket.poster.cloudStatus != "saved") "海报尚未云存" else "",
            ).filter { it.isNotBlank() }.joinToString(" · ")
            holder.meta.isVisible = holder.meta.text.isNotBlank()
            holder.description = "打开" + holder.title.text + "详情"
            ViewCompat.setStateDescription(holder.box, listOf(holder.date.text, holder.meta.text).filter { it.isNotBlank() }.joinToString("，"))
            holder.box.setOnClickListener {
                if (selection.active) {
                    if (!selection.toggle(ticket.id)) selectionLimit()
                    updateSelection()
                } else openDetail(ticket, model.route)
            }
            holder.box.setOnLongClickListener {
                if (selection.active) {
                    if (!selection.extend(ticket.id, tickets)) selectionLimit()
                    updateSelection()
                } else confirmDeletion(listOf(ticket))
                true
            }
            holder.paint()
            if (cover != null) holder.presenter.bind(cover, ticket.original.takeIf { coverPreference == "poster" })
            else holder.presenter.close()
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
    private fun picture(body: LinearLayout, description: String, ref: MediaRef? = null, top: Int = Space.L, size: MediaRef? = ref, fallback: MediaRef? = null, retained: MediaPresenter.Displayed? = null): MediaPresenter {
        val surface = rounded(R.color.mv_soft, Radius.PANEL)
        val image = (if (size != null) TicketCoverView(this).apply { setRatio(size.width, size.height) } else ImageView(this)).apply {
            contentDescription = description; scaleType = ImageView.ScaleType.FIT_CENTER; clipToOutline = true
            background = if (size != null) surface else LayerDrawable(arrayOf(surface, AppCompatResources.getDrawable(this@MainActivity, R.drawable.ic_image)!!.mutate().apply {
                setTint(getColor(R.color.mv_muted))
            })).apply { setLayerGravity(1, Gravity.CENTER); setLayerSize(1, dp(Size.PLACEHOLDER_ICON), dp(Size.PLACEHOLDER_ICON)) }
        }
        if (model.route == "detail") {
            image.contentDescription = description
            image.tooltipText = "点按放大"
        }
        body.addView(image, LinearLayout.LayoutParams(-1, if (size != null) -2 else dp(Size.PREVIEW)).apply { topMargin = dp(top) })
        val caption = label("", Type.Caption, R.color.mv_muted)
        val status = row().apply { addView(caption, LinearLayout.LayoutParams(0, -2, 1f)) }
        body.add(status, Space.XS)
        return MediaPresenter(controller, imageExecutor, image, caption, onDisplayed = { frame ->
            if (model.route == "detail") backdrop?.paint(frame)
        }).also { presenter ->
            media.add(presenter)
            if (model.route == "detail") image.setOnClickListener { showPhoto(presenter.displayed, description) }
            if (ref != null) {
                presenter.bind(ref, fallback, retained)
                status.addView(action("重新加载图片", ButtonKind.Text) { presenter.close(); presenter.bind(ref, fallback) }.apply {
                    style(Type.Label); setPadding(dp(Space.S), 0, 0, 0)
                })
            }
        }
    }
    private fun showPhoto(source: MediaPresenter.Displayed?, title: String) {
        if (source == null) {
            Toast.makeText(this, "请等图片加载完成再试。", Toast.LENGTH_SHORT).show()
            return
        }
        zoomDialog?.dismiss()
        val dialog = android.app.Dialog(this, android.R.style.Theme_Material_Light_NoActionBar)
        val photo = TicketZoomView(this).apply {
            setImageBitmap(source.bitmap)
            contentDescription = "$title，双指缩放，双击复位"
        }
        val layout = column().apply {
            ViewCompat.setOnApplyWindowInsetsListener(this) { view, insets ->
                val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
                insets
            }
            addWrapped(action("关闭大图", ButtonKind.Text) { dialog.dismiss() }, gravity = Gravity.END)
            addView(photo, LinearLayout.LayoutParams(-1, 0, 1f))
            add(row().apply {
                gravity = Gravity.CENTER
                addView(action("缩小", ButtonKind.Text) { photo.scaleBy(0.75f) })
                addView(action("复位", ButtonKind.Text) { photo.reset() })
                addView(action("放大", ButtonKind.Text) { photo.scaleBy(1.5f) })
            })
        }
        dialog.setContentView(layout)
        dialog.setOnDismissListener { photo.setImageDrawable(null); if (zoomDialog === dialog) zoomDialog = null }
        zoomHash = source.hash
        zoomDialog = dialog
        dialog.show()
    }

    private fun openDetail(ticket: Ticket, from: String) {
        model.listPosition = adapter?.position()
        model.detailScroll = 0; model.originalExpanded = false; model.detailExpanded = false
        model.detailFrom = from; model.detailId = ticket.id; navigate("detail")
    }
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
    private fun editTicket(ticket: Ticket, noteOnly: Boolean) {
        val previous = controller.snapshot().draft
        if (previous != null) {
            Toast.makeText(this, "请先完成票夹里未保存的草稿。", Toast.LENGTH_SHORT).show()
            return
        }
        model.noteOnly = noteOnly
        model.afterDraftRoute = "detail"; model.awaitingDraft = true
        controller.editDraft(ticket.id)
    }

    private fun detailScreen(state: AppState, retained: MediaPresenter.Displayed?) {
        val body = scrollColumn()
        body.addWrapped(backAction(routeTitle(model.detailFrom), model.detailFrom))
        val ticket = state.tickets.find { it.id == model.detailId }
        if (ticket == null) { body.add(label("这张电影票已不存在。", color = R.color.mv_muted), Space.XL); return }
        applyBackdrop(ticket, detail = true)
        val processing = ticket.processingStatus in setOf("queued", "ocr", "poster")
        val processLabel = if (processing) Presentation.processing(ticket.processingStatus)
            else if (ticket.processingStatus == "not_started") "开始识别" else "重新识别海报"
        body.add(row().apply {
            addView(pageTitle(ticket.fields.title.ifBlank { "待补充片名" }), LinearLayout.LayoutParams(0, -2, 1f))
            if (ticket.artwork() != null) {
                val pinned = ticket.id == journal.pinned
                addView(iconAction(if (pinned) R.drawable.ic_bookmark else R.drawable.ic_image, if (pinned) "取消票夹背景" else "设为票夹背景") {
                    journal.setBackground(if (pinned) null else ticket)
                    Toast.makeText(this@MainActivity, if (pinned) "已取消背景" else "已设为票夹背景", Toast.LENGTH_SHORT).show()
                    redraw()
                })
            }
            addView(iconAction(R.drawable.ic_refresh, processLabel) {
                controller.retryProcessing(ticket.id)
            }.apply {
                isEnabled = !processing && state.capabilities?.processing == true
                alpha = if (isEnabled) 1f else Size.DISABLED_ALPHA
                tooltipText = if (isEnabled || processing) processLabel else state.capabilities?.processingReason ?: "自动识别暂不可用"
            })
        }, Space.XS)
        if (processing || ticket.processingStatus in setOf("no_match", "failed")) {
            body.add(label(Presentation.processing(ticket.processingStatus), Type.Label, R.color.mv_muted), Space.S)
        }
        ticket.processingError?.takeIf { it.isNotBlank() }?.let {
            body.add(label(it, Type.Label, R.color.mv_error), Space.S)
        }
        body.add(label("电影票信息", Type.Label, R.color.mv_muted, heading = true), Space.L)
        val fields = ticket.fields
        val pairs = listOf("放映时间" to fields.showtime.replace('T', ' '), "影院" to fields.cinema,
            "影厅" to fields.hall, "座位" to fields.seat)
        body.add(panel().apply {
            val columns = if (resources.configuration.screenWidthDp >= 352 && resources.configuration.fontScale < 1.25f) 2 else 1
            pairs.chunked(columns).forEachIndexed { index, entries ->
                if (index > 0) addDivider()
                add(row().apply {
                    gravity = Gravity.TOP
                    entries.forEach { (key, value) ->
                        if (columns == 1) addView(infoRow(key, value.ifBlank { "未填写" }), LinearLayout.LayoutParams(-1, -2))
                        else addView(column().apply {
                            setPadding(0, dp(Space.S), dp(Space.S), dp(Space.S))
                            add(label(key, Type.Caption, R.color.mv_muted))
                            add(label(value.ifBlank { "未填写" }, Type.Label), Space.XS)
                        }, LinearLayout.LayoutParams(0, -2, 1f))
                    }
                })
            }
        }, Space.S)
        body.addWrapped(action(if (ticket.note.isBlank()) "添加备注" else "编辑备注", ButtonKind.Text) {
            editTicket(ticket, noteOnly = true)
        }.apply { setIconResource(R.drawable.ic_note); setPadding(0, 0, dp(Space.S), 0) }, Space.XS)
        if (ticket.note.isNotBlank()) body.add(label(ticket.note).apply { setTextIsSelectable(true) })
        body.add(row().apply {
            addView(action("编辑电影票", ButtonKind.Primary) { editTicket(ticket, noteOnly = false) },
                LinearLayout.LayoutParams(0, -2, 1f))
            addView(action("删除电影票", ButtonKind.Danger) { confirmDeletion(listOf(ticket)) },
                LinearLayout.LayoutParams(0, -2, 1f).apply { marginStart = dp(Space.S) })
        }, Space.M)
        addCoverNotice(body)
        detailCover = picture(body, "电影封面", ticket.coverFor(state.coverPreference),
            fallback = ticket.original.takeIf { state.coverPreference == "poster" }, retained = retained)
        val more = column()
        val toggleMore = action("更多详细信息", ButtonKind.Text) {}
        fun expand(value: Boolean) {
            model.detailExpanded = value
            more.isVisible = value
            toggleMore.text = if (value) "收起详细信息" else "更多详细信息"
            toggleMore.setIconResource(if (value) R.drawable.ic_chevron_left else R.drawable.ic_chevron_down)
        }
        toggleMore.setOnClickListener { expand(!model.detailExpanded) }
        expand(model.detailExpanded)
        body.add(toggleMore, Space.S); body.add(more)
        val saved = infoPanel(more, "保存状态", listOfNotNull("自动处理" to Presentation.processing(ticket.processingStatus),
            "原票" to Presentation.cloud(ticket.original.cloudStatus), ticket.poster?.let { "海报" to Presentation.cloud(it.cloudStatus) }), Space.S)
        if (state.capabilities?.processing == false) state.capabilities.processingReason?.let {
            saved.add(label(it, Type.Caption, R.color.mv_muted), Space.S)
        }
        val labels = listOf("片名", "影院", "影厅", "座位", "放映时间")
        infoPanel(more, "字段来源", FIELD_NAMES.zip(labels).map { (key, text) ->
            text to when (ticket.fieldSources[key]) {
                "user" -> "手动填写"
                "ocr" -> "自动识别"
                "migration" -> "已有记录"
                else -> "未填写"
            }
        })
        more.add(label("本机仅缓存当前账号已校验的图片，清理缓存后可从服务端重新获取。", Type.Caption, R.color.mv_muted), Space.M)
        ticket.poster?.source?.takeIf { state.coverPreference == "poster" }?.let { source ->
            val facts = when (source) {
                is CommonsPosterSource -> listOf("作者" to source.author.ifBlank { "未提供" }, "许可" to source.licenseName)
                is TmdbPosterSource -> listOf("来源" to "TMDB", "版权" to "海报版权归原权利人所有")
            }
            val terms = when (source) { is CommonsPosterSource -> source.licenseUrl; is TmdbPosterSource -> source.termsUrl }
            val panel = infoPanel(more, "海报来源", facts)
            val links = row()
            if (Presentation.safeExternalUrl(source.sourcePage)) links.addView(action("查看来源页面", ButtonKind.Text) { openUrl(source.sourcePage) }.apply { setPadding(0, 0, dp(Space.L), 0) })
            if (Presentation.safeExternalUrl(terms)) links.addView(action("查看使用条款", ButtonKind.Text) { openUrl(terms) }.apply { setPadding(0, 0, dp(Space.L), 0) })
            if (links.isNotEmpty()) { panel.addDivider(); panel.add(links) }
        }
        if (ticket.poster != null && state.coverPreference == "poster") {
            val original = column(); original.visibility = View.GONE; var presenter: MediaPresenter? = null
            val toggle = action("查看原票照片", ButtonKind.Text) {}
            fun displayOriginal(expand: Boolean) {
                model.originalExpanded = expand
                original.isVisible = expand
                toggle.text = if (expand) "收起原票照片" else "查看原票照片"
                if (expand) {
                    if (presenter == null) presenter = picture(original, "原票照片", top = Space.M, size = ticket.original)
                    presenter?.bind(ticket.original)
                } else presenter?.close()
            }
            toggle.setOnClickListener { displayOriginal(!original.isVisible) }
            body.add(toggle, Space.XL); body.add(original)
            if (model.originalExpanded) displayOriginal(true)
        }
    }
    private fun editorScreen(state: AppState) {
        val layout = TicketEditorLayout(this).also { editorLayout = it }
        editorNoticePlacement = layout.attachNotice(binding.notice)
        binding.content.addView(layout.root, ViewGroup.LayoutParams(-1, -1))
        val body = layout.body; val draft = state.draft ?: run { body.add(label("正在准备录入…", color = R.color.mv_muted), Space.XL); return }
        if (model.noteOnly) {
            body.add(pageTitle("观影备注"), Space.M)
            state.tickets.firstOrNull { it.id == draft.ticketId }?.let {
                body.add(label(it.fields.title.ifBlank { "待补充片名" }, Type.Subtitle, R.color.mv_muted), Space.S)
            }
            addNoteEditor(body)
            editorSave = action("保存备注", ButtonKind.Primary, controller::saveDraft).also {
                layout.addActions(it, action("取消", ButtonKind.Text) { leaveDraft() })
            }
            return
        }
        body.add(pageTitle(if (draft.ticketId == null) "录入电影票" else "编辑电影票"), Space.S)
        body.add(label("请选择原票照片。以下信息均为选填，自动识别会保留手动修改。", color = R.color.mv_muted), Space.S)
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
        addNoteEditor(body)
        editorStatus = label("", Type.Caption, R.color.mv_muted).also { body.add(it, Space.XL) }
        editorSave = action("保存电影票", ButtonKind.Primary, controller::saveDraft).also {
            layout.addActions(it, action("取消", ButtonKind.Text) { leaveDraft() })
        }
    }
    private fun addNoteEditor(body: LinearLayout) {
        editorCounter = label("备注", Type.Label, R.color.mv_muted).also { body.add(it, Space.L) }
        editorNote = input("记下看完这场电影的感受…", MAX_NOTE_LENGTH * 2).apply {
            contentDescription = "备注"; setSingleLine(false)
            minLines = if (model.noteOnly) 5 else 3
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE
            imeOptions = EditorInfo.IME_FLAG_NO_EXTRACT_UI
            gravity = Gravity.TOP or Gravity.START
            setPadding(dp(Space.L), dp(Space.M), dp(Space.L), dp(Space.M))
            doAfterTextChanged {
                if (!updatingFields) {
                    val value = it.toString()
                    controller.snapshot().draft?.let { draft -> model.typedNote = draft.operationId to value }
                    controller.setDraftNote(value)
                }
            }
        }.also { body.add(it, Space.S) }
        editorConflict = column().also { body.add(it, Space.S) }
    }

    private fun updateEditor(state: AppState) {
        val draft = state.draft ?: return
        updatingFields = true
        editorFields.zip(draft.fields.values()).forEach { (field, value) ->
            if (!field.hasFocus() && field.text.toString() != value) { field.setText(value); field.setSelection(field.text.length) }
            field.isEnabled = !draft.pendingConfirmation && state.busy.isBlank()
        }
        val locked = draft.pendingConfirmation || state.busy.isNotBlank()
        val pending = model.typedNote?.takeIf { it.first == draft.operationId }?.second
        if (pending == draft.note) model.typedNote = null
        val value = pending ?: draft.note
        editorNote?.let { field ->
            if (field.text.toString() != value) field.setText(value)
            field.isEnabled = !locked
        }
        val length = value.codePointCount(0, value.length)
        val tooLong = length > MAX_NOTE_LENGTH
        editorCounter?.apply {
            text = getString(R.string.journal_note_count, length, MAX_NOTE_LENGTH)
            setTextColor(getColor(if (tooLong) R.color.mv_error else R.color.mv_muted))
        }
        val current = state.tickets.find { it.id == draft.ticketId }
        val missing = draft.ticketId != null && state.ready && current == null
        val conflict = !draft.pendingConfirmation && current != null && current.note != draft.initialNote &&
            (model.noteOnly || draft.note.trim() != draft.initialNote)
        editorConflict?.apply {
            isVisible = conflict || missing || tooLong || draft.memoryOnly
            if (isVisible) {
                removeAllViews()
                if (draft.memoryOnly) add(label("草稿暂时只在内存中。请检查本机存储，保存时会重试写入。", Type.Label, R.color.mv_error))
                if (missing) add(label("这张电影票已删除，仍可复制未保存的备注。", Type.Label, R.color.mv_error))
                if (tooLong) add(label("备注最多 500 字。", Type.Label, R.color.mv_error))
                if (conflict) {
                    add(label("另一台设备已修改备注。最新内容为「" + current.note.ifBlank { "已清空" } + "」", Type.Label, R.color.mv_error))
                    add(row().apply {
                        for (keep in listOf(false, true)) addView(action(if (keep) "保留我的草稿" else "使用最新备注", ButtonKind.Text) {
                            model.typedNote = null; editorNote?.clearFocus()
                            controller.resolveNoteConflict(current.note, keep)
                        }.apply { style(Type.Label); isEnabled = !locked }, LinearLayout.LayoutParams(0, -2, 1f))
                    })
                }
            }
        }
        updatingFields = false; editorDateValue = draft.fields.showtime
        editorDate?.text = draft.fields.showtime.replace('T', ' ').ifBlank { "选择日期和时间" }
        editorDate?.isEnabled = !draft.pendingConfirmation && state.busy.isBlank()
        editorPhotoButton?.isEnabled = !draft.pendingConfirmation && state.busy.isBlank()
        editorSave?.isEnabled = state.busy.isBlank() && value == draft.note && (draft.pendingConfirmation ||
            !missing && !tooLong && !conflict && (draft.hasPhoto || draft.ticketId != null) &&
                (!model.noteOnly || draft.note.trim() != draft.initialNote))
        editorSave?.text = when {
            state.busy.startsWith("正在上传") -> "正在上传原票"
            state.busy.startsWith("正在确认") -> "正在确认保存"
            draft.pendingConfirmation -> "核对并重试保存"
            model.noteOnly -> "保存备注"
            else -> "保存电影票"
        }
        editorStatus?.text = when {
            draft.pendingConfirmation -> "保存结果尚未确认。请核对后重试，系统会先检查之前的提交，避免重复保存。"
            draft.hasPhoto -> "选中：${draft.photoName}"
            draft.ticketId != null && draft.fields == draft.initialFields && draft.note == draft.initialNote -> "保留原票照片 · 尚未修改"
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
    private fun leaveDraft(destination: String = model.afterDraftRoute) {
        if (controller.snapshot().draft?.pendingConfirmation == true) {
            MaterialAlertDialogBuilder(this).setTitle("请先核对保存结果").setMessage("上次提交可能已经保存。请使用“核对并重试保存”，确认结果后再离开。").setPositiveButton("继续核对", null).show()
            return
        }
        val draft = controller.snapshot().draft
        val untouched = draft != null && !draft.hasPhoto && draft.fields == draft.initialFields &&
            editorNote?.text.toString() == draft.initialNote && (model.noteOnly ||
                editorFields.map { it.text.toString() } == draft.initialFields.values().take(4) && editorDateValue == draft.initialFields.showtime)
        if (untouched && controller.snapshot().busy.isBlank()) {
            model.afterDraftRoute = destination; controller.discardDraft()
            return
        }
        MaterialAlertDialogBuilder(this).setTitle("放弃未保存的修改？").setMessage("返回后，本次选择的原票照片和填写内容将被丢弃。").setNegativeButton("继续编辑", null)
            .setPositiveButton("放弃") { _, _ -> model.afterDraftRoute = destination; controller.discardDraft() }.show()
    }
    private fun openMonth(month: String, from: String) {
        model.month = month; model.monthFrom = from; model.day = null; model.listPosition = null
        navigate("month")
    }

    private fun reviewScreen(state: AppState) {
        val body = scrollColumn()
        (body.parent as ScrollView).setOnScrollChangeListener { _, _, y, _, _ -> model.reviewScroll = y }
        body.addWrapped(backAction(routeTitle(model.reviewFrom), model.reviewFrom))
        body.add(pageTitle("观影回顾"), Space.S)
        if (state.tickets.isEmpty()) {
            body.add(label(if (state.ready) "录入电影票后，在这里回看观影记录。" else "正在同步票夹…", color = R.color.mv_muted), Space.L)
            return
        }
        val months = state.tickets.groupBy { Presentation.month(it.fields.showtime, it.createdAt) }
        val dated = state.tickets.mapNotNull { it.fields.showtime.take(10).ifBlank { null } }.distinct()
        body.add(label("${state.tickets.size} 张电影票 · ${months.size} 个月 · ${dated.size} 个观影日", Type.Label, R.color.mv_muted), Space.S)
        if (state.tickets.any { it.fields.showtime.isBlank() })
            body.add(label("未填放映时间的票按录入月份归档，不计入观影日。", Type.Caption, R.color.mv_muted), Space.XS)
        val years = months.keys.map { it.take(4) }.distinct().sortedDescending()
        val year = model.reviewYear?.takeIf { it in years } ?: years.first()
        val keys = months.keys.filter { it.startsWith(year + "-") }.sortedDescending()
        val totals = (1..12).map { number -> months[year + "-" + number.toString().padStart(2, '0')].orEmpty().size }
        body.add(row().apply {
            addView(sectionTitle("$year 年"), LinearLayout.LayoutParams(0, -2, 1f))
            if (years.size > 1) addView(action("切换年份", ButtonKind.Text) {
                showTools(MaterialAlertDialogBuilder(this@MainActivity).setTitle("选择年份")
                    .setSingleChoiceItems(years.toTypedArray(), years.indexOf(year)) { dialog, index ->
                        model.reviewYear = years[index]; model.reviewScroll = 0
                        dialog.dismiss(); redraw()
                    }.setNegativeButton("取消", null))
            })
        }, Space.XL)
        body.add(yearChart(totals), Space.S)
        addCoverNotice(body)
        val twoColumns = resources.configuration.run { screenWidthDp >= 360 && fontScale < 1.3f }
        keys.chunked(if (twoColumns) 2 else 1).forEach { group ->
            body.add(row().apply {
                gravity = Gravity.TOP
                group.forEachIndexed { index, key ->
                    val tickets = months.getValue(key)
                    val pair = tickets.take(2)
                    val card = column().apply {
                        isFocusable = true; isClickable = true; foreground = ripple()
                        contentDescription = Presentation.monthLabel(key) + " · ${tickets.size} 张"
                        setOnClickListener { openMonth(key, "review") }
                        val feedback = CoverFeedback(this)
                        addView(monthCover(key, pair) { image, ticket ->
                            thumbnail(image, ticket) { feedback.update(ticket.id, it) }
                        },
                            LinearLayout.LayoutParams(-1, dp(if (twoColumns) Size.ALBUM_SHORT else Size.MONTH_STACK)))
                        add(label(Presentation.monthLabel(key), Type.Subtitle), Space.S)
                        add(label("${tickets.size} 张", Type.Label, R.color.mv_muted), Space.XS)
                        add(feedback.text, Space.XS)
                    }
                    addView(card, LinearLayout.LayoutParams(0, -2, 1f).apply { if (index > 0) marginStart = dp(Space.M) })
                }
                if (group.size == 1 && twoColumns) addView(View(context), LinearLayout.LayoutParams(0, 0, 1f))
            }, Space.L)
        }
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
            body.addWrapped(sectionLink("最近添加") { model.libraryQuery = ""; model.librarySort = 0; model.filter = JournalFilter.ALL; model.listPosition = null; navigate("library") }, Space.L)
            val strip = row().apply { gravity = Gravity.TOP; setPadding(dp(Space.PAGE), 0, dp(Space.PAGE), 0) }
            val recent = state.tickets.take(RECENT_LIMIT)
            recent.forEachIndexed { index, ticket ->
                strip.addView(recentCard(ticket), LinearLayout.LayoutParams(dp(Size.RECENT_COVER), -2).apply { if (index < recent.lastIndex) marginEnd = dp(Space.M) })
            }
            body.addView(HorizontalScrollView(this).apply { isHorizontalScrollBarEnabled = false; addView(strip) },
                LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(Space.XS); marginStart = -dp(Space.PAGE); marginEnd = -dp(Space.PAGE) })

            body.add(sectionTitle("按月回看"), Space.XL)
            if (months.size > MONTH_LIMIT) body.addWrapped(action(if (model.allMonths) "收起月份" else "全部 ${months.size} 个月份", ButtonKind.Text) {
                model.allMonths = !model.allMonths
                navigate("mine")
            })
            months.entries.take(MONTH_LIMIT).chunked(2).forEachIndexed { index, pair ->
                body.add(row().apply {
                    gravity = Gravity.TOP
                    pair.forEachIndexed { slot, (month, tickets) ->
                        addView(monthCard(month, tickets), LinearLayout.LayoutParams(0, -2, 1f).apply { if (slot == 1) marginStart = dp(Space.M) })
                    }
                    if (pair.size == 1) addView(View(this@MainActivity), LinearLayout.LayoutParams(0, 0, 1f).apply { marginStart = dp(Space.M) })
                }, if (index == 0) Space.M else Space.L)
            }
            if (model.allMonths) months.entries.drop(MONTH_LIMIT).forEach { (month, tickets) ->
                body.add(sectionLink("${Presentation.monthLabel(month)} · ${tickets.size} 张") {
                    openMonth(month, "mine")
                }, Space.S)
            }
        }

        val notes = state.tickets.filter { it.note.isNotBlank() }.sortedByDescending { it.updatedAt }
        if (notes.isNotEmpty()) {
            body.addWrapped(sectionLink("观影随笔") {
                model.libraryQuery = ""; model.filter = JournalFilter.NOTES; model.listPosition = null
                navigate("library")
            }, Space.XL)
            notes.take(3).forEach { ticket ->
                body.add(panel().apply {
                    isClickable = true; isFocusable = true; foreground = ripple()
                    setOnClickListener { openDetail(ticket, "mine") }
                    add(label(ticket.fields.title.ifBlank { "待补充片名" }, Type.Subtitle))
                    add(label(ticket.note, Type.Body, R.color.mv_muted).apply { maxLines = 3; ellipsize = TextUtils.TruncateAt.END }, Space.XS)
                }, Space.S)
            }
        }
        body.add(panel().apply {
            setPadding(dp(Space.L), dp(Space.XS), dp(Space.L), dp(Space.XS))
            add(listRow(R.drawable.ic_guide, "新手教学") { journal.step = 0; navigate("library") })
            addDivider()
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
        setOnClickListener { openMonth(month, "mine") }
        val feedback = CoverFeedback(this)
        fun photo(ticket: Ticket?, tilt: Float) = FrameLayout(this@MainActivity).apply {
            background = rounded(R.color.mv_photo, Radius.PHOTO, R.color.mv_line); elevation = dp(Size.PHOTO_ELEVATION).toFloat()
            rotation = tilt; setPadding(dp(Space.XS), dp(Space.XS), dp(Space.XS), dp(Space.L))
            importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
            if (ticket != null) addView(ImageView(this@MainActivity).apply {
                scaleType = ImageView.ScaleType.CENTER_CROP; background = rounded(R.color.mv_soft, Radius.PHOTO); clipToOutline = true
            }.also { image ->
                thumbnail(image, ticket) { feedback.update(ticket.id, it) }
            }, FrameLayout.LayoutParams(-1, -1))
        }
        val inset = dp(Space.M)
        addView(FrameLayout(this@MainActivity).apply {
            addView(photo(tickets.getOrNull(1), Size.PHOTO_TILT), FrameLayout.LayoutParams(-1, -1).apply { setMargins(inset * 2, inset, inset / 2, inset) })
            addView(photo(tickets.first(), -Size.PHOTO_TILT), FrameLayout.LayoutParams(-1, -1).apply { setMargins(inset / 2, inset, inset * 2, inset) })
        }, LinearLayout.LayoutParams(-1, dp(Size.MONTH_STACK)))
        add(label(title, Type.Subtitle), Space.XS)
        add(label("${tickets.size} 张", Type.Caption, R.color.mv_muted), Space.XS)
        add(feedback.text, Space.XS)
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

        state.session?.guestExpiresAt?.let { expires ->
            body.add(label("游客票夹将于 " + guestDate(expires) + " 到期。请先绑定登录方式，再重新登录。", Type.Label, R.color.mv_accent), Space.M)
        }
        body.add(sectionTitle("封面显示"), Space.XL)
        body.add(panel().apply {
            add(label("同一账号的 Web 与 Android 共用此设置。"), Space.M)
            val preference = state.coverPreference
            if (preference == null) {
                add(label(state.coverPreferenceError.ifBlank { "正在读取封面设置…" }), Space.M)
                add(action("读取封面设置", clicked = controller::refreshCoverPreference), Space.M)
            } else {
                add(label("另一台设备将在下次同步设置后切换。", Type.Caption, R.color.mv_muted), Space.S)
                add(row().apply {
                    listOf("poster" to "电影海报", "original" to "原票照片").forEach { (value, title) ->
                        val selected = preference == value
                        val button = action(title, if (selected) ButtonKind.Primary else ButtonKind.Secondary) {
                            if (!selected) controller.setCoverPreference(value)
                        }.apply { isSelected = selected }
                        addView(button, LinearLayout.LayoutParams(0, -2, 1f).apply { marginEnd = dp(Space.XS) })
                    }
                }, Space.M)
                if (state.coverPreferenceError.isNotBlank()) add(action("重试读取封面设置", ButtonKind.Text) { controller.refreshCoverPreference() }, Space.S)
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
                val message = if (state.session?.guestExpiresAt != null)
                    "退出后将无法找回未绑定的游客票夹。可以先取消退出，绑定邮箱或 Google。"
                else "退出后停止同步与传输；云端记录和本机文件保留。"
                val owner = account
                toolsDialog = MaterialAlertDialogBuilder(this@MainActivity).setTitle("退出登录？").setMessage(message).setNegativeButton("取消", null)
                    .setPositiveButton("退出") { _, _ -> if (owner != null && controller.snapshot().session?.userId == owner) controller.logout() }.show()
            })
        }, Space.XL)
    }
    private fun syncScreen(state: AppState) {
        val body = subPage("同步与设备")
        if (state.lastSyncMillis > 0) {
            val at = android.text.format.DateFormat.getTimeFormat(this).format(java.util.Date(state.lastSyncMillis))
            body.add(label("上次同步 $at", Type.Caption, R.color.mv_muted), Space.M)
        }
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
            val details = panel().apply {
                isVisible = model.transferDetails
                state.peer.transfers.take(50).forEachIndexed { index, transfer ->
                    if (index > 0) addDivider()
                    add(column().apply {
                        setPadding(0, dp(Space.M), 0, dp(Space.M))
                        add(label("${if (transfer.direction == "send") "发送" else "接收"} · ${Presentation.transfer(transfer.status)} · ${Presentation.bytes(transfer.bytes)}"))
                        add(label(Presentation.route(transfer.route), Type.Caption, R.color.mv_muted), Space.XS)
                        if (transfer.error.isNotBlank()) add(label(transfer.error, Type.Caption, R.color.mv_error), Space.XS)
                    })
                }
            }
            val toggle = action(if (details.isVisible) "收起传输详情" else "传输详情", ButtonKind.Text) {}
            toggle.setOnClickListener {
                model.transferDetails = !model.transferDetails
                details.isVisible = model.transferDetails
                toggle.text = if (details.isVisible) "收起传输详情" else "传输详情"
            }
            body.add(toggle, Space.XL)
            body.add(details, Space.M)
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
    private fun addUpdatePanel(body: LinearLayout) {
        val panel = UpdatePanel(this) { action, identity ->
            when (action) {
                UpdateAction.CHECK -> model.updates.check()
                UpdateAction.RETRY -> model.updates.retryFresh()
                UpdateAction.CANCEL -> model.updates.cancel()
                UpdateAction.MOBILE -> model.updates.retryFresh(metered = true, expectedIdentity = identity)
                UpdateAction.INSTALL -> if (identity != null) chooseInstall(identity)
            }
        }
        updatePanels += panel; panel.render(model.updates.state); body.add(panel, Space.M)
    }
    private fun updateInstallGuard(): UpdateInstallGuard {
        val state = controller.snapshot()
        val value = UpdateInstallGuard(resumedForUpdates, ::binding.isInitialized && window.decorView.hasWindowFocus(), state.draft != null,
            model.awaitingDraft, state.busy.isNotBlank(), model.route == "account" || accountDialog?.isShowing == true ||
                UpdateInstallGuard.accountInputsActive(authInputs.map { it.isShown to it.text.isNotBlank() }),
            model.updatePickerOpen, state.session?.authenticated == true)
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
    private fun chooseInstall(expected: String) {
        if (!updateInstallGuard().allows(manual = true)) {
            Toast.makeText(this, "请先完成当前编辑或账号输入，再安装更新。", Toast.LENGTH_SHORT).show()
            return
        }
        if (packageManager.canRequestPackageInstalls()) {
            model.updates.requestInstall(manual = true, sourceAllowed = true, expected = expected)
            return
        }
        MaterialAlertDialogBuilder(this)
            .setTitle("允许安装 KeepSite 更新？")
            .setMessage("系统需要允许此应用安装已核验的更新包。授权后会返回并继续安装，也可以稍后在应用更新中继续。")
            .setNegativeButton("稍后") { _, _ -> model.updates.defer(expected) }
            .setPositiveButton("前往授权") { _, _ ->
                pendingPermission = expected
                // Focus can return after the dialog dismiss callback. Recheck on window focus as well.
                binding.root.post { if (!isFinishing && !isDestroyed) considerUpdateInstall() }
            }.show()
    }

    private fun considerUpdateInstall() {
        if (!::binding.isInitialized) return
        val update = model.updates.state
        val guard = updateInstallGuard()
        if (guard.resumed && guard.focused && model.updates.takeUpgradeConfirmation())
            Toast.makeText(this, "已更新至 ${update.version}", Toast.LENGTH_SHORT).show()
        val banner = binding.updateOffer
        val permission = pendingPermission
        if (permission != null && guard.focused && guard.resumed && !update.busy) {
            pendingPermission = null
            if (guard.allows(manual = true) && update.command == null &&
                (permission == update.candidateIdentity || permission == update.heldIdentity)) {
                model.updates.requestInstall(manual = true, sourceAllowed = packageManager.canRequestPackageInstalls(), expected = permission)
                return
            }
            Toast.makeText(this, "当前状态已改变，请再次确认更新。", Toast.LENGTH_SHORT).show()
        }
        val preserveOffer = banner.isVisible && offeredUpdate == update.candidateIdentity && update.busy &&
            guard.allows(manual = false) && update.automaticAllowed && update.status is UpdateStatus.Ready && update.error.isBlank()
        for (index in 0 until banner.childCount) banner.getChildAt(index).isEnabled = !update.busy
        if (preserveOffer) return
        val eligible = guard.shouldRequest(update.status is UpdateStatus.Ready, update.busy, update.command != null,
            update.automaticAllowed, update.continuePermission, update.error.isNotBlank())
        val identity = update.candidateIdentity
        if (!eligible || update.continuePermission || identity == null) {
            banner.visibility = View.GONE
            // A permission result continues only the update the user selected.
            if (eligible && update.continuePermission && packageManager.canRequestPackageInstalls()) {
                model.updates.requestInstall(manual = true, sourceAllowed = true, expected = update.heldIdentity)
            }
            return
        }
        if (offeredUpdate != identity) {
            offeredUpdate = identity
            banner.removeAllViews()
            val title = label("新版本 ${update.target} 已准备好", Type.Label)
            title.accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
            banner.addView(title, LinearLayout.LayoutParams(0, -2, 1f))
            banner.addView(action("稍后", ButtonKind.Text) {
                model.updates.defer(identity)
                Toast.makeText(this, "可在“我的 → 关于与隐私”继续安装或检查新版。", Toast.LENGTH_LONG).show()
            })
            banner.addView(action("安装", ButtonKind.Text) { chooseInstall(identity) })
        }
        banner.visibility = View.VISIBLE
    }

    private fun passwordToggle(password: EditText): MaterialButton {
        val toggle = action("显示密码", ButtonKind.Text) {}
        toggle.setOnClickListener {
            val show = password.transformationMethod != null
            val end = password.selectionEnd
            password.transformationMethod = if (show) null else android.text.method.PasswordTransformationMethod.getInstance()
            password.setSelection(end.coerceIn(0, password.length()))
            toggle.text = if (show) "隐藏密码" else "显示密码"
        }
        return toggle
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
        fields.addWrapped(passwordToggle(password), gravity = Gravity.END)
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
