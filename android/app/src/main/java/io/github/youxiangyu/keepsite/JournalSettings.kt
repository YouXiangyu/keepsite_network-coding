package io.github.youxiangyu.keepsite

import android.content.Context
import androidx.core.content.edit
import io.github.youxiangyu.keepsite.core.MediaRef
import io.github.youxiangyu.keepsite.core.Ticket
import io.github.youxiangyu.keepsite.core.sha256

private val publicArtwork = BuildConfig.PUBLIC_COVERS.split(',').toSet()

/** Only a verified poster or one of the shared public illustrations can decorate the app. */
fun Ticket.artwork(): MediaRef? = poster ?: original.takeIf { it.sha256 in publicArtwork }

class JournalSettings(context: Context) {
    private val preferences = context.getSharedPreferences("journal", Context.MODE_PRIVATE)
    private var owner: String? = null
    var step: Int? = null
    var list = false
        private set
    var pinned: String? = null
        private set
    var follow = true
        private set
    var night: Boolean
        get() = preferences.getBoolean("night", false)
        set(value) { preferences.edit { putBoolean("night", value) } }

    fun bind(account: String?) {
        owner = account?.let { sha256(it.toByteArray()) }
        step = if (owner != null && !preferences.getBoolean("$owner.guide.v1", false)) 0 else null
        list = owner != null && preferences.getBoolean("$owner.list", false)
        pinned = owner?.let { preferences.getString("$it.pin", null) }
        follow = owner == null || preferences.getBoolean("$owner.follow", true)
    }
    fun finishGuide() {
        step = null
        if (owner != null) preferences.edit { putBoolean("$owner.guide.v1", true) }
    }
    fun changeLayout() {
        list = !list
        if (owner != null) preferences.edit { putBoolean("$owner.list", list) }
    }
    fun setBackground(ticket: Ticket?) {
        pinned = ticket?.takeIf { it.artwork() != null }?.id
        if (owner != null) preferences.edit { putString("$owner.pin", pinned) }
    }
    fun followPoster(value: Boolean) {
        follow = value
        if (owner != null) preferences.edit { putBoolean("$owner.follow", value) }
    }
}
