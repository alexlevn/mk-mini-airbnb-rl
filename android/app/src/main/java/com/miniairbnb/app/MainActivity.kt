package com.miniairbnb.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import com.miniairbnb.app.ui.auth.AuthRoute
import com.miniairbnb.app.ui.theme.MiniAirbnbTheme

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()

        val container = (application as MiniAirbnbApplication).container
        setContent {
            MiniAirbnbTheme {
                AuthRoute(
                    authRepository = container.authRepository,
                    profileRepository = container.profileRepository,
                    listingRepository = container.listingRepository,
                    calendarRepository = container.calendarRepository,
                    exploreRepository = container.exploreRepository,
                    bookingRepository = container.bookingRepository,
                    hostBookingRepository = container.hostBookingRepository,
                    conversationRepository = container.conversationRepository,
                    notificationRepository = container.notificationRepository,
                    favoriteRepository = container.favoriteRepository,
                    reviewRepository = container.reviewRepository,
                    healthRepository = container.healthRepository,
                    apiBaseUrl = container.apiBaseUrl
                )
            }
        }
    }
}
