package io.github.youxiangyu.keepsite

import org.json.JSONArray
import org.junit.Assert.assertEquals
import org.junit.Test

class TicketSearchRulesTest {
    @Test fun matchesSharedTitleAndCinemaCases() {
        val cases = javaClass.getResourceAsStream("/cases.json")!!.bufferedReader().use { JSONArray(it.readText()) }
        for (i in 0 until cases.length()) {
            val row = cases.getJSONArray(i)
            val title = row.getString(0)
            val cinema = row.getString(1)
            val query = row.getString(2)
            assertEquals("$query against $title / $cinema", row.getBoolean(3), TicketSearch.matches(query, title, cinema))
        }
    }
}
