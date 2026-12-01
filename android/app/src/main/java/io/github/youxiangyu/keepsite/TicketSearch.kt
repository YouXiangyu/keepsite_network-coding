package io.github.youxiangyu.keepsite

import org.json.JSONArray
import java.text.Normalizer
import java.util.Locale

internal object TicketSearch {
    private data class SearchForms(val fullPinyin: String, val initials: String)
    private val readings by lazy {
        val rows = TicketSearch::class.java.getResourceAsStream("/ticket-pinyin.json")!!.bufferedReader().use {
            JSONArray(it.readText())
        }
        buildMap {
            for (i in 0 until rows.length()) {
                val row = rows.getJSONArray(i)
                val reading = row.getString(0)
                row.getString(1).split(' ').forEach { word -> put(word, reading) }
            }
        }
    }
    private val maxWordLength by lazy { readings.keys.maxOf(String::length) }
    private val formsCache = object : LinkedHashMap<String, SearchForms>(256, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, SearchForms>?): Boolean = size > 512
    }
    private val separators = Regex("[^\\p{L}\\p{N}]")
    private fun normalize(value: String) =
        Normalizer.normalize(value, Normalizer.Form.NFC).lowercase(Locale.ROOT).replace(separators, "")

    private fun formsFor(original: String): SearchForms = synchronized(formsCache) {
        formsCache.getOrPut(original) {
            val fullPinyin = StringBuilder()
            val initials = StringBuilder()
            var offset = 0
            while (offset < original.length) {
                var end = minOf(original.length, offset + maxWordLength)
                var reading: String? = null
                while (end > offset) {
                    reading = readings[original.substring(offset, end)]
                    if (reading != null) break
                    end--
                }
                if (reading != null) {
                    for (syllable in reading.split(' ')) {
                        fullPinyin.append(syllable)
                        initials.append(syllable.first())
                    }
                    offset = end
                } else {
                    val character = original.codePointAt(offset)
                    fullPinyin.appendCodePoint(character)
                    initials.appendCodePoint(character)
                    offset += Character.charCount(character)
                }
            }
            SearchForms(fullPinyin.toString(), initials.toString())
        }
    }

    private fun isSubsequence(query: String, target: String): Boolean {
        var offset = 0
        var index = 0
        while (index < target.length) {
            val character = target.codePointAt(index)
            if (character == query.codePointAt(offset)) {
                offset += Character.charCount(character)
                if (offset == query.length) return true
            }
            index += Character.charCount(character)
        }
        return false
    }

    fun matches(query: String, vararg fields: String): Boolean {
        val wanted = normalize(query)
        if (wanted.isEmpty()) return true
        val originals = fields.map(::normalize)
        if (originals.joinToString("").contains(wanted)) return true
        return originals.any { original ->
            isSubsequence(wanted, original) || formsFor(original).let {
                it.fullPinyin.contains(wanted) || it.initials.contains(wanted)
            }
        }
    }
}
