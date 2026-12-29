package com.miniairbnb.app.data

import android.content.Context
import android.content.SharedPreferences
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.io.IOException
import java.security.GeneralSecurityException
import java.security.KeyStore
import java.security.ProviderException
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

// Encrypts session tokens with an AndroidKeyStore AES-256-GCM key instead of deprecated security-crypto.
class KeystoreTokenStore(
    context: Context,
    private val ioDispatcher: CoroutineDispatcher = Dispatchers.IO
) : TokenStore {
    private val appContext = context.applicationContext
    private val lock = Any()

    // SharedPreferences file is excluded from Auto Backup in backup_rules.xml and data_extraction_rules.xml.
    private val preferences: SharedPreferences by lazy {
        appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    }

    override suspend fun readToken(): String? = withContext(ioDispatcher) {
        synchronized(lock) {
            val encoded = preferences.getString(TOKEN_PREF_KEY, null)
            if (encoded.isNullOrBlank()) {
                return@synchronized null
            }

            try {
                val payload = Base64.decode(encoded, Base64.NO_WRAP)
                if (payload.size <= GCM_IV_LENGTH_BYTES + GCM_TAG_LENGTH_BYTES) {
                    clearLocked()
                    return@synchronized null
                }

                val secretKey = loadExistingSecretKey() ?: run {
                    clearLocked()
                    return@synchronized null
                }

                val iv = payload.copyOfRange(0, GCM_IV_LENGTH_BYTES)
                val ciphertext = payload.copyOfRange(GCM_IV_LENGTH_BYTES, payload.size)
                val cipher = Cipher.getInstance(AES_GCM_TRANSFORMATION)
                cipher.init(Cipher.DECRYPT_MODE, secretKey, GCMParameterSpec(GCM_TAG_LENGTH_BITS, iv))

                val plainToken = String(cipher.doFinal(ciphertext), Charsets.UTF_8).trim()
                if (plainToken.isEmpty()) {
                    clearLocked()
                    null
                } else {
                    plainToken
                }
            } catch (_: GeneralSecurityException) {
                clearLocked()
                null
            } catch (_: ProviderException) {
                clearLocked()
                null
            } catch (_: IllegalArgumentException) {
                clearLocked()
                null
            } catch (_: IOException) {
                clearLocked()
                null
            }
        }
    }

    override suspend fun writeToken(token: String) = withContext(ioDispatcher) {
        synchronized(lock) {
            val trimmed = token.trim()
            if (trimmed.isEmpty()) {
                clearLocked()
                return@synchronized
            }

            val encrypted = try {
                encryptToken(trimmed, regenerateKey = false)
            } catch (_: GeneralSecurityException) {
                // Regenerate once if an existing Keystore entry was invalidated by device security changes.
                encryptToken(trimmed, regenerateKey = true)
            } catch (_: ProviderException) {
                encryptToken(trimmed, regenerateKey = true)
            }

            val persisted = preferences.edit().putString(TOKEN_PREF_KEY, encrypted).commit()
            if (!persisted) {
                throw IOException("Failed to persist encrypted session token.")
            }
        }
    }

    override suspend fun clearToken() = withContext(ioDispatcher) {
        synchronized(lock) {
            clearLocked()
        }
    }

    private fun encryptToken(token: String, regenerateKey: Boolean): String {
        val secretKey = if (regenerateKey) {
            deleteKeyAliasIfPresent()
            generateSecretKey()
        } else {
            loadExistingSecretKey() ?: generateSecretKey()
        }

        val cipher = Cipher.getInstance(AES_GCM_TRANSFORMATION)
        // AndroidKeyStore generates a fresh random 12-byte IV when randomized encryption is enabled.
        cipher.init(Cipher.ENCRYPT_MODE, secretKey)
        val iv = cipher.iv
        require(iv != null && iv.size == GCM_IV_LENGTH_BYTES) {
            "Expected 12-byte AES-GCM IV from AndroidKeyStore."
        }

        val ciphertext = cipher.doFinal(token.toByteArray(Charsets.UTF_8))
        val combined = ByteArray(iv.size + ciphertext.size)
        System.arraycopy(iv, 0, combined, 0, iv.size)
        System.arraycopy(ciphertext, 0, combined, iv.size, ciphertext.size)
        return Base64.encodeToString(combined, Base64.NO_WRAP)
    }

    private fun loadExistingSecretKey(): SecretKey? {
        val keyStore = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
        if (!keyStore.containsAlias(KEY_ALIAS)) {
            return null
        }
        return keyStore.getKey(KEY_ALIAS, null) as? SecretKey
    }

    private fun deleteKeyAliasIfPresent() {
        val keyStore = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
        if (keyStore.containsAlias(KEY_ALIAS)) {
            keyStore.deleteEntry(KEY_ALIAS)
        }
    }

    private fun generateSecretKey(): SecretKey {
        val keyGenerator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE)
        val spec = KeyGenParameterSpec.Builder(
            KEY_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(AES_KEY_SIZE_BITS)
            .setRandomizedEncryptionRequired(true)
            .build()
        keyGenerator.init(spec)
        return keyGenerator.generateKey()
    }

    private fun clearLocked() {
        preferences.edit().remove(TOKEN_PREF_KEY).commit()
    }

    private companion object {
        const val ANDROID_KEYSTORE = "AndroidKeyStore"
        const val KEY_ALIAS = "mini_airbnb_session_key"
        const val PREFS_NAME = "mini_airbnb_secure_auth"
        const val TOKEN_PREF_KEY = "encrypted_session_token"
        const val AES_GCM_TRANSFORMATION = "AES/GCM/NoPadding"
        const val AES_KEY_SIZE_BITS = 256
        const val GCM_IV_LENGTH_BYTES = 12
        const val GCM_TAG_LENGTH_BITS = 128
        const val GCM_TAG_LENGTH_BYTES = 16
    }
}
