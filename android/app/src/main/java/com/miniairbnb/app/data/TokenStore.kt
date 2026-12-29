package com.miniairbnb.app.data

interface TokenStore {
    suspend fun readToken(): String?

    suspend fun writeToken(token: String)

    suspend fun clearToken()
}

class InMemoryTokenStore(initialToken: String? = null) : TokenStore {
    private val lock = Any()
    private var storedToken: String? = initialToken?.trim()?.takeIf { it.isNotEmpty() }

    override suspend fun readToken(): String? = synchronized(lock) {
        storedToken
    }

    override suspend fun writeToken(token: String) {
        synchronized(lock) {
            storedToken = token.trim().takeIf { it.isNotEmpty() }
        }
    }

    override suspend fun clearToken() {
        synchronized(lock) {
            storedToken = null
        }
    }
}
