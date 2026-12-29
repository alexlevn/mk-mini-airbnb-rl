package com.miniairbnb.app.domain

import java.math.BigInteger
import java.net.URI
import java.net.URISyntaxException
import java.text.NumberFormat
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.time.format.DateTimeParseException
import java.time.format.ResolverStyle
import java.util.Locale

private val ISO_DATE_REGEX = Regex("^\\d{4}-\\d{2}-\\d{2}$")
private val SAFE_UPLOAD_SEGMENT_REGEX = Regex("^[A-Za-z0-9._-]+$")
private val STRICT_ISO_DATE_FORMATTER: DateTimeFormatter =
    DateTimeFormatter.ofPattern("uuuu-MM-dd", Locale.US).withResolverStyle(ResolverStyle.STRICT)
private val DISPLAY_DATE_FORMATTER: DateTimeFormatter =
    DateTimeFormatter.ofPattern("MMM d, uuuu", Locale.US)

fun formatUsdCents(cents: Long): String {
    // Use unsigned integer magnitude to avoid floating-point drift and Long.MIN_VALUE overflow.
    val isNegative = cents < 0L
    val absCents: ULong = if (isNegative) (-(cents + 1L)).toULong() + 1UL else cents.toULong()
    val wholeDollars = absCents / 100UL
    val remainderCents = (absCents % 100UL).toInt()
    val formattedDollars = NumberFormat.getIntegerInstance(Locale.US).format(BigInteger(wholeDollars.toString()))
    val sign = if (isNegative) "-" else ""

    if (remainderCents == 0) {
        return "$sign\$$formattedDollars"
    }

    val paddedCents = remainderCents.toString().padStart(2, '0')
    return "$sign\$$formattedDollars.$paddedCents"
}

fun formatNightlyRate(cents: Long): String = "${formatUsdCents(cents)} / night"

fun formatIsoDate(isoDate: String): String? {
    if (!ISO_DATE_REGEX.matches(isoDate)) {
        return null
    }

    return try {
        LocalDate.parse(isoDate, STRICT_ISO_DATE_FORMATTER).format(DISPLAY_DATE_FORMATTER)
    } catch (_: DateTimeParseException) {
        null
    }
}

// Stored media paths stay relative (/uploads/...) so each platform resolves its own host.
fun resolveMediaUrl(relativePath: String, apiBaseUrl: String): String? {
    val trimmedPath = relativePath.trim()
    if (
        trimmedPath.isEmpty() ||
        trimmedPath.contains('\u0000') ||
        trimmedPath.contains('\\') ||
        trimmedPath.startsWith("//") ||
        trimmedPath.contains(':')
    ) {
        return null
    }

    val normalizedPath = if (trimmedPath.startsWith("/")) trimmedPath else "/$trimmedPath"
    val segments = normalizedPath.split('/').filter { it.isNotEmpty() }
    if (
        segments.size < 2 ||
        segments.first() != "uploads" ||
        segments.any { segment ->
            segment == "." || segment == ".." || !SAFE_UPLOAD_SEGMENT_REGEX.matches(segment)
        }
    ) {
        return null
    }

    val parsedBase = try {
        URI(apiBaseUrl.trim())
    } catch (_: URISyntaxException) {
        return null
    }

    val scheme = parsedBase.scheme?.lowercase(Locale.US) ?: return null
    if (scheme != "http" && scheme != "https") {
        return null
    }

    val host = parsedBase.host ?: return null
    if (host.isBlank() || parsedBase.rawUserInfo != null) {
        return null
    }

    val port = parsedBase.port
    if (port != -1 && port !in 1..65_535) {
        return null
    }

    val authority = if (port == -1) host else "$host:$port"
    val basePath = (parsedBase.rawPath ?: "").trimEnd('/')
    return "$scheme://$authority$basePath/${segments.joinToString("/")}"
}
