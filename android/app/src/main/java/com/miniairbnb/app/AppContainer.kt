package com.miniairbnb.app

import android.content.Context
import com.miniairbnb.app.data.AuthApi
import com.miniairbnb.app.data.AuthRepository
import com.miniairbnb.app.data.BookingApi
import com.miniairbnb.app.data.BookingRepository
import com.miniairbnb.app.data.CalendarApi
import com.miniairbnb.app.data.CalendarRepository
import com.miniairbnb.app.data.ConversationApi
import com.miniairbnb.app.data.ConversationRepository
import com.miniairbnb.app.data.ExploreApi
import com.miniairbnb.app.data.ExploreRepository
import com.miniairbnb.app.data.FavoriteApi
import com.miniairbnb.app.data.FavoriteRepository
import com.miniairbnb.app.data.HealthApi
import com.miniairbnb.app.data.HealthRepository
import com.miniairbnb.app.data.HostBookingApi
import com.miniairbnb.app.data.HostBookingRepository
import com.miniairbnb.app.data.InMemoryTokenStore
import com.miniairbnb.app.data.KeystoreTokenStore
import com.miniairbnb.app.data.ListingApi
import com.miniairbnb.app.data.ListingRepository
import com.miniairbnb.app.data.NotificationApi
import com.miniairbnb.app.data.NotificationRepository
import com.miniairbnb.app.data.ProfileApi
import com.miniairbnb.app.data.ProfileRepository
import com.miniairbnb.app.data.RemoteAuthRepository
import com.miniairbnb.app.data.RemoteBookingRepository
import com.miniairbnb.app.data.RemoteCalendarRepository
import com.miniairbnb.app.data.RemoteConversationRepository
import com.miniairbnb.app.data.RemoteExploreRepository
import com.miniairbnb.app.data.RemoteFavoriteRepository
import com.miniairbnb.app.data.RemoteHealthRepository
import com.miniairbnb.app.data.RemoteHostBookingRepository
import com.miniairbnb.app.data.RemoteListingRepository
import com.miniairbnb.app.data.RemoteNotificationRepository
import com.miniairbnb.app.data.RemoteProfileRepository
import com.miniairbnb.app.data.RemoteReviewRepository
import com.miniairbnb.app.data.ReviewApi
import com.miniairbnb.app.data.ReviewRepository
import com.miniairbnb.app.data.TokenStore
import java.util.concurrent.TimeUnit
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory

class AppContainer(
    context: Context? = null,
    val apiBaseUrl: String = BuildConfig.API_BASE_URL
) {
    private val appContext: Context? = context?.applicationContext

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

    private val authApi: AuthApi by lazy {
        retrofit.create(AuthApi::class.java)
    }

    private val profileApi: ProfileApi by lazy {
        retrofit.create(ProfileApi::class.java)
    }

    private val listingApi: ListingApi by lazy {
        retrofit.create(ListingApi::class.java)
    }

    private val calendarApi: CalendarApi by lazy {
        retrofit.create(CalendarApi::class.java)
    }

    private val exploreApi: ExploreApi by lazy {
        retrofit.create(ExploreApi::class.java)
    }

    private val bookingApi: BookingApi by lazy {
        retrofit.create(BookingApi::class.java)
    }

    private val hostBookingApi: HostBookingApi by lazy {
        retrofit.create(HostBookingApi::class.java)
    }

    private val conversationApi: ConversationApi by lazy {
        retrofit.create(ConversationApi::class.java)
    }

    private val notificationApi: NotificationApi by lazy {
        retrofit.create(NotificationApi::class.java)
    }

    private val favoriteApi: FavoriteApi by lazy {
        retrofit.create(FavoriteApi::class.java)
    }

    private val reviewApi: ReviewApi by lazy {
        retrofit.create(ReviewApi::class.java)
    }

    val tokenStore: TokenStore by lazy {
        appContext?.let { KeystoreTokenStore(context = it) } ?: InMemoryTokenStore()
    }

    val healthRepository: HealthRepository by lazy {
        RemoteHealthRepository(api = healthApi, json = json)
    }

    val authRepository: AuthRepository by lazy {
        RemoteAuthRepository(
            api = authApi,
            tokenStore = tokenStore,
            json = json
        )
    }

    val profileRepository: ProfileRepository by lazy {
        RemoteProfileRepository(
            api = profileApi,
            tokenStore = tokenStore,
            json = json
        )
    }

    val listingRepository: ListingRepository by lazy {
        RemoteListingRepository(
            api = listingApi,
            tokenStore = tokenStore,
            json = json,
            apiBaseUrl = apiBaseUrl
        )
    }

    val calendarRepository: CalendarRepository by lazy {
        RemoteCalendarRepository(
            api = calendarApi,
            tokenStore = tokenStore,
            json = json
        )
    }

    val exploreRepository: ExploreRepository by lazy {
        RemoteExploreRepository(
            api = exploreApi,
            json = json,
            apiBaseUrl = apiBaseUrl,
            tokenStore = tokenStore
        )
    }

    val bookingRepository: BookingRepository by lazy {
        RemoteBookingRepository(
            api = bookingApi,
            tokenStore = tokenStore,
            json = json,
            apiBaseUrl = apiBaseUrl
        )
    }

    val hostBookingRepository: HostBookingRepository by lazy {
        RemoteHostBookingRepository(
            api = hostBookingApi,
            tokenStore = tokenStore,
            json = json,
            apiBaseUrl = apiBaseUrl
        )
    }

    val conversationRepository: ConversationRepository by lazy {
        RemoteConversationRepository(
            api = conversationApi,
            tokenStore = tokenStore,
            json = json,
            apiBaseUrl = apiBaseUrl
        )
    }

    val notificationRepository: NotificationRepository by lazy {
        RemoteNotificationRepository(
            api = notificationApi,
            tokenStore = tokenStore,
            json = json
        )
    }

    val favoriteRepository: FavoriteRepository by lazy {
        RemoteFavoriteRepository(
            api = favoriteApi,
            tokenStore = tokenStore,
            json = json,
            apiBaseUrl = apiBaseUrl
        )
    }

    val reviewRepository: ReviewRepository by lazy {
        RemoteReviewRepository(
            api = reviewApi,
            tokenStore = tokenStore,
            json = json,
            apiBaseUrl = apiBaseUrl
        )
    }

    private companion object {
        const val CONNECT_TIMEOUT_SECONDS = 10L
        const val READ_TIMEOUT_SECONDS = 15L
        const val WRITE_TIMEOUT_SECONDS = 15L
        const val JSON_MEDIA_TYPE = "application/json; charset=UTF-8"
    }
}
