package com.miniairbnb.app.ui.components

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.util.Locale
import kotlinx.coroutines.CancellationException

const val MAX_LOCAL_IMAGE_BYTES = 5 * 1024 * 1024

data class LocalImagePayload(
    val bytes: ByteArray,
    val filename: String,
    val mimeType: String
) {
    override fun equals(other: Any?): Boolean {
        if (this === other) {
            return true
        }
        if (other !is LocalImagePayload) {
            return false
        }
        return bytes.contentEquals(other.bytes) &&
            filename == other.filename &&
            mimeType == other.mimeType
    }

    override fun hashCode(): Int {
        var result = bytes.contentHashCode()
        result = 31 * result + filename.hashCode()
        result = 31 * result + mimeType.hashCode()
        return result
    }
}

sealed interface LocalImageReadResult {
    data class Ready(val payload: LocalImagePayload) : LocalImageReadResult

    data object TooLarge : LocalImageReadResult

    data object UnsupportedType : LocalImageReadResult

    data object ReadError : LocalImageReadResult
}

private data class DetectedImageFormat(
    val extension: String,
    val mimeType: String
)

private const val STREAM_BUFFER_SIZE = 16 * 1024
private const val JPEG_COMPRESSION_QUALITY = 85
private val HEIF_MIME_TYPES = setOf("image/heic", "image/heif")
private val HEIF_BRANDS = setOf("heic", "heix", "hevc", "hevx", "mif1", "msf1")

fun readLocalImageFromUri(
    context: Context,
    uri: Uri,
    defaultBaseName: String,
    maxBytes: Int = MAX_LOCAL_IMAGE_BYTES
): LocalImageReadResult {
    val safeBaseName = defaultBaseName.trim().ifEmpty { "image" }
    val bytes = try {
        val stream = context.contentResolver.openInputStream(uri) ?: return LocalImageReadResult.ReadError
        stream.use { input ->
            // Cap reads at maxBytes + 1 to avoid OOM on oversized gallery photos.
            val buffer = ByteArray(STREAM_BUFFER_SIZE)
            val output = ByteArrayOutputStream()
            var totalRead = 0
            while (true) {
                val count = input.read(buffer)
                if (count < 0) {
                    break
                }
                totalRead += count
                if (totalRead > maxBytes) {
                    return LocalImageReadResult.TooLarge
                }
                output.write(buffer, 0, count)
            }
            output.toByteArray()
        }
    } catch (cancelled: CancellationException) {
        throw cancelled
    } catch (_: IOException) {
        return LocalImageReadResult.ReadError
    } catch (_: SecurityException) {
        return LocalImageReadResult.ReadError
    } catch (_: IllegalArgumentException) {
        return LocalImageReadResult.ReadError
    }

    if (bytes.isEmpty()) {
        return LocalImageReadResult.ReadError
    }

    val detected = detectSupportedImageFormat(bytes)
    if (detected != null) {
        return LocalImageReadResult.Ready(
            LocalImagePayload(
                bytes = bytes,
                filename = "$safeBaseName.${detected.extension}",
                mimeType = detected.mimeType
            )
        )
    }

    val resolverMimeType = context.contentResolver.getType(uri)?.trim()?.lowercase(Locale.US)
    if (resolverMimeType in HEIF_MIME_TYPES || hasHeifMagicBytes(bytes)) {
        return transcodeHeifToJpeg(rawBytes = bytes, baseName = safeBaseName, maxBytes = maxBytes)
    }

    return LocalImageReadResult.UnsupportedType
}

private fun transcodeHeifToJpeg(rawBytes: ByteArray, baseName: String, maxBytes: Int): LocalImageReadResult {
    val bitmap = BitmapFactory.decodeByteArray(rawBytes, 0, rawBytes.size)
        ?: return LocalImageReadResult.UnsupportedType
    return try {
        val output = ByteArrayOutputStream()
        val compressed = bitmap.compress(Bitmap.CompressFormat.JPEG, JPEG_COMPRESSION_QUALITY, output)
        if (!compressed) {
            return LocalImageReadResult.ReadError
        }
        val jpegBytes = output.toByteArray()
        if (jpegBytes.isEmpty()) {
            LocalImageReadResult.ReadError
        } else if (jpegBytes.size > maxBytes) {
            LocalImageReadResult.TooLarge
        } else {
            LocalImageReadResult.Ready(
                LocalImagePayload(
                    bytes = jpegBytes,
                    filename = "$baseName.jpg",
                    mimeType = "image/jpeg"
                )
            )
        }
    } finally {
        bitmap.recycle()
    }
}

private fun detectSupportedImageFormat(bytes: ByteArray): DetectedImageFormat? {
    if (
        bytes.size >= 3 &&
        bytes[0] == 0xFF.toByte() &&
        bytes[1] == 0xD8.toByte() &&
        bytes[2] == 0xFF.toByte()
    ) {
        return DetectedImageFormat(extension = "jpg", mimeType = "image/jpeg")
    }

    if (
        bytes.size >= 8 &&
        bytes[0] == 0x89.toByte() &&
        bytes[1] == 0x50.toByte() &&
        bytes[2] == 0x4E.toByte() &&
        bytes[3] == 0x47.toByte() &&
        bytes[4] == 0x0D.toByte() &&
        bytes[5] == 0x0A.toByte() &&
        bytes[6] == 0x1A.toByte() &&
        bytes[7] == 0x0A.toByte()
    ) {
        return DetectedImageFormat(extension = "png", mimeType = "image/png")
    }

    if (
        bytes.size >= 12 &&
        bytes[0] == 0x52.toByte() &&
        bytes[1] == 0x49.toByte() &&
        bytes[2] == 0x46.toByte() &&
        bytes[3] == 0x46.toByte() &&
        bytes[8] == 0x57.toByte() &&
        bytes[9] == 0x45.toByte() &&
        bytes[10] == 0x42.toByte() &&
        bytes[11] == 0x50.toByte()
    ) {
        return DetectedImageFormat(extension = "webp", mimeType = "image/webp")
    }

    return null
}

private fun hasHeifMagicBytes(bytes: ByteArray): Boolean {
    if (bytes.size < 12) {
        return false
    }
    val boxType = String(bytes, 4, 4, Charsets.US_ASCII)
    if (boxType != "ftyp") {
        return false
    }
    val majorBrand = String(bytes, 8, 4, Charsets.US_ASCII).lowercase(Locale.US)
    return majorBrand in HEIF_BRANDS
}
