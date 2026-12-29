package com.miniairbnb.app

import com.miniairbnb.app.domain.formatIsoDate
import com.miniairbnb.app.domain.formatNightlyRate
import com.miniairbnb.app.domain.formatUsdCents
import com.miniairbnb.app.domain.resolveMediaUrl
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class FormattersTest {
    @Test
    fun `formatUsdCents formats whole dollars and cents without floating point drift`() {
        assertEquals("$0", formatUsdCents(0L))
        assertEquals("$120", formatUsdCents(12_000L))
        assertEquals("$1,250", formatUsdCents(125_000L))
        assertEquals("$120.50", formatUsdCents(12_050L))
        assertEquals("$120.05", formatUsdCents(12_005L))
        assertEquals("-$45.25", formatUsdCents(-4_525L))
    }

    @Test
    fun `formatNightlyRate appends per night suffix`() {
        assertEquals("$120 / night", formatNightlyRate(12_000L))
        assertEquals("$149.99 / night", formatNightlyRate(14_999L))
    }

    @Test
    fun `formatIsoDate formats valid calendar dates and rejects rolled over dates`() {
        assertEquals("May 10, 2027", formatIsoDate("2027-05-10"))
        assertEquals("Jan 5, 2027", formatIsoDate("2027-01-05"))
        assertEquals("Feb 29, 2028", formatIsoDate("2028-02-29"))
        assertNull(formatIsoDate("2027-02-29"))
        assertNull(formatIsoDate("2027-13-01"))
        assertNull(formatIsoDate("05/10/2027"))
    }

    @Test
    fun `resolveMediaUrl resolves safe upload paths against emulator base url`() {
        val baseUrl = "http://10.0.2.2:23313"

        assertEquals(
            "http://10.0.2.2:23313/uploads/listings/photo-1.jpg",
            resolveMediaUrl("/uploads/listings/photo-1.jpg", baseUrl)
        )
        assertEquals(
            "http://10.0.2.2:23313/uploads/avatars/user_2.png",
            resolveMediaUrl("uploads/avatars/user_2.png", "$baseUrl/")
        )
        assertNull(resolveMediaUrl("/uploads/../secrets.txt", baseUrl))
        assertNull(resolveMediaUrl("https://evil.example/uploads/a.png", baseUrl))
        assertNull(resolveMediaUrl("/images/a.png", baseUrl))
        assertNull(resolveMediaUrl("", baseUrl))
        assertNull(resolveMediaUrl("/uploads/listings/photo-1.jpg", "ftp://10.0.2.2:23313"))
        assertNull(resolveMediaUrl("/uploads/listings/photo-1.jpg", "http://user:pass@10.0.2.2:23313"))
        assertNull(resolveMediaUrl("/uploads/listings/photo-1.jpg", "http://10.0.2.2:99999"))
    }
}
