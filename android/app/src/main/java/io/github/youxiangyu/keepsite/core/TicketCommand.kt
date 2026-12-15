package io.github.youxiangyu.keepsite.core

import org.json.JSONArray
import org.json.JSONObject

/** A retry of the same selection reuses its operation even when the list has been resorted. */
internal class TicketCommand private constructor(
    val path: String,
    val method: String,
    val ids: List<String>,
    private val versions: Map<String, Long>,
) {
    val processing get() = versions.isEmpty()
    val key = if (processing) path else path + ":" + ids.joinToString(",") { "$it@${versions.getValue(it)}" }
    fun body(operation: String) = JSONObject().put("operationId", operation).apply {
        if (ids.size > 1) {
            put("ticketIds", JSONArray(ids))
            put("expectedVersions", JSONObject(versions))
        } else if (!processing) put("expectedVersion", versions.getValue(ids.single()))
    }

    companion object {
        private val identifier = Regex("[A-Za-z0-9_-]{1,120}")
        fun process(id: String): TicketCommand {
            require(id.matches(identifier))
            return TicketCommand("/api/tickets/$id/process", "POST", listOf(id), emptyMap())
        }

        fun delete(tickets: List<Ticket>): TicketCommand {
            val ids = tickets.map { it.id }.sorted()
            require(ids.size in 1..MAX_SELECTION && ids.distinct().size == ids.size)
            require(tickets.all { it.id.matches(identifier) && it.version > 0 })
            val versions = tickets.associate { it.id to it.version }
            return if (ids.size == 1) TicketCommand("/api/tickets/${ids.single()}", "DELETE", ids, versions)
                else TicketCommand("/api/tickets/batch-delete", "POST", ids, versions)
        }
    }
}
