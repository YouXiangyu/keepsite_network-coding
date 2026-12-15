package io.github.youxiangyu.keepsite

import io.github.youxiangyu.keepsite.core.MAX_SELECTION
import io.github.youxiangyu.keepsite.core.Ticket
import io.github.youxiangyu.keepsite.ui.Presentation

enum class JournalFilter(val label: String) {
    ALL("全部电影票"), NOTES("有备注"), INCOMPLETE("待补全"), NO_POSTER("暂无海报");

    fun matches(ticket: Ticket) = when (this) {
        ALL -> true
        NOTES -> ticket.note.isNotBlank()
        INCOMPLETE -> ticket.fields.values().any(String::isBlank)
        NO_POSTER -> ticket.poster == null
    }
}

data class JournalQuery(
    val month: String?, val day: String?, val text: String, val order: Int, val filter: JournalFilter,
) {
    fun results(tickets: List<Ticket>): List<Ticket> {
        val subset = tickets.filter { ticket ->
            if (month != null) {
                Presentation.month(ticket.fields.showtime, ticket.createdAt) == month &&
                    (day == null || ticket.fields.showtime.startsWith("$month-$day" + "T"))
            } else filter.matches(ticket) && (text.isBlank() || TicketSearch.matches(text, ticket.fields.title, ticket.fields.cinema))
        }
        val latest = compareByDescending<Ticket> { it.createdAt }.thenBy { it.id }
        return subset.sortedWith(when (if (month == null) order else 2) {
            1 -> compareBy<Ticket> { it.createdAt }.thenBy { it.id }
            2 -> compareByDescending<Ticket> { it.fields.showtime }.then(latest)
            else -> latest
        })
    }
}

/** Always select by ticket id, never by a recycled view or a stale adapter position. */
class JournalSelection {
    val ids = linkedSetOf<String>()
    var active = false
        private set
    private var anchor: String? = null

    fun start() { active = true }
    fun cancel() { ids.clear(); anchor = null; active = false }
    fun retain(visible: List<Ticket>) {
        val current = visible.mapTo(hashSetOf()) { it.id }
        ids.retainAll(current)
        if (anchor !in current) anchor = null
    }
    fun toggle(id: String): Boolean {
        if (!active) return false
        if (!ids.remove(id)) {
            if (ids.size >= MAX_SELECTION) return false
            ids.add(id)
        }
        anchor = id
        return true
    }
    fun extend(to: String, order: List<Ticket>): Boolean {
        if (!active) return false
        val first = order.indexOfFirst { it.id == anchor }
        val last = order.indexOfFirst { it.id == to }
        if (last < 0) return false
        if (first < 0) return toggle(to)
        return include(order.subList(minOf(first, last), maxOf(first, last) + 1))
    }
    fun include(tickets: List<Ticket>): Boolean {
        if (!active || tickets.size > MAX_SELECTION) return false
        val merged = ids + tickets.map(Ticket::id)
        if (merged.size > MAX_SELECTION) return false
        ids.addAll(merged)
        return true
    }
}

fun screeningDays(tickets: List<Ticket>, month: String): Map<String, Int> =
    tickets.asSequence().map { it.fields.showtime }
        .filter { it.startsWith("$month-") && it.length == 16 }
        .groupingBy { it.substring(8, 10) }.eachCount()
