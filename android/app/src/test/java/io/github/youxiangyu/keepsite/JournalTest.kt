package io.github.youxiangyu.keepsite

import io.github.youxiangyu.keepsite.core.*
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class JournalTest {
    private val photo = MediaRef("a".repeat(64), "a".repeat(64), 20, "image/png", 1, 1)
    private fun ticket(n: Int, date: String = "2024-02-29T19:30", note: String = "") =
        Ticket("film-$n", TicketFields("电影$n", "影院", "厅", "座", date), emptyMap(),
            1708070400000L + n, 2, 1, 1, photo, null, "not_started", null, "op-$n", note)

    @Test fun filtersAndOrderingRespectScopeWithoutSearchingNotes() {
        val items = listOf(ticket(1, note = "独有随笔"), ticket(2, date = ""), ticket(3).copy(poster = photo))
        val query = JournalQuery(null, null, "", 0, JournalFilter.ALL)
        assertEquals(items.reversed(), query.results(items))
        assertEquals(items, query.copy(order = 1).results(items))
        assertEquals(listOf(items[2], items[0], items[1]), query.copy(order = 2).results(items))
        assertEquals(listOf(items[0]), query.copy(filter = JournalFilter.NOTES).results(items))
        assertEquals(listOf(items[1]), query.copy(filter = JournalFilter.INCOMPLETE).results(items))
        assertTrue(query.copy(text = "独有随笔").results(items).isEmpty())
        assertEquals(listOf(items[1], items[0]), query.copy(filter = JournalFilter.NO_POSTER).results(items))
    }

    @Test fun monthAndLeapDayUseOnlyRecordedScreenings() {
        val items = listOf(ticket(1), ticket(2, ""), ticket(3, "2024-03-01T22:00"))
        val month = JournalQuery("2024-02", null, "not relevant", 1, JournalFilter.NOTES)
        assertEquals(listOf(items[0], items[1]), month.results(items))
        assertEquals(mapOf("29" to 1), screeningDays(items, "2024-02"))
        assertEquals(listOf(items[0]), month.copy(day = "29").results(items))
        assertTrue(month.copy(day = "16").results(items).isEmpty())
    }

    @Test fun selectionSurvivesReorderAndBoundsDoNotPartiallySelect() {
        val rows = (1..201).map { ticket(it) }
        val set = JournalSelection()
        assertFalse(set.toggle("film-1"))
        set.start()
        assertTrue(set.toggle("film-3"))
        assertTrue(set.extend("film-1", rows))
        assertEquals(setOf("film-1", "film-2", "film-3"), set.ids)
        set.retain(rows.reversed().take(200))
        assertEquals(setOf("film-2", "film-3"), set.ids)
        assertFalse(set.include(rows))
        assertEquals(2, set.ids.size)
        assertTrue(set.include(rows.take(200)))
        assertFalse(set.toggle("film-201"))
        set.cancel()
        assertTrue(set.ids.isEmpty()); assertFalse(set.active)
    }

    @Test fun deleteUsesSingleOrAtomicBatchAndRejectsInvalidKeys() {
        val a = ticket(1).copy(id = "a", version = 3)
        val b = ticket(2).copy(id = "b", version = 5)
        val single = TicketCommand.delete(listOf(a))
        assertEquals("/api/tickets/a", single.path)
        assertEquals("DELETE", single.method)
        assertEquals(3L, single.body("test").getLong("expectedVersion"))
        val pair = TicketCommand.delete(listOf(b, a))
        assertEquals("/api/tickets/batch-delete", pair.path)
        assertEquals("POST", pair.method)
        assertEquals("a", pair.body("test").getJSONArray("ticketIds").getString(0))
        assertEquals(5L, pair.body("test").getJSONObject("expectedVersions").getLong("b"))
        assertEquals(pair.key, TicketCommand.delete(listOf(a, b)).key)
        assertNotEquals(pair.key, TicketCommand.delete(listOf(a, b.copy(version = 6))).key)
        assertNotEquals(single.key, TicketCommand.process("a").key)
        for (bad in listOf(emptyList(), listOf("a", "a"), listOf("a,b"), (1..201).map(Int::toString)))
            assertThrows(IllegalArgumentException::class.java) { TicketCommand.delete(bad.map { a.copy(id = it) }) }
    }

    @Test fun guestIdentityRequiresARealExpiryAndAcceptsAnEmptyEmail() {
        val data = JSONObject("""{"authenticated":true,"configured":true,"csrfToken":"x","providers":{"email":true,"google":false},"user":{"id":"g","email":"","name":"游客","guestExpiresAt":1234567890000}}""")
        assertEquals(1234567890000L, Wire.session(data).guestExpiresAt)
        val user = data.getJSONObject("user")
        for (expiry in listOf(-1, 0, 9_000_000_000_000_000L, "soon", JSONObject.NULL)) {
            user.put("guestExpiresAt", expiry)
            assertThrows(ApiFailure::class.java) { Wire.session(data) }
        }
        user.remove("guestExpiresAt")
        assertNull(Wire.session(data).guestExpiresAt)
    }

    @Test fun annotationCountsUnicodeAndConflictReleasesPendingWrite() {
        val value = "🌙".repeat(500)
        assertEquals(value, Wire.note(JSONObject().put("note", value), "note"))
        assertThrows(ApiFailure::class.java) { Wire.note(JSONObject().put("note", value + "a"), "note") }
        var released = false
        assertThrows(ApiFailure::class.java) {
            confirmDraftSubmission("id", { throw ApiFailure(412, message = "conflict") }, { released = true }, { fail() })
        }
        assertTrue(released)
    }

    @Test fun personalOriginalsCanNeverBecomeDecorations() {
        val ticket = ticket(1)
        assertNull(ticket.artwork())
        val artwork = BuildConfig.PUBLIC_COVERS.split(',')
        assertEquals(6, artwork.distinct().size)
        artwork.forEach { sha ->
            assertEquals(sha, ticket.copy(original = photo.copy(sha256 = sha)).artwork()?.sha256)
        }
        assertEquals(photo, ticket.copy(poster = photo).artwork())
    }
}
