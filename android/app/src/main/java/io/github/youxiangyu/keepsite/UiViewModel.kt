package io.github.youxiangyu.keepsite

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import io.github.youxiangyu.keepsite.core.AuthForm
import io.github.youxiangyu.keepsite.core.AppController
import io.github.youxiangyu.keepsite.core.AppRepository
import io.github.youxiangyu.keepsite.updates.AndroidUpdateRuntime
import io.github.youxiangyu.keepsite.updates.HandoffKind

data class ListPosition(val month: String?, val id: String, val index: Int, val offset: Int)
class UiViewModel internal constructor(application: Application, val controller: AppController) : AndroidViewModel(application) {
    constructor(application: Application) : this(application, AppRepository(application))
    val updates = AndroidUpdateRuntime(application)
    var route = "library"
    var detailId: String? = null
    var detailFrom = "library"
    var month: String? = null
    var mineScroll = 0
    val authForm = AuthForm()
    var awaitingDraft = false
    var editorWasOpen = false
    var afterDraftRoute = "library"
    var libraryAccount: String? = null
    var libraryQuery = ""
    var librarySort = 0
    var allMonths = false
    var transferDetails = false
    var originalExpanded = false
    var detailScroll = 0
    var listPosition: ListPosition? = null
    var feedback: io.github.youxiangyu.keepsite.core.LibraryFeedback? = null
    var updatePickerOpen = false
    val updateRequests = mutableMapOf<String, HandoffKind>()
    var updateRequestsRestored = false
    override fun onCleared() { updates.close(); controller.close() }
}
