package io.github.youxiangyu.keepsite.core

import org.json.JSONArray
import org.json.JSONObject

/** A retry of the same selection reuses its operation even when the list has been resorted. */
internal class TicketCommand private constructor(
    val path: String,
    val method: String,
    private val ids: List<String>,
) {
    val key = path + ":" + ids.joinToString(",")
    fun body(operation: String) = JSONObject().put("operationId", operation).apply {
        if (ids.size > 1) put("ticketIds", JSONArray(ids))
    }

    companion object {
        fun prepare(ids: List<String>, process: Boolean): TicketCommand {
            require(ids.size in 1..MAX_SELECTION && ids.distinct().size == ids.size)
            require(ids.all { it.matches(Regex("[A-Za-z0-9_-]{1,120}")) })
            require(!process || ids.size == 1)
            return when {
                process -> TicketCommand("/api/tickets/${ids.single()}/process", "POST", ids)
                ids.size == 1 -> TicketCommand("/api/tickets/${ids.single()}", "DELETE", ids)
                else -> TicketCommand("/api/tickets/batch-delete", "POST", ids.sorted())
            }
        }
    }
}
