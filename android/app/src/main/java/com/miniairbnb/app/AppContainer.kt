package com.miniairbnb.app

import com.miniairbnb.app.data.HealthApi
import com.miniairbnb.app.data.HealthRepository
import com.miniairbnb.app.data.RemoteHealthRepository
import java.util.concurrent.TimeUnit
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory

class AppContainer(
    val apiBaseUrl: String = BuildConfig.API_BASE_URL
) {
    private val json: Json by lazy {
        Json {
            ignoreUnknownKeys = true
        }
    }

    private val okHttpClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(CONNECT_TIMEOUT_SECONDS, TimeUnit.SECONDS)
            .readTimeout(READ_TIMEOUT_SECONDS, TimeUnit.SECONDS)
            .writeTimeout(WRITE_TIMEOUT_SECONDS, TimeUnit.SECONDS)
            .build()
    }

    private val retrofit: Retrofit by lazy {
        val normalizedBaseUrl = if (apiBaseUrl.endsWith("/")) apiBaseUrl else "$apiBaseUrl/"
        Retrofit.Builder()
            .baseUrl(normalizedBaseUrl)
            .client(okHttpClient)
            .addConverterFactory(json.asConverterFactory(JSON_MEDIA_TYPE.toMediaType()))
            .build()
    }

    private val healthApi: HealthApi by lazy {
        retrofit.create(HealthApi::class.java)
    }

    val healthRepository: HealthRepository by lazy {
        RemoteHealthRepository(api = healthApi, json = json)
    }

    private companion object {
        const val CONNECT_TIMEOUT_SECONDS = 10L
        const val READ_TIMEOUT_SECONDS = 15L
        const val WRITE_TIMEOUT_SECONDS = 15L
        const val JSON_MEDIA_TYPE = "application/json; charset=UTF-8"
    }
}
